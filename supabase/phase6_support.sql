-- FitTrack Admin, PHASE 6: Complaints (support requests) and Notifications / announcements.
-- Run AFTER schema.sql, phase3_trainers.sql, phase4_clients.sql and phase5_community.sql. Safe to re-run. Drops no data.
-- It only ADDS tables and functions. It does not touch RLS on any table the Trainer/Client apps already use.
--
-- How the apps use it (users never write to these tables directly, only through these functions):
--   select public.support_submit('technical', 'App crashes', 'Details...');      -- a Trainer or Client files a complaint
--   select public.support_user_reply('<complaint id>', 'More info...');           -- the user answers an admin reply
--   select * from support_complaints / support_replies / user_notifications       -- RLS: only the user's OWN rows
--   select public.notif_mark_delivered(array['<id>']);  select public.notif_mark_read(array['<id>']);  -- tracking

-- ============ 1. Audit log: allow complaint and announcement targets ============
alter table public.admin_audit_log drop constraint if exists admin_audit_log_target_type_check;
alter table public.admin_audit_log add constraint admin_audit_log_target_type_check check (target_type in ('client','trainer','link','complaint','announcement'));

-- ============ 2. Tables ============
create table if not exists public.support_complaints (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  category text not null check (category in ('account','technical','workout','trainer','community','other')),
  subject text not null check (char_length(btrim(subject)) between 3 and 120),
  description text not null check (char_length(btrim(description)) between 5 and 4000),
  priority text not null default 'normal' check (priority in ('low','normal','high','urgent')),
  status text not null default 'open' check (status in ('open','in_progress','resolved','closed')),
  admin_unread boolean not null default true,            -- true until an admin opens it, set again by a new complaint or a user reply
  resolution_note text,
  resolved_at timestamptz,
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists complaints_status_idx on public.support_complaints (status, created_at desc);
create index if not exists complaints_user_idx on public.support_complaints (user_id, created_at desc);

-- Conversation: public replies (admin <-> user) and internal admin notes (is_note = true, never visible to users).
create table if not exists public.support_replies (
  id uuid primary key default gen_random_uuid(),
  complaint_id uuid not null references public.support_complaints(id) on delete cascade,
  author_id uuid references auth.users(id) on delete set null,
  author_kind text not null check (author_kind in ('admin','user')),
  author_email text,
  body text not null check (char_length(btrim(body)) between 1 and 4000),
  is_note boolean not null default false,
  created_at timestamptz not null default now(),
  check (not is_note or author_kind = 'admin')
);
create index if not exists replies_complaint_idx on public.support_replies (complaint_id, created_at);

-- Append-only complaint history (status / priority / reply / note events). Admin-only.
create table if not exists public.support_history (
  id uuid primary key default gen_random_uuid(),
  complaint_id uuid not null references public.support_complaints(id) on delete cascade,
  event text not null,
  actor_id uuid references auth.users(id) on delete set null,
  actor_email text,
  actor_kind text not null default 'admin' check (actor_kind in ('admin','user')),
  details jsonb,
  note text,
  created_at timestamptz not null default now()
);
create index if not exists history_complaint_idx on public.support_history (complaint_id, created_at);

-- Announcements composed by admins. Recipients get one user_notifications row each.
create table if not exists public.announcements (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 2 and 120),
  message text not null check (char_length(btrim(message)) between 1 and 2000),
  kind text not null default 'announcement' check (kind in ('announcement','important','update')),
  audience text not null check (audience in ('all_clients','all_trainers','selected')),
  status text not null default 'active' check (status in ('active','cancelled')),
  scheduled_for timestamptz,                                -- null = sent immediately
  recipient_count int not null default 0,
  created_by uuid references auth.users(id) on delete set null,
  created_by_email text,
  created_at timestamptz not null default now(),
  cancelled_at timestamptz,
  cancel_note text
);
create index if not exists announcements_created_idx on public.announcements (created_at desc);

-- What a user sees. deliver_at in the future = scheduled (hidden from the user by RLS until then).
create table if not exists public.user_notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('announcement','important','update','complaint_reply','complaint_status')),
  title text not null,
  message text not null,
  announcement_id uuid references public.announcements(id) on delete cascade,
  complaint_id uuid references public.support_complaints(id) on delete cascade,
  deliver_at timestamptz not null default now(),
  delivered_at timestamptz,                                 -- set by the app via notif_mark_delivered
  read_at timestamptz,                                      -- set by the app via notif_mark_read
  created_at timestamptz not null default now()
);
create index if not exists unotif_user_idx on public.user_notifications (user_id, deliver_at desc);
create index if not exists unotif_ann_idx on public.user_notifications (announcement_id);

-- ============ 3. Safeguards: history/replies are append-only, user-facing fields cannot be forged ============
create or replace function public.protect_support_log() returns trigger language plpgsql as $$
begin
  if auth.role() in ('anon','authenticated') then raise exception 'This log is append-only' using errcode = '42501'; end if;
  return coalesce(old, new);
end $$;
drop trigger if exists trg_protect_support_history on public.support_history;
create trigger trg_protect_support_history before update or delete on public.support_history for each row execute function public.protect_support_log();
drop trigger if exists trg_protect_support_replies on public.support_replies;
create trigger trg_protect_support_replies before update or delete on public.support_replies for each row execute function public.protect_support_log();

create or replace function public.touch_complaint() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;
drop trigger if exists trg_touch_complaint on public.support_complaints;
create trigger trg_touch_complaint before update on public.support_complaints for each row execute function public.touch_complaint();

-- ============ 4. Internal helpers (not callable by API users) ============
create or replace function public._chist(p_cid uuid, p_event text, p_details jsonb, p_note text, p_kind text default 'admin') returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into public.support_history (complaint_id, event, actor_id, actor_email, actor_kind, details, note)
  values (p_cid, p_event, auth.uid(), (select email from auth.users where id = auth.uid()), p_kind, p_details, p_note);
end $$;

create or replace function public._asaudit(p_action text, p_type text, p_id uuid, p_label text, p_details jsonb, p_note text) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into public.admin_audit_log (admin_id, admin_email, action, target_type, target_id, target_label, details, note)
  values (auth.uid(), (select email from auth.users where id = auth.uid()), p_action, p_type, p_id, p_label, p_details, p_note);
end $$;
revoke all on function public._chist(uuid, text, jsonb, text, text), public._asaudit(text, text, uuid, text, jsonb, text) from public, anon, authenticated;

-- ============ 5. User functions (a signed-in Trainer or Client; every function only touches the caller's own rows) ============
create or replace function public.support_submit(p_category text, p_subject text, p_description text) returns uuid
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); s text := btrim(coalesce(p_subject, '')); d text := btrim(coalesce(p_description, '')); pf public.profiles; cid uuid;
begin
  if uid is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  select * into pf from public.profiles where id = uid;
  if not found or pf.role not in ('client','trainer') then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if p_category not in ('account','technical','workout','trainer','community','other') then raise exception 'invalid_category' using errcode = '22023'; end if;
  if char_length(s) < 3 or char_length(s) > 120 then raise exception 'subject_invalid' using errcode = '22023'; end if;
  if char_length(d) < 5 or char_length(d) > 4000 then raise exception 'description_invalid' using errcode = '22023'; end if;
  if (select count(*) from public.support_complaints where user_id = uid and created_at > now() - interval '1 day') >= 10 then raise exception 'too_many_requests' using errcode = 'P0001'; end if;
  insert into public.support_complaints (user_id, category, subject, description) values (uid, p_category, s, d) returning id into cid;
  perform public._chist(cid, 'created', jsonb_build_object('category', p_category), null, 'user');
  insert into public.admin_notifications (title, body) values ('New complaint: ' || left(s, 80), coalesce(pf.full_name, pf.email, 'A user') || ' (' || pf.role || ') · ' || p_category);
  return cid;
end $$;

create or replace function public.support_user_reply(p_complaint_id uuid, p_body text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); c public.support_complaints; b text := btrim(coalesce(p_body, '')); em text; pf public.profiles; reopened boolean := false;
begin
  if uid is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  select * into c from public.support_complaints where id = p_complaint_id and user_id = uid for update;
  if not found then raise exception 'complaint_not_found' using errcode = 'P0002'; end if;
  if c.status = 'closed' then raise exception 'complaint_closed' using errcode = 'P0001'; end if;
  if char_length(b) < 1 or char_length(b) > 4000 then raise exception 'body_invalid' using errcode = '22023'; end if;
  select email into em from auth.users where id = uid;
  insert into public.support_replies (complaint_id, author_id, author_kind, author_email, body) values (c.id, uid, 'user', em, b);
  if c.status = 'resolved' then reopened := true; update public.support_complaints set status = 'open', resolved_at = null, admin_unread = true where id = c.id;
  else update public.support_complaints set admin_unread = true where id = c.id; end if;
  perform public._chist(c.id, 'user_reply', jsonb_build_object('reopened', reopened), null, 'user');
  select * into pf from public.profiles where id = uid;
  insert into public.admin_notifications (title, body) values ('New reply on: ' || left(c.subject, 80), coalesce(pf.full_name, pf.email, 'A user'));
  return jsonb_build_object('ok', true, 'reopened', reopened);
end $$;

create or replace function public.notif_mark_delivered(p_ids uuid[]) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if auth.uid() is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  update public.user_notifications set delivered_at = now() where user_id = auth.uid() and id = any(coalesce(p_ids, '{}')) and deliver_at <= now() and delivered_at is null;
  get diagnostics n = row_count; return n;
end $$;
create or replace function public.notif_mark_read(p_ids uuid[]) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if auth.uid() is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  update public.user_notifications set read_at = now(), delivered_at = coalesce(delivered_at, now()) where user_id = auth.uid() and id = any(coalesce(p_ids, '{}')) and deliver_at <= now() and read_at is null;
  get diagnostics n = row_count; return n;
end $$;

-- ============ 6. Admin functions (the ONLY way an admin changes complaints / sends announcements) ============
create or replace function public._complaint_label(c public.support_complaints) returns text
language sql stable security definer set search_path = public as $$
  select left(c.subject, 60) || ' (' || coalesce((select coalesce(full_name, email) from public.profiles where id = c.user_id), 'unknown user') || ')';
$$;
revoke all on function public._complaint_label(public.support_complaints) from public, anon, authenticated;

create or replace function public.admin_complaint_mark_read(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  update public.support_complaints set admin_unread = false where id = p_id and admin_unread;
end $$;

create or replace function public.admin_complaint_reply(p_id uuid, p_body text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c public.support_complaints; b text := btrim(coalesce(p_body, '')); em text; moved boolean := false;
begin
  if not public.is_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  if char_length(b) < 1 then raise exception 'body_required' using errcode = '22023'; end if;
  if char_length(b) > 4000 then raise exception 'body_too_long' using errcode = '22023'; end if;
  select * into c from public.support_complaints where id = p_id for update;
  if not found then raise exception 'complaint_not_found' using errcode = 'P0002'; end if;
  if c.status = 'closed' then raise exception 'complaint_closed' using errcode = 'P0001'; end if;
  select email into em from auth.users where id = auth.uid();
  insert into public.support_replies (complaint_id, author_id, author_kind, author_email, body) values (c.id, auth.uid(), 'admin', em, b);
  if c.status = 'open' then moved := true; update public.support_complaints set status = 'in_progress', admin_unread = false where id = c.id;
  else update public.support_complaints set admin_unread = false where id = c.id; end if;
  perform public._chist(c.id, 'reply', jsonb_build_object('status_moved', moved), left(b, 200));
  if moved then perform public._chist(c.id, 'status_changed', jsonb_build_object('from', 'open', 'to', 'in_progress', 'automatic', true), null); end if;
  insert into public.user_notifications (user_id, kind, title, message, complaint_id) values (c.user_id, 'complaint_reply', 'New reply to your request', 'Support replied to "' || left(c.subject, 80) || '": ' || left(b, 300), c.id);
  perform public._asaudit('complaint_reply', 'complaint', c.id, public._complaint_label(c), jsonb_build_object('status_moved', moved), left(b, 200));
  return jsonb_build_object('status', case when moved then 'in_progress' else c.status end);
end $$;

create or replace function public.admin_complaint_status(p_id uuid, p_status text, p_note text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c public.support_complaints; n text := nullif(btrim(coalesce(p_note, '')), ''); msg text;
begin
  if not public.is_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  if p_status not in ('open','in_progress','resolved','closed') then raise exception 'invalid_action' using errcode = '22023'; end if;
  if n is not null and char_length(n) > 1000 then raise exception 'note_too_long' using errcode = '22023'; end if;
  select * into c from public.support_complaints where id = p_id for update;
  if not found then raise exception 'complaint_not_found' using errcode = 'P0002'; end if;
  if c.status = 'closed' or c.status = p_status then raise exception 'invalid_transition:%', c.status using errcode = 'P0001'; end if;
  if p_status = 'open' and c.status <> 'resolved' then raise exception 'invalid_transition:%', c.status using errcode = 'P0001'; end if;   -- Open is only for re-opening a resolved request
  if p_status in ('resolved','closed') and n is null then raise exception 'note_required' using errcode = '22023'; end if;
  update public.support_complaints set status = p_status, admin_unread = false,
    resolved_at = case when p_status = 'resolved' then now() when p_status in ('open','in_progress') then null else resolved_at end,
    closed_at = case when p_status = 'closed' then now() else closed_at end,
    resolution_note = case when p_status in ('resolved','closed') then n else resolution_note end where id = c.id;
  perform public._chist(c.id, 'status_changed', jsonb_build_object('from', c.status, 'to', p_status), n);
  msg := case p_status when 'in_progress' then 'is being looked at' when 'resolved' then 'was marked as resolved' when 'closed' then 'was closed' else 'was re-opened' end;
  insert into public.user_notifications (user_id, kind, title, message, complaint_id) values (c.user_id, 'complaint_status', 'Your request ' || msg, '"' || left(c.subject, 80) || '" ' || msg || '.' || coalesce(' ' || left(n, 300), ''), c.id);
  perform public._asaudit('complaint_' || p_status, 'complaint', c.id, public._complaint_label(c), jsonb_build_object('from', c.status, 'to', p_status), n);
  return jsonb_build_object('status', p_status);
end $$;

create or replace function public.admin_complaint_priority(p_id uuid, p_priority text, p_note text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c public.support_complaints; n text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if not public.is_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  if p_priority not in ('low','normal','high','urgent') then raise exception 'invalid_action' using errcode = '22023'; end if;
  if n is not null and char_length(n) > 1000 then raise exception 'note_too_long' using errcode = '22023'; end if;
  select * into c from public.support_complaints where id = p_id for update;
  if not found then raise exception 'complaint_not_found' using errcode = 'P0002'; end if;
  if c.status = 'closed' or c.priority = p_priority then raise exception 'invalid_transition:%', c.status using errcode = 'P0001'; end if;
  update public.support_complaints set priority = p_priority, admin_unread = false where id = c.id;
  perform public._chist(c.id, 'priority_changed', jsonb_build_object('from', c.priority, 'to', p_priority), n);
  perform public._asaudit('complaint_priority', 'complaint', c.id, public._complaint_label(c), jsonb_build_object('from', c.priority, 'to', p_priority), n);
  return jsonb_build_object('priority', p_priority);
end $$;

create or replace function public.admin_complaint_note(p_id uuid, p_note text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c public.support_complaints; n text := nullif(btrim(coalesce(p_note, '')), ''); em text;
begin
  if not public.is_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  if n is null then raise exception 'note_required' using errcode = '22023'; end if;
  if char_length(n) > 1000 then raise exception 'note_too_long' using errcode = '22023'; end if;
  select * into c from public.support_complaints where id = p_id;
  if not found then raise exception 'complaint_not_found' using errcode = 'P0002'; end if;
  select email into em from auth.users where id = auth.uid();
  insert into public.support_replies (complaint_id, author_id, author_kind, author_email, body, is_note) values (c.id, auth.uid(), 'admin', em, n, true);
  perform public._chist(c.id, 'note', null, left(n, 200));
  perform public._asaudit('complaint_note', 'complaint', c.id, public._complaint_label(c), null, left(n, 200));
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.admin_send_announcement(p_title text, p_message text, p_kind text, p_audience text, p_user_ids uuid[] default null, p_scheduled_for timestamptz default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare t text := btrim(coalesce(p_title, '')); m text := btrim(coalesce(p_message, '')); aid uuid; cnt int; ids uuid[]; sched timestamptz; em text; later boolean;
begin
  if not public.is_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  if char_length(t) < 2 or char_length(t) > 120 then raise exception 'title_invalid' using errcode = '22023'; end if;
  if char_length(m) < 1 or char_length(m) > 2000 then raise exception 'message_invalid' using errcode = '22023'; end if;
  if p_kind not in ('announcement','important','update') or p_audience not in ('all_clients','all_trainers','selected') then raise exception 'invalid_action' using errcode = '22023'; end if;
  sched := p_scheduled_for;
  if sched is not null and sched <= now() + interval '1 minute' then sched := null; end if;      -- a time that is already (almost) here means "send now"
  if sched is not null and sched > now() + interval '1 year' then raise exception 'schedule_invalid' using errcode = '22023'; end if;
  later := sched is not null;
  if p_audience = 'all_clients' then select array_agg(id) into ids from public.profiles where role = 'client' and account_status = 'active';
  elsif p_audience = 'all_trainers' then select array_agg(id) into ids from public.profiles where role = 'trainer' and account_status = 'active';
  else
    select array_agg(distinct x) into ids from unnest(coalesce(p_user_ids, '{}')) x;
    if coalesce(array_length(ids, 1), 0) < 1 then raise exception 'no_recipients' using errcode = '22023'; end if;
    if array_length(ids, 1) > 200 then raise exception 'too_many_recipients' using errcode = '22023'; end if;
    if (select count(*) from public.profiles where id = any(ids) and role in ('client','trainer') and account_status = 'active') <> array_length(ids, 1) then raise exception 'recipient_invalid' using errcode = '22023'; end if;
  end if;
  if coalesce(array_length(ids, 1), 0) = 0 then raise exception 'no_recipients' using errcode = '22023'; end if;
  select email into em from auth.users where id = auth.uid();
  insert into public.announcements (title, message, kind, audience, scheduled_for, recipient_count, created_by, created_by_email) values (t, m, p_kind, p_audience, sched, array_length(ids, 1), auth.uid(), em) returning id into aid;
  insert into public.user_notifications (user_id, kind, title, message, announcement_id, deliver_at) select u, p_kind, t, m, aid, coalesce(sched, now()) from unnest(ids) u;
  get diagnostics cnt = row_count;
  perform public._asaudit(case when later then 'announcement_scheduled' else 'announcement_sent' end, 'announcement', aid, left(t, 80),
    jsonb_build_object('audience', p_audience, 'kind', p_kind, 'recipients', cnt, 'scheduled_for', sched), null);
  return jsonb_build_object('id', aid, 'recipients', cnt, 'scheduled', later);
end $$;

create or replace function public.admin_cancel_announcement(p_id uuid, p_note text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a public.announcements; n text := nullif(btrim(coalesce(p_note, '')), ''); cnt int;
begin
  if not public.is_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  if n is not null and char_length(n) > 1000 then raise exception 'note_too_long' using errcode = '22023'; end if;
  select * into a from public.announcements where id = p_id for update;
  if not found then raise exception 'announcement_not_found' using errcode = 'P0002'; end if;
  if a.status = 'cancelled' or a.scheduled_for is null or a.scheduled_for <= now() then raise exception 'not_cancellable' using errcode = 'P0001'; end if;
  delete from public.user_notifications where announcement_id = a.id and deliver_at > now();
  get diagnostics cnt = row_count;
  update public.announcements set status = 'cancelled', cancelled_at = now(), cancel_note = n where id = a.id;
  perform public._asaudit('announcement_cancelled', 'announcement', a.id, left(a.title, 80), jsonb_build_object('recipients_removed', cnt), n);
  return jsonb_build_object('cancelled', true, 'recipients_removed', cnt);
end $$;

revoke all on function public.admin_complaint_mark_read(uuid), public.admin_complaint_reply(uuid, text), public.admin_complaint_status(uuid, text, text), public.admin_complaint_priority(uuid, text, text),
  public.admin_complaint_note(uuid, text), public.admin_send_announcement(text, text, text, text, uuid[], timestamptz), public.admin_cancel_announcement(uuid, text),
  public.support_submit(text, text, text), public.support_user_reply(uuid, text), public.notif_mark_delivered(uuid[]), public.notif_mark_read(uuid[]) from public, anon;
grant execute on function public.admin_complaint_mark_read(uuid), public.admin_complaint_reply(uuid, text), public.admin_complaint_status(uuid, text, text), public.admin_complaint_priority(uuid, text, text),
  public.admin_complaint_note(uuid, text), public.admin_send_announcement(text, text, text, text, uuid[], timestamptz), public.admin_cancel_announcement(uuid, text),
  public.support_submit(text, text, text), public.support_user_reply(uuid, text), public.notif_mark_delivered(uuid[]), public.notif_mark_read(uuid[]) to authenticated;

-- ============ 7. Read views for the admin screens (security_invoker + explicit is_admin(): only admins get rows) ============
create or replace view public.admin_complaint_overview with (security_invoker = true) as
select c.id, c.user_id, p.full_name as user_name, p.email as user_email, p.role as user_role, c.category, c.subject, c.description, c.priority, c.status, c.admin_unread,
       c.resolution_note, c.resolved_at, c.closed_at, c.created_at, c.updated_at,
       (select count(*) from public.support_replies r where r.complaint_id = c.id and not r.is_note)::int as reply_count,
       (select max(r.created_at) from public.support_replies r where r.complaint_id = c.id and not r.is_note) as last_reply_at,
       coalesce((select r.author_kind = 'user' from public.support_replies r where r.complaint_id = c.id and not r.is_note order by r.created_at desc limit 1), true) as awaiting_admin
from public.support_complaints c join public.profiles p on p.id = c.user_id
where public.is_admin();

create or replace view public.admin_announcement_overview with (security_invoker = true) as
select a.id, a.title, a.message, a.kind, a.audience, a.status, a.scheduled_for, a.recipient_count, a.created_by_email, a.created_at, a.cancelled_at, a.cancel_note,
       case when a.status = 'cancelled' then 'cancelled' when a.scheduled_for is not null and a.scheduled_for > now() then 'scheduled' else 'sent' end as state,
       (select count(*) from public.user_notifications n where n.announcement_id = a.id)::int as sent_count,
       (select count(*) from public.user_notifications n where n.announcement_id = a.id and n.delivered_at is not null)::int as delivered_count,
       (select count(*) from public.user_notifications n where n.announcement_id = a.id and n.read_at is not null)::int as read_count
from public.announcements a
where public.is_admin();

-- ============ 8. RLS ============
alter table public.support_complaints enable row level security;
alter table public.support_replies enable row level security;
alter table public.support_history enable row level security;
alter table public.announcements enable row level security;
alter table public.user_notifications enable row level security;

drop policy if exists "own or admin complaints" on public.support_complaints;
create policy "own or admin complaints" on public.support_complaints for select to authenticated using (user_id = auth.uid() or public.is_admin());
-- Users see replies on their own complaints, but never the internal admin notes.
drop policy if exists "own replies or admin" on public.support_replies;
create policy "own replies or admin" on public.support_replies for select to authenticated
  using (public.is_admin() or (not is_note and exists (select 1 from public.support_complaints c where c.id = complaint_id and c.user_id = auth.uid())));
drop policy if exists "admins read history" on public.support_history;
create policy "admins read history" on public.support_history for select to authenticated using (public.is_admin());
drop policy if exists "admins read announcements" on public.announcements;
create policy "admins read announcements" on public.announcements for select to authenticated using (public.is_admin());
-- Users see only their own notifications, and only once they are due (scheduled ones stay hidden).
drop policy if exists "own due notifications or admin" on public.user_notifications;
create policy "own due notifications or admin" on public.user_notifications for select to authenticated using (public.is_admin() or (user_id = auth.uid() and deliver_at <= now()));
-- No insert/update/delete policies anywhere in this file: every change goes through the functions above.
