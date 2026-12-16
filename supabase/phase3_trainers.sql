-- FitTrack Admin, PHASE 3: Trainer management.
-- Run AFTER supabase/schema.sql. Safe to re-run. Does not drop any data.
-- Summary of what this does is in README.md ("Phase 3 database changes").

-- ============ 1. Columns on trainer_profiles ============
alter table public.trainer_profiles
  add column if not exists is_active boolean not null default false,
  add column if not exists verified_at timestamptz,
  add column if not exists reviewed_by uuid references auth.users(id) on delete set null,
  add column if not exists reviewed_at timestamptz,
  add column if not exists review_note text,
  add column if not exists phone text,
  add column if not exists experience_years int,
  add column if not exists bio text;

-- Verification statuses: pending -> verified | rejected | resubmission_requested ; verified <-> suspended
alter table public.trainer_profiles drop constraint if exists trainer_profiles_status_check;
alter table public.trainer_profiles drop constraint if exists trainer_profiles_status_chk;
alter table public.trainer_profiles add constraint trainer_profiles_status_chk
  check (status in ('pending','verified','rejected','suspended','resubmission_requested'));

-- ============ 2. Certificates (metadata; files live in the private bucket) ============
create table if not exists public.trainer_certificates (
  id uuid primary key default gen_random_uuid(),
  trainer_id uuid not null references public.trainer_profiles(user_id) on delete cascade,
  title text,
  issuer text,
  storage_path text not null,                -- '<trainer uuid>/<file>' inside bucket trainer-certificates
  file_name text,
  mime_type text,
  size_bytes bigint,
  uploaded_at timestamptz not null default now()
);
create index if not exists trainer_certificates_trainer_idx on public.trainer_certificates (trainer_id, uploaded_at desc);
alter table public.trainer_certificates enable row level security;
drop policy if exists "admins read certificates" on public.trainer_certificates;
create policy "admins read certificates" on public.trainer_certificates for select to authenticated using (public.is_admin());
drop policy if exists "trainers read own certificates" on public.trainer_certificates;
create policy "trainers read own certificates" on public.trainer_certificates for select to authenticated using (trainer_id = auth.uid());
drop policy if exists "trainers add own certificates" on public.trainer_certificates;
create policy "trainers add own certificates" on public.trainer_certificates for insert to authenticated
  with check (trainer_id = auth.uid() and storage_path like auth.uid()::text || '/%');
-- No update/delete policies: certificate history is append-only.

-- ============ 3. Audit trail of every admin decision ============
create table if not exists public.trainer_verification_events (
  id uuid primary key default gen_random_uuid(),
  trainer_id uuid not null references public.trainer_profiles(user_id) on delete cascade,
  admin_id uuid references auth.users(id) on delete set null,
  admin_email text,
  action text not null,
  from_status text,
  to_status text,
  note text,
  created_at timestamptz not null default now()
);
create index if not exists trainer_events_trainer_idx on public.trainer_verification_events (trainer_id, created_at desc);
alter table public.trainer_verification_events enable row level security;
drop policy if exists "admins read events" on public.trainer_verification_events;
create policy "admins read events" on public.trainer_verification_events for select to authenticated using (public.is_admin());
-- No insert/update/delete policy for anyone: rows are written only by admin_trainer_action() below.

-- ============ 4. The ONLY way to change a trainer's verification state ============
create or replace function public.admin_trainer_action(p_trainer_id uuid, p_action text, p_note text default null, p_activate boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare t public.trainer_profiles; n text; new_status text; new_active boolean; adm text;
begin
  if not public.is_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  if p_trainer_id = auth.uid() then raise exception 'self_review' using errcode = '42501'; end if;
  n := nullif(btrim(coalesce(p_note, '')), '');
  if n is not null and char_length(n) > 1000 then raise exception 'note_too_long' using errcode = '22023'; end if;
  select * into t from public.trainer_profiles where user_id = p_trainer_id for update;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  new_status := t.status; new_active := t.is_active;

  if p_action = 'approve' then
    if t.status not in ('pending','resubmission_requested','rejected') then raise exception 'invalid_transition:%', t.status using errcode = 'P0001'; end if;
    new_status := 'verified'; new_active := coalesce(p_activate, false);
  elsif p_action = 'reject' then
    if t.status not in ('pending','resubmission_requested') then raise exception 'invalid_transition:%', t.status using errcode = 'P0001'; end if;
    if n is null then raise exception 'note_required' using errcode = '22023'; end if;
    new_status := 'rejected'; new_active := false;
  elsif p_action = 'request_resubmission' then
    if t.status <> 'pending' then raise exception 'invalid_transition:%', t.status using errcode = 'P0001'; end if;
    if n is null then raise exception 'note_required' using errcode = '22023'; end if;
    new_status := 'resubmission_requested'; new_active := false;
  elsif p_action = 'suspend' then
    if t.status <> 'verified' then raise exception 'invalid_transition:%', t.status using errcode = 'P0001'; end if;
    if n is null then raise exception 'note_required' using errcode = '22023'; end if;
    new_status := 'suspended'; new_active := false;
  elsif p_action = 'reactivate' then
    if t.status <> 'suspended' then raise exception 'invalid_transition:%', t.status using errcode = 'P0001'; end if;
    new_status := 'verified'; new_active := true;
  elsif p_action = 'activate' then
    if t.status <> 'verified' or t.is_active then raise exception 'invalid_transition:%', t.status using errcode = 'P0001'; end if;
    new_active := true;
  else
    raise exception 'invalid_action' using errcode = '22023';
  end if;

  select email into adm from auth.users where id = auth.uid();
  update public.trainer_profiles set status = new_status, is_active = new_active, reviewed_by = auth.uid(), reviewed_at = now(), review_note = coalesce(n, review_note),
         verified_at = case when p_action = 'approve' then now() else verified_at end
   where user_id = p_trainer_id;
  insert into public.trainer_verification_events (trainer_id, admin_id, admin_email, action, from_status, to_status, note)
  values (p_trainer_id, auth.uid(), adm, p_action, t.status, new_status, n);
  return jsonb_build_object('status', new_status, 'is_active', new_active);
end $$;
revoke all on function public.admin_trainer_action(uuid, text, text, boolean) from public, anon;
grant execute on function public.admin_trainer_action(uuid, text, text, boolean) to authenticated;

-- ============ 5. Trainers can never approve themselves (works even if their app has weak RLS) ============
create or replace function public.protect_trainer_review_fields() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.role() in ('anon','authenticated') and not public.is_admin() then
    if tg_op = 'INSERT' then
      new.status := 'pending'; new.is_active := false; new.verified_at := null;
      new.reviewed_by := null; new.reviewed_at := null; new.review_note := null;
    else
      if new.is_active is distinct from old.is_active or new.verified_at is distinct from old.verified_at
         or new.reviewed_by is distinct from old.reviewed_by or new.reviewed_at is distinct from old.reviewed_at
         or new.review_note is distinct from old.review_note then
        raise exception 'Only admins can change verification fields' using errcode = '42501';
      end if;
      -- the one status change a trainer may make: answer a resubmission request
      if new.status is distinct from old.status and not (old.status = 'resubmission_requested' and new.status = 'pending') then
        raise exception 'Only admins can change verification status' using errcode = '42501';
      end if;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_protect_trainer_review_fields on public.trainer_profiles;
create trigger trg_protect_trainer_review_fields before insert or update on public.trainer_profiles
  for each row execute function public.protect_trainer_review_fields();

-- ============ 6. Private certificate storage ============
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('trainer-certificates', 'trainer-certificates', false, 10485760, array['image/jpeg','image/png','image/webp','application/pdf'])
on conflict (id) do update set public = false, file_size_limit = 10485760, allowed_mime_types = array['image/jpeg','image/png','image/webp','application/pdf'];

drop policy if exists "admins read certificate files" on storage.objects;
create policy "admins read certificate files" on storage.objects for select to authenticated
  using (bucket_id = 'trainer-certificates' and public.is_admin());
drop policy if exists "trainers read own certificate files" on storage.objects;
create policy "trainers read own certificate files" on storage.objects for select to authenticated
  using (bucket_id = 'trainer-certificates' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "trainers upload own certificate files" on storage.objects;
create policy "trainers upload own certificate files" on storage.objects for insert to authenticated
  with check (bucket_id = 'trainer-certificates' and (storage.foldername(name))[1] = auth.uid()::text);
-- No update/delete policies: a trainer cannot overwrite or remove a certificate that was already submitted.
