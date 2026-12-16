-- FitTrack Admin, PHASE 7: Analytics, Reports and Admin activity logs.
-- Run AFTER schema.sql and phase3 to phase6. Safe to re-run. Drops no data. Creates NO tables: it only adds functions, one view,
-- two more allowed audit target types and the protections that make the activity logs tamper-proof.
-- All times are UTC. Every number is computed from your real tables; nothing is stored or invented.

-- ============ 1. Activity logs: new event kinds + tamper protection ============
alter table public.admin_audit_log drop constraint if exists admin_audit_log_target_type_check;
alter table public.admin_audit_log add constraint admin_audit_log_target_type_check check (target_type in ('client','trainer','link','complaint','announcement','session','report'));

-- admin_audit_log and moderation_log can only ever be appended to through the admin functions. Nobody using the API (not even an admin)
-- can edit, delete or truncate a row. (Only the project owner / service role in the Supabase dashboard can, deliberately.)
create or replace function public.protect_audit_log() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.role() in ('anon','authenticated') then raise exception 'The activity log is append-only' using errcode = '42501'; end if;
  return coalesce(new, old);
end $$;
drop trigger if exists trg_protect_audit_log on public.admin_audit_log;
create trigger trg_protect_audit_log before update or delete on public.admin_audit_log for each row execute function public.protect_audit_log();
drop trigger if exists trg_protect_audit_log_truncate on public.admin_audit_log;
create trigger trg_protect_audit_log_truncate before truncate on public.admin_audit_log for each statement execute function public.protect_audit_log();
drop trigger if exists trg_protect_modlog_truncate on public.moderation_log;
create trigger trg_protect_modlog_truncate before truncate on public.moderation_log for each statement execute function public.protect_modlog();
-- Belt and braces: the API roles get no write privileges on the two logs at all (RLS already has no write policies).
revoke insert, update, delete, truncate on public.admin_audit_log, public.moderation_log from anon, authenticated;

-- ============ 2. One read view over ALL admin activity (audit log + community moderation log) ============
-- category: session (login/logout) | trainer | client (accounts and assignments) | community | complaint | notification | report
create or replace view public.admin_activity_overview with (security_invoker = true) as
select x.id, x.created_at, x.admin_id, x.admin_email, coalesce(p.full_name, x.admin_email) as admin_name, x.action, x.category, x.target_type, x.target_id, x.target_label, x.details, x.note
from (
  select a.id, a.created_at, a.admin_id, a.admin_email, a.action, a.target_type, a.target_id, a.target_label, a.details, a.note,
         case when a.target_type = 'session' then 'session' when a.target_type = 'trainer' then 'trainer' when a.target_type in ('client','link') then 'client'
              when a.target_type = 'complaint' then 'complaint' when a.target_type = 'announcement' then 'notification' when a.target_type = 'report' then 'report' else 'other' end as category
  from public.admin_audit_log a
  union all
  select m.id, m.created_at, m.admin_id, m.admin_email, m.action, m.target_type, m.target_id, m.target_label, m.details, m.note, 'community'
  from public.moderation_log m
) x left join public.profiles p on p.id = x.admin_id
where public.is_admin();

-- ============ 3. Recording admin sign-in / sign-out and report exports (admin only; the server calls these) ============
create or replace function public.admin_log_session(p_event text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  if p_event not in ('login','logout') then raise exception 'invalid_action' using errcode = '22023'; end if;
  perform public._asaudit('admin_' || p_event, 'session', auth.uid(), (select email from auth.users where id = auth.uid()), null, null);
end $$;

create or replace function public.admin_log_report_export(p_period text, p_from date, p_to date, p_rows int) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  if p_period not in ('daily','weekly','monthly') or p_from is null or p_to is null then raise exception 'invalid_action' using errcode = '22023'; end if;
  perform public._asaudit('report_exported', 'report', null, p_period || ' report ' || p_from || ' to ' || p_to, jsonb_build_object('period', p_period, 'from', p_from, 'to', p_to, 'rows', p_rows), null);
end $$;

-- ============ 4. Analytics functions (all check is_admin(); all read-only) ============
-- Totals and breakdowns for the dashboard and the Trainer / Client / Community tabs.
create or replace function public.admin_analytics_summary() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare t jsonb; c jsonb; m jsonb; s jsonb; a jsonb; top jsonb;
begin
  if not public.is_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  t := jsonb_build_object(
    'total', (select count(*) from public.trainer_profiles), 'verified', (select count(*) from public.trainer_profiles where status = 'verified'),
    'pending', (select count(*) from public.trainer_profiles where status = 'pending'), 'resubmission', (select count(*) from public.trainer_profiles where status = 'resubmission_requested'),
    'rejected', (select count(*) from public.trainer_profiles where status = 'rejected'), 'suspended', (select count(*) from public.trainer_profiles where status = 'suspended'),
    'active', (select count(*) from public.trainer_profiles where status = 'verified' and is_active),
    'with_clients', (select count(distinct l.trainer_id) from public.client_trainer_links l join public.trainer_profiles tp on tp.user_id = l.trainer_id where l.ended_at is null and tp.status = 'verified'),
    'verified_without_clients', (select count(*) from public.trainer_profiles tp where tp.status = 'verified' and not exists (select 1 from public.client_trainer_links l where l.trainer_id = tp.user_id and l.ended_at is null)));
  select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'name', q.name, 'status', q.status, 'clients', q.n) order by q.n desc, q.name), '[]'::jsonb) into top from (
    select tp.user_id as id, coalesce(p.full_name, p.email, 'Unnamed trainer') as name, tp.status, (select count(*) from public.client_trainer_links l where l.trainer_id = tp.user_id and l.ended_at is null) as n
    from public.trainer_profiles tp left join public.profiles p on p.id = tp.user_id order by n desc, name limit 10) q;
  t := t || jsonb_build_object('top_by_clients', top);
  c := jsonb_build_object(
    'total', (select count(*) from public.profiles where role = 'client'), 'active', (select count(*) from public.profiles where role = 'client' and account_status = 'active'),
    'suspended', (select count(*) from public.profiles where role = 'client' and account_status = 'suspended'), 'deactivated', (select count(*) from public.profiles where role = 'client' and account_status = 'deactivated'),
    'assigned', (select count(distinct l.client_id) from public.client_trainer_links l join public.profiles cp on cp.id = l.client_id and cp.role = 'client' where l.ended_at is null),
    'new_7d', (select count(*) from public.profiles where role = 'client' and created_at >= now() - interval '7 days'), 'new_30d', (select count(*) from public.profiles where role = 'client' and created_at >= now() - interval '30 days'));
  m := jsonb_build_object(
    'members', (select count(*) from public.profiles where role = 'client' and account_status = 'active' and community_status = 'active'),
    'posts', (select count(*) from public.posts x join public.profiles a on a.id = x.author_id and a.role = 'client'),
    'posts_published', (select count(*) from public.posts x join public.profiles a on a.id = x.author_id and a.role = 'client' where x.status = 'published'),
    'posts_flagged', (select count(*) from public.posts x join public.profiles a on a.id = x.author_id and a.role = 'client' where x.status = 'flagged'),
    'posts_removed', (select count(*) from public.posts x join public.profiles a on a.id = x.author_id and a.role = 'client' where x.status = 'removed'),
    'comments', (select count(*) from public.post_comments x join public.profiles a on a.id = x.author_id and a.role = 'client'),
    'comments_removed', (select count(*) from public.post_comments x join public.profiles a on a.id = x.author_id and a.role = 'client' where x.status = 'removed'),
    'likes', (select count(*) from public.post_likes l join public.posts x on x.id = l.post_id join public.profiles a on a.id = x.author_id and a.role = 'client'),
    'reports', (select count(*) from public.reports where target_type in ('post','comment','user')),
    'reports_pending', (select count(*) from public.reports where target_type in ('post','comment','user') and status = 'pending'),
    'reports_reviewing', (select count(*) from public.reports where target_type in ('post','comment','user') and status = 'reviewing'),
    'reports_resolved', (select count(*) from public.reports where target_type in ('post','comment','user') and status = 'resolved'),
    'reports_dismissed', (select count(*) from public.reports where target_type in ('post','comment','user') and status = 'dismissed'),
    'members_restricted', (select count(*) from public.profiles where role = 'client' and community_status <> 'active'));
  s := jsonb_build_object(
    'total', (select count(*) from public.support_complaints), 'open', (select count(*) from public.support_complaints where status = 'open'),
    'in_progress', (select count(*) from public.support_complaints where status = 'in_progress'), 'resolved', (select count(*) from public.support_complaints where status = 'resolved'),
    'closed', (select count(*) from public.support_complaints where status = 'closed'), 'unread', (select count(*) from public.support_complaints where admin_unread),
    'avg_resolution_hours', (select round((extract(epoch from avg(resolved_at - created_at)) / 3600)::numeric, 1) from public.support_complaints where resolved_at is not null),
    'by_category', (select coalesce(jsonb_object_agg(category, n), '{}'::jsonb) from (select category, count(*) n from public.support_complaints group by 1) z),
    'by_priority', (select coalesce(jsonb_object_agg(priority, n), '{}'::jsonb) from (select priority, count(*) n from public.support_complaints group by 1) z));
  a := jsonb_build_object('actions', (select count(*) from public.admin_activity_overview where category <> 'session'), 'logins_30d', (select count(*) from public.admin_activity_overview where action = 'admin_login' and created_at >= now() - interval '30 days'));
  return jsonb_build_object('trainers', t, 'clients', c, 'community', m, 'complaints', s, 'admin', a);
end $$;

-- One row per day / week (Monday) / month with every activity metric, zero-filled. Counts only fall inside [p_from, p_to] (UTC days).
create or replace function public.admin_activity_series(p_from date, p_to date, p_bucket text)
returns table (bucket date, trainer_registrations int, trainer_approvals int, trainer_rejections int, client_registrations int, posts int, comments int, likes int, reports int, content_removed int, complaints int, complaints_resolved int, admin_actions int)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare step interval; buckets int;
begin
  if not public.is_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  if p_bucket not in ('day','week','month') then raise exception 'invalid_action' using errcode = '22023'; end if;
  if p_from is null or p_to is null or p_from > p_to then raise exception 'invalid_range' using errcode = '22023'; end if;
  if p_to - p_from > 3700 then raise exception 'range_too_large' using errcode = '22023'; end if;
  step := case p_bucket when 'day' then interval '1 day' when 'week' then interval '1 week' else interval '1 month' end;
  select count(*) into buckets from generate_series(date_trunc(p_bucket, p_from::timestamp), p_to::timestamp, step);
  if buckets > 400 then raise exception 'range_too_large' using errcode = '22023'; end if;
  return query
  with lo as (select (p_from::timestamp at time zone 'utc') as a, ((p_to + 1)::timestamp at time zone 'utc') as z),
  b as (select g::date as d from generate_series(date_trunc(p_bucket, p_from::timestamp), p_to::timestamp, step) g),
  tr as (select date_trunc(p_bucket, x.created_at at time zone 'utc')::date as d, count(*)::int as n from public.trainer_profiles x, lo where x.created_at >= lo.a and x.created_at < lo.z group by 1),
  ta as (select date_trunc(p_bucket, x.created_at at time zone 'utc')::date as d, count(*)::int as n from public.trainer_verification_events x, lo where x.action = 'approve' and x.created_at >= lo.a and x.created_at < lo.z group by 1),
  tj as (select date_trunc(p_bucket, x.created_at at time zone 'utc')::date as d, count(*)::int as n from public.trainer_verification_events x, lo where x.action = 'reject' and x.created_at >= lo.a and x.created_at < lo.z group by 1),
  cr as (select date_trunc(p_bucket, x.created_at at time zone 'utc')::date as d, count(*)::int as n from public.profiles x, lo where x.role = 'client' and x.created_at >= lo.a and x.created_at < lo.z group by 1),
  po as (select date_trunc(p_bucket, x.created_at at time zone 'utc')::date as d, count(*)::int as n from public.posts x join public.profiles u on u.id = x.author_id and u.role = 'client', lo where x.created_at >= lo.a and x.created_at < lo.z group by 1),
  co as (select date_trunc(p_bucket, x.created_at at time zone 'utc')::date as d, count(*)::int as n from public.post_comments x join public.profiles u on u.id = x.author_id and u.role = 'client', lo where x.created_at >= lo.a and x.created_at < lo.z group by 1),
  li as (select date_trunc(p_bucket, l.created_at at time zone 'utc')::date as d, count(*)::int as n from public.post_likes l join public.posts x on x.id = l.post_id join public.profiles u on u.id = x.author_id and u.role = 'client', lo where l.created_at >= lo.a and l.created_at < lo.z group by 1),
  re as (select date_trunc(p_bucket, x.created_at at time zone 'utc')::date as d, count(*)::int as n from public.reports x, lo where x.target_type in ('post','comment','user') and x.created_at >= lo.a and x.created_at < lo.z group by 1),
  rm as (select date_trunc(p_bucket, x.created_at at time zone 'utc')::date as d, count(*)::int as n from public.moderation_log x, lo where x.action in ('post_removed','comment_removed') and x.created_at >= lo.a and x.created_at < lo.z group by 1),
  cp as (select date_trunc(p_bucket, x.created_at at time zone 'utc')::date as d, count(*)::int as n from public.support_complaints x, lo where x.created_at >= lo.a and x.created_at < lo.z group by 1),
  cs as (select date_trunc(p_bucket, x.created_at at time zone 'utc')::date as d, count(*)::int as n from public.support_history x, lo where x.event = 'status_changed' and x.details ->> 'to' = 'resolved' and x.created_at >= lo.a and x.created_at < lo.z group by 1),
  aa as (select date_trunc(p_bucket, x.created_at at time zone 'utc')::date as d, count(*)::int as n from public.admin_activity_overview x, lo where x.category <> 'session' and x.created_at >= lo.a and x.created_at < lo.z group by 1)
  select b.d, coalesce(tr.n, 0), coalesce(ta.n, 0), coalesce(tj.n, 0), coalesce(cr.n, 0), coalesce(po.n, 0), coalesce(co.n, 0), coalesce(li.n, 0), coalesce(re.n, 0), coalesce(rm.n, 0), coalesce(cp.n, 0), coalesce(cs.n, 0), coalesce(aa.n, 0)
  from b left join tr on tr.d = b.d left join ta on ta.d = b.d left join tj on tj.d = b.d left join cr on cr.d = b.d left join po on po.d = b.d left join co on co.d = b.d left join li on li.d = b.d
       left join re on re.d = b.d left join rm on rm.d = b.d left join cp on cp.d = b.d left join cs on cs.d = b.d left join aa on aa.d = b.d order by b.d;
end $$;

-- Community: when are posts and comments written? kind = 'hour' (slot 0-23, UTC) or 'dow' (slot 0 = Sunday ... 6 = Saturday). Zero-filled.
create or replace function public.admin_community_profile(p_from date, p_to date)
returns table (kind text, slot int, n int)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_from > p_to then raise exception 'invalid_range' using errcode = '22023'; end if;
  if p_to - p_from > 3700 then raise exception 'range_too_large' using errcode = '22023'; end if;
  return query
  with ev as (
    select x.created_at as ts from public.posts x join public.profiles u on u.id = x.author_id and u.role = 'client'
    union all select x.created_at from public.post_comments x join public.profiles u on u.id = x.author_id and u.role = 'client'),
  f as (select ts at time zone 'utc' as t from ev where ts >= (p_from::timestamp at time zone 'utc') and ts < ((p_to + 1)::timestamp at time zone 'utc'))
  select 'hour'::text, h, (select count(*)::int from f where extract(hour from f.t)::int = h) from generate_series(0, 23) h
  union all
  select 'dow'::text, d, (select count(*)::int from f where extract(dow from f.t)::int = d) from generate_series(0, 6) d;
end $$;

revoke all on function public.admin_log_session(text), public.admin_log_report_export(text, date, date, int), public.admin_analytics_summary(),
  public.admin_activity_series(date, date, text), public.admin_community_profile(date, date) from public, anon;
grant execute on function public.admin_log_session(text), public.admin_log_report_export(text, date, date, int), public.admin_analytics_summary(),
  public.admin_activity_series(date, date, text), public.admin_community_profile(date, date) to authenticated;
