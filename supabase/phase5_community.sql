-- FitTrack Admin, PHASE 5: Community management.
-- Run AFTER schema.sql, phase3_trainers.sql and phase4_clients.sql. Safe to re-run. Drops no data.
-- Read section 6 before running on a live project: it turns on RLS for posts/reports (client-only community access).

-- ============ 1. Community account status (separate from the Phase 4 account status) ============
alter table public.profiles add column if not exists community_status text not null default 'active';
alter table public.profiles drop constraint if exists profiles_community_status_chk;
alter table public.profiles add constraint profiles_community_status_chk check (community_status in ('active','suspended','blocked'));

create or replace function public.protect_profile_community_status() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.role() in ('anon','authenticated') and not public.is_admin() then
    if tg_op = 'INSERT' then new.community_status := 'active';
    elsif new.community_status is distinct from old.community_status then raise exception 'Only admins can change community status' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_protect_profile_community_status on public.profiles;
create trigger trg_protect_profile_community_status before insert or update on public.profiles for each row execute function public.protect_profile_community_status();

-- A community member = an ACTIVE client whose community access is not suspended/blocked. Trainers are never members.
create or replace function public.is_community_client(uid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = uid and role = 'client' and account_status = 'active' and community_status = 'active');
$$;
grant execute on function public.is_community_client(uuid) to authenticated;

-- True when uid belongs to a client account (SECURITY DEFINER so RLS on profiles cannot hide the answer). Used to keep community content client-authored.
create or replace function public.is_client_user(uid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = uid and role = 'client');
$$;
grant execute on function public.is_client_user(uuid) to authenticated;

-- ============ 2. Content tables ============
-- Groups first (posts reference them).
create table if not exists public.community_groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 60),
  description text check (description is null or char_length(description) <= 500),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists community_groups_name_uq on public.community_groups (lower(btrim(name)));
create table if not exists public.group_members (
  group_id uuid not null references public.community_groups(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  joined_at timestamptz not null default now(),
  added_by uuid references auth.users(id) on delete set null,
  primary key (group_id, user_id)
);
create index if not exists group_members_user_idx on public.group_members (user_id);

-- posts already exists (schema.sql). Additive columns only.
alter table public.posts add column if not exists group_id uuid references public.community_groups(id) on delete set null;
alter table public.posts add column if not exists status_before_removal text;
alter table public.posts add column if not exists removed_at timestamptz;
alter table public.posts add column if not exists removed_by uuid references auth.users(id) on delete set null;
alter table public.posts add column if not exists removed_by_email text;
alter table public.posts add column if not exists removal_note text;
alter table public.posts drop constraint if exists posts_status_chk;
alter table public.posts add constraint posts_status_chk check (status in ('published','flagged','removed')) not valid;   -- existing rows are not rechecked
create index if not exists posts_created_idx on public.posts (created_at desc);
create index if not exists posts_author_idx on public.posts (author_id);

create table if not exists public.post_comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts(id) on delete cascade,
  author_id uuid references public.profiles(id) on delete set null,
  content text not null,
  status text not null default 'published' check (status in ('published','removed')),
  created_at timestamptz not null default now(),
  status_before_removal text,
  removed_at timestamptz,
  removed_by uuid references auth.users(id) on delete set null,
  removed_by_email text,
  removal_note text
);
create index if not exists comments_post_idx on public.post_comments (post_id, created_at);
create index if not exists comments_author_idx on public.post_comments (author_id);
create table if not exists public.post_likes (
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);
create table if not exists public.post_images (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts(id) on delete cascade,
  storage_path text not null,           -- path inside the private bucket community-media
  mime_type text,
  created_at timestamptz not null default now()
);
create index if not exists post_images_post_idx on public.post_images (post_id);

-- reports already exists (schema.sql). Additive columns for review.
alter table public.reports add column if not exists details text;
alter table public.reports add column if not exists target_user_id uuid references public.profiles(id) on delete set null;
alter table public.reports add column if not exists action_taken text;
alter table public.reports add column if not exists moderation_note text;
alter table public.reports add column if not exists reviewed_by uuid references auth.users(id) on delete set null;
alter table public.reports add column if not exists reviewed_by_email text;
alter table public.reports add column if not exists reviewed_at timestamptz;
alter table public.reports drop constraint if exists reports_target_type_chk;
alter table public.reports add constraint reports_target_type_chk check (target_type in ('post','comment','user','trainer')) not valid;
create index if not exists reports_target_idx on public.reports (target_type, target_id);
create index if not exists reports_target_user_idx on public.reports (target_user_id);

-- Append-only record of every moderation action (content snapshots are kept even if content is later changed).
create table if not exists public.moderation_log (
  id uuid primary key default gen_random_uuid(),
  admin_id uuid references auth.users(id) on delete set null,
  admin_email text,
  action text not null,
  target_type text not null check (target_type in ('post','comment','user','report','group')),
  target_id uuid,
  target_user_id uuid,
  target_label text,
  content_snapshot text,
  report_id uuid,
  details jsonb,
  note text,
  created_at timestamptz not null default now()
);
create index if not exists modlog_created_idx on public.moderation_log (created_at desc);
create index if not exists modlog_user_idx on public.moderation_log (target_user_id, created_at desc);
create index if not exists modlog_target_idx on public.moderation_log (target_id, created_at desc);

-- ============ 3. Triggers: safeguards ============
-- Non-admins can never remove/restore content or touch moderation fields.
create or replace function public.protect_content_moderation() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.role() in ('anon','authenticated') and not public.is_admin() then
    if tg_op = 'INSERT' then
      new.status := 'published'; new.status_before_removal := null; new.removed_at := null; new.removed_by := null; new.removed_by_email := null; new.removal_note := null;
    else
      if old.status = 'removed' then raise exception 'content_removed' using errcode = '42501'; end if;
      if new.status is distinct from old.status or new.removed_at is distinct from old.removed_at or new.removed_by is distinct from old.removed_by
         or new.removal_note is distinct from old.removal_note then raise exception 'Only admins can moderate content' using errcode = '42501'; end if;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_protect_post_moderation on public.posts;
create trigger trg_protect_post_moderation before insert or update on public.posts for each row execute function public.protect_content_moderation();
drop trigger if exists trg_protect_comment_moderation on public.post_comments;
create trigger trg_protect_comment_moderation before insert or update on public.post_comments for each row execute function public.protect_content_moderation();

-- Reported or removed content cannot be hard-deleted through the API (only by the project owner with the service role).
create or replace function public.protect_reported_content() returns trigger
language plpgsql security definer set search_path = public as $$
declare tt text := case tg_table_name when 'posts' then 'post' else 'comment' end; reported boolean;
begin
  if auth.role() in ('anon','authenticated') then
    select exists (select 1 from public.reports r where r.target_type = tt and r.target_id = old.id::text)
        or (tt = 'post' and exists (select 1 from public.reports r join public.post_comments c on r.target_type = 'comment' and r.target_id = c.id::text where c.post_id = old.id))
      into reported;
    if reported or old.status = 'removed' then raise exception 'protected_content' using errcode = '42501'; end if;
  end if;
  return old;
end $$;
drop trigger if exists trg_protect_post_delete on public.posts;
create trigger trg_protect_post_delete before delete on public.posts for each row execute function public.protect_reported_content();
drop trigger if exists trg_protect_comment_delete on public.post_comments;
create trigger trg_protect_comment_delete before delete on public.post_comments for each row execute function public.protect_reported_content();

-- Reports: clients can file them (always as "pending"), never edit or delete them. Admins use admin_resolve_report().
create or replace function public.prepare_report() returns trigger
language plpgsql security definer set search_path = public as $$
declare uid uuid;
begin
  if tg_op = 'DELETE' then
    if auth.role() in ('anon','authenticated') then raise exception 'protected_content' using errcode = '42501'; end if;
    return old;
  end if;
  if tg_op = 'UPDATE' then
    if auth.role() in ('anon','authenticated') and not public.is_admin() then raise exception 'Reports cannot be edited' using errcode = '42501'; end if;
    return new;
  end if;
  -- INSERT: work out who the report is about
  if new.target_user_id is null and new.target_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    if new.target_type = 'user' then new.target_user_id := new.target_id::uuid;
    elsif new.target_type = 'post' then select author_id into uid from public.posts where id = new.target_id::uuid; new.target_user_id := uid;
    elsif new.target_type = 'comment' then select author_id into uid from public.post_comments where id = new.target_id::uuid; new.target_user_id := uid;
    end if;
  end if;
  if auth.role() in ('anon','authenticated') and not public.is_admin() then
    new.status := 'pending'; new.action_taken := null; new.moderation_note := null; new.reviewed_by := null; new.reviewed_by_email := null; new.reviewed_at := null;
    if new.target_user_id is not null and new.target_user_id = new.reporter_id then raise exception 'cannot_report_self' using errcode = '22023'; end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_prepare_report on public.reports;
create trigger trg_prepare_report before insert or update or delete on public.reports for each row execute function public.prepare_report();

-- moderation_log is append-only for everyone using the API.
create or replace function public.protect_modlog() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.role() in ('anon','authenticated') then raise exception 'The moderation history is append-only' using errcode = '42501'; end if;
  return coalesce(new, old);
end $$;
drop trigger if exists trg_protect_modlog on public.moderation_log;
create trigger trg_protect_modlog before update or delete on public.moderation_log for each row execute function public.protect_modlog();

-- ============ 4. Admin functions (the ONLY write path for moderation) ============
create or replace function public._mlog(p_action text, p_type text, p_target uuid, p_user uuid, p_label text, p_snap text, p_report uuid, p_details jsonb, p_note text)
returns void language plpgsql security definer set search_path = public as $$
declare adm text;
begin
  select email into adm from auth.users where id = auth.uid();
  insert into public.moderation_log (admin_id, admin_email, action, target_type, target_id, target_user_id, target_label, content_snapshot, report_id, details, note)
  values (auth.uid(), adm, p_action, p_type, p_target, p_user, p_label, p_snap, p_report, p_details, p_note);
end $$;
revoke all on function public._mlog(text, text, uuid, uuid, text, text, uuid, jsonb, text) from public, anon, authenticated;

-- Soft removal / restore of a post or comment. Nothing is deleted: content stays in the table, flagged "removed".
create or replace function public.admin_moderate_content(p_type text, p_id uuid, p_action text, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare n text; adm text; po public.posts; co public.post_comments; st text; aid uuid; cont text; resolved int := 0; ns text;
begin
  if not public.is_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  if p_type not in ('post','comment') then raise exception 'invalid_action' using errcode = '22023'; end if;
  if p_action not in ('remove','restore') then raise exception 'invalid_action' using errcode = '22023'; end if;
  n := nullif(btrim(coalesce(p_note, '')), '');
  if n is not null and char_length(n) > 1000 then raise exception 'note_too_long' using errcode = '22023'; end if;
  if p_action = 'remove' and n is null then raise exception 'note_required' using errcode = '22023'; end if;
  select email into adm from auth.users where id = auth.uid();
  if p_type = 'post' then
    select * into po from public.posts where id = p_id for update;
    if not found then raise exception 'content_not_found' using errcode = 'P0002'; end if;
    st := po.status; aid := po.author_id; cont := po.content;
    if not exists (select 1 from public.profiles where id = aid and role = 'client') then raise exception 'content_not_found' using errcode = 'P0002'; end if;
  else
    select * into co from public.post_comments where id = p_id for update;
    if not found then raise exception 'content_not_found' using errcode = 'P0002'; end if;
    st := co.status; aid := co.author_id; cont := co.content;
    if not exists (select 1 from public.profiles where id = aid and role = 'client') then raise exception 'content_not_found' using errcode = 'P0002'; end if;
  end if;
  if p_action = 'remove' then
    if st = 'removed' then raise exception 'invalid_transition:removed' using errcode = 'P0001'; end if;
    if p_type = 'post' then
      update public.posts set status = 'removed', status_before_removal = st, removed_at = now(), removed_by = auth.uid(), removed_by_email = adm, removal_note = n where id = p_id;
    else
      update public.post_comments set status = 'removed', status_before_removal = st, removed_at = now(), removed_by = auth.uid(), removed_by_email = adm, removal_note = n where id = p_id;
    end if;
    update public.reports set status = 'resolved', action_taken = 'remove_content', reviewed_by = auth.uid(), reviewed_by_email = adm, reviewed_at = now(), moderation_note = coalesce(moderation_note, n)
     where target_type = p_type and target_id = p_id::text and status in ('pending','reviewing');
    get diagnostics resolved = row_count;
    perform public._mlog(p_type || '_removed', p_type, p_id, aid, left(cont, 60), cont, null, jsonb_build_object('reports_resolved', resolved), n);
    ns := 'removed';
  else
    if st <> 'removed' then raise exception 'invalid_transition:%', st using errcode = 'P0001'; end if;
    ns := coalesce(case when p_type = 'post' then po.status_before_removal else co.status_before_removal end, 'published');
    if ns not in ('published','flagged') then ns := 'published'; end if;
    if p_type = 'post' then
      update public.posts set status = ns, status_before_removal = null, removed_at = null, removed_by = null, removed_by_email = null, removal_note = null where id = p_id;
    else
      update public.post_comments set status = ns, status_before_removal = null, removed_at = null, removed_by = null, removed_by_email = null, removal_note = null where id = p_id;
    end if;
    perform public._mlog(p_type || '_restored', p_type, p_id, aid, left(cont, 60), cont, null, jsonb_build_object('to', ns), n);
  end if;
  return jsonb_build_object('status', ns, 'reports_resolved', resolved);
end $$;

-- Warn / suspend / block / reactivate a community member (clients only).
create or replace function public.admin_member_action(p_user_id uuid, p_action text, p_note text default null, p_report_id uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c public.profiles; n text; ns text;
begin
  if not public.is_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  if p_user_id = auth.uid() then raise exception 'self_action' using errcode = '42501'; end if;
  if p_action not in ('warn','suspend','block','reactivate') then raise exception 'invalid_action' using errcode = '22023'; end if;
  n := nullif(btrim(coalesce(p_note, '')), '');
  if n is not null and char_length(n) > 1000 then raise exception 'note_too_long' using errcode = '22023'; end if;
  select * into c from public.profiles where id = p_user_id and role = 'client' for update;
  if not found then raise exception 'member_not_found' using errcode = 'P0002'; end if;
  if p_action in ('warn','suspend','block') and n is null then raise exception 'note_required' using errcode = '22023'; end if;
  ns := c.community_status;
  if p_action = 'suspend' then
    if c.community_status <> 'active' then raise exception 'invalid_transition:%', c.community_status using errcode = 'P0001'; end if; ns := 'suspended';
  elsif p_action = 'block' then
    if c.community_status = 'blocked' then raise exception 'invalid_transition:%', c.community_status using errcode = 'P0001'; end if; ns := 'blocked';
  elsif p_action = 'reactivate' then
    if c.community_status = 'active' then raise exception 'invalid_transition:%', c.community_status using errcode = 'P0001'; end if; ns := 'active';
  end if;
  if ns <> c.community_status then update public.profiles set community_status = ns where id = p_user_id; end if;
  perform public._mlog('user_' || case p_action when 'warn' then 'warned' when 'suspend' then 'suspended' when 'block' then 'blocked' else 'reactivated' end,
    'user', p_user_id, p_user_id, coalesce(c.full_name, c.email), null, p_report_id, jsonb_build_object('from', c.community_status, 'to', ns), n);
  return jsonb_build_object('community_status', ns);
end $$;

-- Review / dismiss / take action on a report, with a moderation note.
create or replace function public.admin_resolve_report(p_report_id uuid, p_decision text, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r public.reports; n text; adm text; ns text; cstatus text; uuid_re constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
begin
  if not public.is_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  if p_decision not in ('review','dismiss','remove_content','warn_user','suspend_user','block_user') then raise exception 'invalid_action' using errcode = '22023'; end if;
  n := nullif(btrim(coalesce(p_note, '')), '');
  if n is not null and char_length(n) > 1000 then raise exception 'note_too_long' using errcode = '22023'; end if;
  select * into r from public.reports where id = p_report_id for update;
  if not found then raise exception 'report_not_found' using errcode = 'P0002'; end if;
  if r.status in ('resolved','dismissed') then raise exception 'report_closed' using errcode = 'P0001'; end if;
  if p_decision = 'review' and r.status <> 'pending' then raise exception 'invalid_transition:%', r.status using errcode = 'P0001'; end if;
  if p_decision in ('remove_content','warn_user','suspend_user','block_user') and n is null then raise exception 'note_required' using errcode = '22023'; end if;
  select email into adm from auth.users where id = auth.uid();

  if p_decision = 'remove_content' then
    if r.target_type not in ('post','comment') or r.target_id !~* uuid_re then raise exception 'not_applicable' using errcode = 'P0001'; end if;
    select case r.target_type when 'post' then (select status from public.posts where id = r.target_id::uuid) else (select status from public.post_comments where id = r.target_id::uuid) end into cstatus;
    if cstatus is null then raise exception 'content_not_found' using errcode = 'P0002'; end if;
    if cstatus <> 'removed' then perform public.admin_moderate_content(r.target_type, r.target_id::uuid, 'remove', n); end if;   -- also closes this report
  elsif p_decision in ('warn_user','suspend_user','block_user') then
    if r.target_user_id is null then raise exception 'no_target_user' using errcode = 'P0001'; end if;
    perform public.admin_member_action(r.target_user_id, case p_decision when 'warn_user' then 'warn' when 'suspend_user' then 'suspend' else 'block' end, n, r.id);
  end if;

  ns := case p_decision when 'review' then 'reviewing' when 'dismiss' then 'dismissed' else 'resolved' end;
  update public.reports set status = ns, action_taken = case when p_decision in ('review','dismiss') then action_taken else p_decision end,
         moderation_note = coalesce(n, moderation_note), reviewed_by = auth.uid(), reviewed_by_email = adm, reviewed_at = now() where id = r.id;
  perform public._mlog(case p_decision when 'review' then 'report_reviewing' when 'dismiss' then 'report_dismissed' else 'report_resolved' end, 'report', r.id, r.target_user_id,
    r.target_type || ' report', null, r.id, jsonb_build_object('decision', p_decision, 'target_type', r.target_type, 'target_id', r.target_id, 'reason', r.reason), n);
  return jsonb_build_object('status', ns, 'decision', p_decision);
end $$;

-- Groups
create or replace function public.admin_group_save(p_id uuid, p_name text, p_description text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare nm text; ds text; gid uuid; old public.community_groups;
begin
  if not public.is_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  nm := btrim(coalesce(p_name, '')); ds := nullif(btrim(coalesce(p_description, '')), '');
  if char_length(nm) < 2 or char_length(nm) > 60 then raise exception 'name_invalid' using errcode = '22023'; end if;
  if ds is not null and char_length(ds) > 500 then raise exception 'description_too_long' using errcode = '22023'; end if;
  begin
    if p_id is null then
      insert into public.community_groups (name, description, created_by) values (nm, ds, auth.uid()) returning id into gid;
      perform public._mlog('group_created', 'group', gid, null, nm, null, null, jsonb_build_object('description', ds), null);
    else
      select * into old from public.community_groups where id = p_id for update;
      if not found then raise exception 'group_not_found' using errcode = 'P0002'; end if;
      update public.community_groups set name = nm, description = ds, updated_at = now() where id = p_id; gid := p_id;
      perform public._mlog('group_edited', 'group', gid, null, nm, null, null, jsonb_build_object('old_name', old.name, 'old_description', old.description, 'description', ds), null);
    end if;
  exception when unique_violation then raise exception 'name_taken' using errcode = 'P0001';
  end;
  return jsonb_build_object('id', gid);
end $$;

-- Deleting a group removes the group and its membership list only. Its posts are KEPT (they just stop belonging to a group).
create or replace function public.admin_group_delete(p_id uuid, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare g public.community_groups; n text; mc int; pc int;
begin
  if not public.is_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  n := nullif(btrim(coalesce(p_note, '')), '');
  if n is null then raise exception 'note_required' using errcode = '22023'; end if;
  if char_length(n) > 1000 then raise exception 'note_too_long' using errcode = '22023'; end if;
  select * into g from public.community_groups where id = p_id for update;
  if not found then raise exception 'group_not_found' using errcode = 'P0002'; end if;
  select count(*) into mc from public.group_members where group_id = p_id;
  select count(*) into pc from public.posts where group_id = p_id;
  perform public._mlog('group_deleted', 'group', p_id, null, g.name, null, null, jsonb_build_object('description', g.description, 'members_removed', mc, 'posts_kept', pc), n);
  delete from public.community_groups where id = p_id;
  return jsonb_build_object('deleted', true, 'members_removed', mc, 'posts_kept', pc);
end $$;

create or replace function public.admin_group_member(p_group_id uuid, p_user_id uuid, p_action text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare g public.community_groups; c public.profiles;
begin
  if not public.is_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  if p_action not in ('add','remove') then raise exception 'invalid_action' using errcode = '22023'; end if;
  select * into g from public.community_groups where id = p_group_id;
  if not found then raise exception 'group_not_found' using errcode = 'P0002'; end if;
  select * into c from public.profiles where id = p_user_id and role = 'client';
  if not found then raise exception 'member_not_found' using errcode = 'P0002'; end if;
  if p_action = 'add' then
    if c.account_status <> 'active' or c.community_status <> 'active' then raise exception 'member_not_eligible' using errcode = 'P0001'; end if;
    if exists (select 1 from public.group_members where group_id = p_group_id and user_id = p_user_id) then raise exception 'already_member' using errcode = 'P0001'; end if;
    insert into public.group_members (group_id, user_id, added_by) values (p_group_id, p_user_id, auth.uid());
    perform public._mlog('member_added', 'group', p_group_id, p_user_id, g.name, null, null, jsonb_build_object('member', coalesce(c.full_name, c.email)), null);
  else
    if not exists (select 1 from public.group_members where group_id = p_group_id and user_id = p_user_id) then raise exception 'not_member' using errcode = 'P0001'; end if;
    delete from public.group_members where group_id = p_group_id and user_id = p_user_id;
    perform public._mlog('member_removed', 'group', p_group_id, p_user_id, g.name, null, null, jsonb_build_object('member', coalesce(c.full_name, c.email)), null);
  end if;
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.admin_moderate_content(text, uuid, text, text), public.admin_member_action(uuid, text, text, uuid), public.admin_resolve_report(uuid, text, text),
  public.admin_group_save(uuid, text, text), public.admin_group_delete(uuid, text), public.admin_group_member(uuid, uuid, text) from public, anon;
grant execute on function public.admin_moderate_content(text, uuid, text, text), public.admin_member_action(uuid, text, text, uuid), public.admin_resolve_report(uuid, text, text),
  public.admin_group_save(uuid, text, text), public.admin_group_delete(uuid, text), public.admin_group_member(uuid, uuid, text) to authenticated;

-- ============ 5. Read views for the admin screens (security_invoker + explicit is_admin(): only admins get rows) ============
create or replace view public.admin_post_overview with (security_invoker = true) as
select p.id, p.content, p.status, p.created_at, p.group_id, g.name as group_name,
       p.author_id, a.full_name as author_name, a.email as author_email, a.community_status as author_community_status,
       (select count(*) from public.post_likes l where l.post_id = p.id)::int as like_count,
       (select count(*) from public.post_comments c where c.post_id = p.id and c.status <> 'removed')::int as comment_count,
       (select count(*) from public.post_images i where i.post_id = p.id)::int as image_count,
       (select count(*) from public.reports r where r.target_type = 'post' and r.target_id = p.id::text and r.status in ('pending','reviewing'))::int as open_reports,
       p.removed_at, p.removed_by_email, p.removal_note
from public.posts p join public.profiles a on a.id = p.author_id and a.role = 'client'      -- client-authored only: trainers are not part of the community
left join public.community_groups g on g.id = p.group_id
where public.is_admin();

create or replace view public.admin_comment_overview with (security_invoker = true) as
select c.id, c.post_id, c.content, c.status, c.created_at, c.author_id, a.full_name as author_name, a.email as author_email,
       (select count(*) from public.reports r where r.target_type = 'comment' and r.target_id = c.id::text and r.status in ('pending','reviewing'))::int as open_reports,
       c.removed_at, c.removed_by_email, c.removal_note
from public.post_comments c join public.profiles a on a.id = c.author_id and a.role = 'client'
where public.is_admin();

create or replace view public.admin_member_overview with (security_invoker = true) as
select p.id, p.full_name, p.email, p.created_at, p.account_status, p.community_status,
       (select count(*) from public.posts x where x.author_id = p.id and x.status <> 'removed')::int as post_count,
       (select count(*) from public.post_comments x where x.author_id = p.id and x.status <> 'removed')::int as comment_count,
       (select count(*) from public.reports r where r.target_user_id = p.id)::int as report_count,
       (select count(*) from public.reports r where r.target_user_id = p.id and r.status in ('pending','reviewing'))::int as open_report_count,
       (select count(*) from public.moderation_log m where m.target_user_id = p.id and m.action = 'user_warned')::int as warning_count
from public.profiles p where p.role = 'client' and public.is_admin();

create or replace view public.admin_report_overview with (security_invoker = true) as
select r.id, r.target_type, r.target_id, r.reason, r.details, r.status, r.created_at,
       r.reporter_id, rp.full_name as reporter_name, rp.email as reporter_email,
       r.target_user_id, tu.full_name as target_user_name, tu.email as target_user_email, tu.community_status as target_user_status,
       case r.target_type when 'post' then (select x.content from public.posts x where x.id::text = r.target_id)
                          when 'comment' then (select x.content from public.post_comments x where x.id::text = r.target_id) end as target_content,
       case r.target_type when 'post' then (select x.status from public.posts x where x.id::text = r.target_id)
                          when 'comment' then (select x.status from public.post_comments x where x.id::text = r.target_id) end as target_content_status,
       r.action_taken, r.moderation_note, r.reviewed_by_email, r.reviewed_at
from public.reports r
left join public.profiles rp on rp.id = r.reporter_id
left join public.profiles tu on tu.id = r.target_user_id
where r.target_type in ('post','comment','user') and public.is_admin();

create or replace view public.admin_group_overview with (security_invoker = true) as
select g.id, g.name, g.description, g.created_at, g.updated_at,
       (select count(*) from public.group_members m where m.group_id = g.id)::int as member_count,
       (select count(*) from public.posts x where x.group_id = g.id)::int as post_count
from public.community_groups g where public.is_admin();
revoke all on public.admin_post_overview, public.admin_comment_overview, public.admin_member_overview, public.admin_report_overview, public.admin_group_overview from anon;
grant select on public.admin_post_overview, public.admin_comment_overview, public.admin_member_overview, public.admin_report_overview, public.admin_group_overview to authenticated;

-- ============ 6. RLS: community is CLIENT-ONLY; admins read everything and change things only through the functions above ============
alter table public.posts enable row level security;
alter table public.reports enable row level security;
alter table public.post_comments enable row level security;
alter table public.post_likes enable row level security;
alter table public.post_images enable row level security;
alter table public.community_groups enable row level security;
alter table public.group_members enable row level security;
alter table public.moderation_log enable row level security;

-- Admin read access (policies are OR-ed). posts/reports already have "admins read all" from schema.sql.
do $$ declare t text; begin
  foreach t in array array['post_comments','post_likes','post_images','community_groups','group_members','moderation_log'] loop
    execute format('drop policy if exists "admins read all" on public.%I', t);
    execute format('create policy "admins read all" on public.%I for select to authenticated using (public.is_admin())', t);
  end loop;
end $$;

-- RESTRICTIVE policy: AND-ed with every other policy on the table, including ones your apps already have.
-- Trainers (and suspended/blocked/deactivated clients) get nothing from these tables, whatever other policies say.
do $$ declare t text; begin
  foreach t in array array['posts','post_comments','post_likes','post_images','community_groups','group_members','reports'] loop
    execute format('drop policy if exists "community is client-only" on public.%I', t);
    execute format('create policy "community is client-only" on public.%I as restrictive for all to authenticated using (public.is_admin() or public.is_community_client(auth.uid())) with check (public.is_admin() or public.is_community_client(auth.uid()))', t);
  end loop;
end $$;

-- Also restrictive: whatever other policies exist, clients can only ever write as themselves.
drop policy if exists "write as yourself" on public.posts;
create policy "write as yourself" on public.posts as restrictive for insert to authenticated with check (author_id = auth.uid() or public.is_admin());
drop policy if exists "write as yourself" on public.post_comments;
create policy "write as yourself" on public.post_comments as restrictive for insert to authenticated with check (author_id = auth.uid() or public.is_admin());
drop policy if exists "write as yourself" on public.post_likes;
create policy "write as yourself" on public.post_likes as restrictive for insert to authenticated with check (user_id = auth.uid() or public.is_admin());
drop policy if exists "write as yourself" on public.reports;
create policy "write as yourself" on public.reports as restrictive for insert to authenticated with check (reporter_id = auth.uid() or public.is_admin());

-- Removed content is hidden from everyone except its author and admins, whatever other policies say.
drop policy if exists "hide removed content" on public.posts;
create policy "hide removed content" on public.posts as restrictive for select to authenticated using ((status <> 'removed' or author_id = auth.uid() or public.is_admin()) and (public.is_admin() or public.is_client_user(author_id)));   -- removed content and non-client authors are hidden from clients
drop policy if exists "hide removed content" on public.post_comments;
create policy "hide removed content" on public.post_comments as restrictive for select to authenticated using ((status <> 'removed' or author_id = auth.uid() or public.is_admin()) and (public.is_admin() or public.is_client_user(author_id)));   -- removed content and non-client authors are hidden from clients

-- What an active community client may do (these ARE the Client app's community permissions; adjust to your app if it needs more).
drop policy if exists "clients read posts" on public.posts;
create policy "clients read posts" on public.posts for select to authenticated using (public.is_community_client(auth.uid()) and (status = 'published' or author_id = auth.uid()) and public.is_client_user(author_id));   -- client-authored only
drop policy if exists "clients create posts" on public.posts;
create policy "clients create posts" on public.posts for insert to authenticated with check (author_id = auth.uid() and public.is_community_client(auth.uid()));
drop policy if exists "clients edit own posts" on public.posts;
create policy "clients edit own posts" on public.posts for update to authenticated using (author_id = auth.uid() and status <> 'removed') with check (author_id = auth.uid());
drop policy if exists "clients delete own posts" on public.posts;
create policy "clients delete own posts" on public.posts for delete to authenticated using (author_id = auth.uid());   -- the trigger refuses this for reported/removed posts

drop policy if exists "clients read comments" on public.post_comments;
create policy "clients read comments" on public.post_comments for select to authenticated using (public.is_community_client(auth.uid()) and (status = 'published' or author_id = auth.uid()) and public.is_client_user(author_id));
drop policy if exists "clients create comments" on public.post_comments;
create policy "clients create comments" on public.post_comments for insert to authenticated with check (author_id = auth.uid() and public.is_community_client(auth.uid()));
drop policy if exists "clients edit own comments" on public.post_comments;
create policy "clients edit own comments" on public.post_comments for update to authenticated using (author_id = auth.uid() and status <> 'removed') with check (author_id = auth.uid());
drop policy if exists "clients delete own comments" on public.post_comments;
create policy "clients delete own comments" on public.post_comments for delete to authenticated using (author_id = auth.uid());

drop policy if exists "clients read likes" on public.post_likes;
create policy "clients read likes" on public.post_likes for select to authenticated using (public.is_community_client(auth.uid()));
drop policy if exists "clients like" on public.post_likes;
create policy "clients like" on public.post_likes for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "clients unlike" on public.post_likes;
create policy "clients unlike" on public.post_likes for delete to authenticated using (user_id = auth.uid());

drop policy if exists "clients read post images" on public.post_images;
create policy "clients read post images" on public.post_images for select to authenticated using (public.is_community_client(auth.uid()) and exists (select 1 from public.posts p where p.id = post_id));
drop policy if exists "clients add images to own posts" on public.post_images;
create policy "clients add images to own posts" on public.post_images for insert to authenticated with check (exists (select 1 from public.posts p where p.id = post_id and p.author_id = auth.uid()));

drop policy if exists "clients read groups" on public.community_groups;
create policy "clients read groups" on public.community_groups for select to authenticated using (public.is_community_client(auth.uid()));
drop policy if exists "clients read own memberships" on public.group_members;
create policy "clients read own memberships" on public.group_members for select to authenticated using (user_id = auth.uid());
-- Groups and memberships are managed by admins only (no client write policy).

drop policy if exists "clients file reports" on public.reports;
create policy "clients file reports" on public.reports for insert to authenticated with check (reporter_id = auth.uid() and public.is_community_client(auth.uid()));
drop policy if exists "clients read own reports" on public.reports;
create policy "clients read own reports" on public.reports for select to authenticated using (reporter_id = auth.uid());
-- moderation_log: admins read only. Nobody has insert/update/delete policies.

-- Community images: private bucket; admins may read every object. Client upload/read policies belong to your Client app.
insert into storage.buckets (id, name, public) values ('community-media', 'community-media', false) on conflict (id) do nothing;
drop policy if exists "admins read community media" on storage.objects;
create policy "admins read community media" on storage.objects for select to authenticated using (bucket_id = 'community-media' and public.is_admin());
