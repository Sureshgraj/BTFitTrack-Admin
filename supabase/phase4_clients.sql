-- FitTrack Admin, PHASE 4: Client management + trainer-client linking.
-- Run AFTER schema.sql and phase3_trainers.sql. Safe to re-run. Drops no data.

-- ============ 1. Client account status ============
alter table public.profiles add column if not exists account_status text not null default 'active';
alter table public.profiles drop constraint if exists profiles_account_status_chk;
alter table public.profiles add constraint profiles_account_status_chk check (account_status in ('active','suspended','deactivated'));

-- Users can never change their own account status (suspended people can't un-suspend themselves).
create or replace function public.protect_profile_account_status() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.role() in ('anon','authenticated') and not public.is_admin() then
    if tg_op = 'INSERT' then new.account_status := 'active';
    elsif new.account_status is distinct from old.account_status then raise exception 'Only admins can change account status' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_protect_profile_account_status on public.profiles;
create trigger trg_protect_profile_account_status before insert or update on public.profiles for each row execute function public.protect_profile_account_status();

-- Helper for RLS policies in the Trainer/Client apps.
create or replace function public.is_account_active(uid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = uid and account_status = 'active');
$$;
grant execute on function public.is_account_active(uuid) to authenticated;

-- ============ 2. Trainer-client links (current assignment + full history) ============
create table if not exists public.client_trainer_links (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.profiles(id) on delete cascade,
  trainer_id uuid not null references public.trainer_profiles(user_id) on delete cascade,
  started_at timestamptz not null default now(),
  assigned_by uuid references auth.users(id) on delete set null,
  assigned_by_email text,
  note text,
  ended_at timestamptz,
  ended_by uuid references auth.users(id) on delete set null,
  ended_by_email text,
  ended_reason text check (ended_reason in ('reassigned','unlinked','client_deactivated'))
);
create unique index if not exists one_active_trainer_per_client on public.client_trainer_links (client_id) where ended_at is null;
create index if not exists links_trainer_idx on public.client_trainer_links (trainer_id, started_at desc);
create index if not exists links_client_idx on public.client_trainer_links (client_id, started_at desc);
alter table public.client_trainer_links enable row level security;
drop policy if exists "admins read links" on public.client_trainer_links;
create policy "admins read links" on public.client_trainer_links for select to authenticated using (public.is_admin());
drop policy if exists "trainers read own active links" on public.client_trainer_links;
create policy "trainers read own active links" on public.client_trainer_links for select to authenticated using (trainer_id = auth.uid() and ended_at is null);
drop policy if exists "clients read own links" on public.client_trainer_links;
create policy "clients read own links" on public.client_trainer_links for select to authenticated using (client_id = auth.uid());
-- No insert/update/delete policy for anyone: links change only through the admin functions below.

-- True when the caller is a verified+active trainer currently assigned to this client (and the client is active).
create or replace function public.is_assigned_trainer(p_client uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.client_trainer_links l
    join public.trainer_profiles t on t.user_id = l.trainer_id
    join public.profiles c on c.id = l.client_id
    where l.client_id = p_client and l.trainer_id = auth.uid() and l.ended_at is null
      and t.status = 'verified' and t.is_active and c.account_status = 'active');
$$;
grant execute on function public.is_assigned_trainer(uuid) to authenticated;

-- Additive read access to the basic profile (name/email). Fitness data is NOT in profiles.
drop policy if exists "clients read own profile" on public.profiles;
create policy "clients read own profile" on public.profiles for select to authenticated using (id = auth.uid());
drop policy if exists "trainers read assigned clients" on public.profiles;
create policy "trainers read assigned clients" on public.profiles for select to authenticated using (public.is_assigned_trainer(id));

-- ============ 3. Audit log of every admin account / assignment action ============
create table if not exists public.admin_audit_log (
  id uuid primary key default gen_random_uuid(),
  admin_id uuid references auth.users(id) on delete set null,
  admin_email text,
  action text not null,
  target_type text not null check (target_type in ('client','trainer','link')),
  target_id uuid,
  target_label text,
  details jsonb,
  note text,
  created_at timestamptz not null default now()
);
create index if not exists audit_created_idx on public.admin_audit_log (created_at desc);
create index if not exists audit_target_idx on public.admin_audit_log (target_id, created_at desc);
alter table public.admin_audit_log enable row level security;
drop policy if exists "admins read audit" on public.admin_audit_log;
create policy "admins read audit" on public.admin_audit_log for select to authenticated using (public.is_admin());
-- No write policies: rows are written only by the functions/triggers in this file.

-- Phase 3 trainer decisions also land in the same log.
create or replace function public.audit_trainer_event() returns trigger
language plpgsql security definer set search_path = public as $$
declare lbl text;
begin
  select coalesce(full_name, email) into lbl from public.profiles where id = new.trainer_id;
  insert into public.admin_audit_log (admin_id, admin_email, action, target_type, target_id, target_label, details, note, created_at)
  values (new.admin_id, new.admin_email, 'trainer_' || new.action, 'trainer', new.trainer_id, lbl, jsonb_build_object('from', new.from_status, 'to', new.to_status), new.note, new.created_at);
  return new;
end $$;
drop trigger if exists trg_audit_trainer_event on public.trainer_verification_events;
create trigger trg_audit_trainer_event after insert on public.trainer_verification_events for each row execute function public.audit_trainer_event();

-- ============ 4. Admin functions (the ONLY way to change status / links) ============
create or replace function public.admin_client_action(p_client_id uuid, p_action text, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c public.profiles; n text; ns text; adm text; ended int := 0;
begin
  if not public.is_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  if p_client_id = auth.uid() then raise exception 'self_action' using errcode = '42501'; end if;
  n := nullif(btrim(coalesce(p_note, '')), '');
  if n is not null and char_length(n) > 1000 then raise exception 'note_too_long' using errcode = '22023'; end if;
  select * into c from public.profiles where id = p_client_id and role = 'client' for update;
  if not found then raise exception 'client_not_found' using errcode = 'P0002'; end if;
  if p_action = 'activate' then
    if c.account_status = 'active' then raise exception 'invalid_transition:%', c.account_status using errcode = 'P0001'; end if; ns := 'active';
  elsif p_action = 'suspend' then
    if c.account_status <> 'active' then raise exception 'invalid_transition:%', c.account_status using errcode = 'P0001'; end if;
    if n is null then raise exception 'note_required' using errcode = '22023'; end if; ns := 'suspended';
  elsif p_action = 'deactivate' then
    if c.account_status = 'deactivated' then raise exception 'invalid_transition:%', c.account_status using errcode = 'P0001'; end if;
    if n is null then raise exception 'note_required' using errcode = '22023'; end if; ns := 'deactivated';
  else raise exception 'invalid_action' using errcode = '22023'; end if;
  select email into adm from auth.users where id = auth.uid();
  update public.profiles set account_status = ns where id = p_client_id;
  insert into public.admin_audit_log (admin_id, admin_email, action, target_type, target_id, target_label, details, note)
  values (auth.uid(), adm, 'client_' || p_action, 'client', p_client_id, coalesce(c.full_name, c.email), jsonb_build_object('from', c.account_status, 'to', ns), n);
  if ns = 'deactivated' then   -- a closed account does not keep a trainer
    update public.client_trainer_links set ended_at = now(), ended_by = auth.uid(), ended_by_email = adm, ended_reason = 'client_deactivated'
     where client_id = p_client_id and ended_at is null;
    get diagnostics ended = row_count;
    if ended > 0 then
      insert into public.admin_audit_log (admin_id, admin_email, action, target_type, target_id, target_label, details, note)
      values (auth.uid(), adm, 'link_end_on_deactivate', 'link', p_client_id, coalesce(c.full_name, c.email), jsonb_build_object('links_ended', ended), n);
    end if;
  end if;
  return jsonb_build_object('account_status', ns, 'links_ended', ended);
end $$;

create or replace function public.admin_link_client(p_client_id uuid, p_trainer_id uuid, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c public.profiles; t public.trainer_profiles; cur public.client_trainer_links; n text; adm text; tlabel text; act text; had boolean;
begin
  if not public.is_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  n := nullif(btrim(coalesce(p_note, '')), '');
  if n is not null and char_length(n) > 1000 then raise exception 'note_too_long' using errcode = '22023'; end if;
  select * into c from public.profiles where id = p_client_id and role = 'client' for update;
  if not found then raise exception 'client_not_found' using errcode = 'P0002'; end if;
  if c.account_status <> 'active' then raise exception 'client_not_active' using errcode = 'P0001'; end if;
  select * into t from public.trainer_profiles where user_id = p_trainer_id for share;
  if not found then raise exception 'trainer_not_found' using errcode = 'P0002'; end if;
  if t.status <> 'verified' then raise exception 'trainer_not_verified' using errcode = 'P0001'; end if;   -- pending, rejected, resubmission, SUSPENDED
  if not t.is_active then raise exception 'trainer_not_active' using errcode = 'P0001'; end if;
  select * into cur from public.client_trainer_links where client_id = p_client_id and ended_at is null for update;
  had := found;
  if had and cur.trainer_id = p_trainer_id then raise exception 'already_linked' using errcode = 'P0001'; end if;
  select email into adm from auth.users where id = auth.uid();
  select coalesce(full_name, email) into tlabel from public.profiles where id = p_trainer_id;
  if had then
    update public.client_trainer_links set ended_at = now(), ended_by = auth.uid(), ended_by_email = adm, ended_reason = 'reassigned' where id = cur.id;
    act := 'link_reassign';
  else act := 'link_assign'; end if;
  insert into public.client_trainer_links (client_id, trainer_id, assigned_by, assigned_by_email, note) values (p_client_id, p_trainer_id, auth.uid(), adm, n);
  insert into public.admin_audit_log (admin_id, admin_email, action, target_type, target_id, target_label, details, note)
  values (auth.uid(), adm, act, 'link', p_client_id, coalesce(c.full_name, c.email),
          jsonb_build_object('from_trainer', cur.trainer_id, 'to_trainer', p_trainer_id, 'to_trainer_name', tlabel), n);
  return jsonb_build_object('action', act, 'trainer_id', p_trainer_id);
end $$;

create or replace function public.admin_unlink_client(p_client_id uuid, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c public.profiles; cur public.client_trainer_links; n text; adm text;
begin
  if not public.is_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  n := nullif(btrim(coalesce(p_note, '')), '');
  if n is not null and char_length(n) > 1000 then raise exception 'note_too_long' using errcode = '22023'; end if;
  select * into c from public.profiles where id = p_client_id and role = 'client' for update;
  if not found then raise exception 'client_not_found' using errcode = 'P0002'; end if;
  select * into cur from public.client_trainer_links where client_id = p_client_id and ended_at is null for update;
  if not found then raise exception 'not_linked' using errcode = 'P0001'; end if;
  select email into adm from auth.users where id = auth.uid();
  update public.client_trainer_links set ended_at = now(), ended_by = auth.uid(), ended_by_email = adm, ended_reason = 'unlinked', note = coalesce(n, note) where id = cur.id;
  insert into public.admin_audit_log (admin_id, admin_email, action, target_type, target_id, target_label, details, note)
  values (auth.uid(), adm, 'link_unlink', 'link', p_client_id, coalesce(c.full_name, c.email), jsonb_build_object('from_trainer', cur.trainer_id), n);
  return jsonb_build_object('unlinked', true);
end $$;

revoke all on function public.admin_client_action(uuid, text, text), public.admin_link_client(uuid, uuid, text), public.admin_unlink_client(uuid, text) from public, anon;
grant execute on function public.admin_client_action(uuid, text, text), public.admin_link_client(uuid, uuid, text), public.admin_unlink_client(uuid, text) to authenticated;

-- ============ 5. Read views for the admin screens (security_invoker: RLS still applies to the caller) ============
create or replace view public.admin_client_overview with (security_invoker = true) as
select p.id, p.full_name, p.email, p.created_at, p.account_status,
       l.trainer_id, tp.full_name as trainer_name, tp.email as trainer_email, l.started_at as linked_since
from public.profiles p
left join public.client_trainer_links l on l.client_id = p.id and l.ended_at is null
left join public.profiles tp on tp.id = l.trainer_id
where p.role = 'client';

create or replace view public.admin_trainer_overview with (security_invoker = true) as
select t.user_id, p.full_name, p.email, t.speciality, t.city, t.status, t.is_active, t.created_at,
       (select count(*) from public.client_trainer_links l where l.trainer_id = t.user_id and l.ended_at is null)::int as client_count
from public.trainer_profiles t left join public.profiles p on p.id = t.user_id;
revoke all on public.admin_client_overview, public.admin_trainer_overview from anon;
grant select on public.admin_client_overview, public.admin_trainer_overview to authenticated;

-- ============ 6. TEMPLATE for the Trainer/Client apps' private fitness tables (not applied) ============
-- Admins are intentionally NOT included: workouts, measurements, photos etc. are private to the client and their assigned trainer.
-- For each such table (replace client_fitness_records / client_id with yours):
--   alter table public.client_fitness_records enable row level security;
--   create policy "client owns" on public.client_fitness_records for all to authenticated
--     using (client_id = auth.uid() and public.is_account_active(auth.uid())) with check (client_id = auth.uid() and public.is_account_active(auth.uid()));
--   create policy "assigned trainer reads" on public.client_fitness_records for select to authenticated
--     using (public.is_assigned_trainer(client_id));
