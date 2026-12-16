-- FitTrack Admin: Supabase setup. Run in the Supabase SQL editor (Dashboard > SQL Editor).
-- Safe to re-run. It never drops data and never changes RLS on tables the Trainer/Client apps already use.

-- ============ A. Admin role (always run) ============
create table if not exists public.admin_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.admin_users enable row level security;

-- Role check used by RLS and by the admin server. SECURITY DEFINER so it can read admin_users.
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admin_users where user_id = auth.uid());
$$;
revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to authenticated;

drop policy if exists "admin can read own admin row" on public.admin_users;
create policy "admin can read own admin row" on public.admin_users for select to authenticated using (user_id = auth.uid());
-- No insert/update/delete policies: admins can only be added from the SQL editor / service role.

create table if not exists public.admin_notifications (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  body text,
  read boolean not null default false,
  created_at timestamptz not null default now()
);
alter table public.admin_notifications enable row level security;
drop policy if exists "admins read notifications" on public.admin_notifications;
create policy "admins read notifications" on public.admin_notifications for select to authenticated using (public.is_admin());

-- ============ B. Tables the dashboard reads ============
-- If your Trainer/Client apps already have these tables, "if not exists" leaves them alone.
-- The dashboard expects these columns; rename in server.mjs (LISTS / overview) if yours differ.
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text, email text,
  role text not null default 'client' check (role in ('client','trainer')),
  created_at timestamptz not null default now()
);
create table if not exists public.trainer_profiles (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  speciality text, city text, certification text,
  status text not null default 'pending' check (status in ('pending','verified','rejected','suspended')),
  created_at timestamptz not null default now()
);
create table if not exists public.posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid references public.profiles(id) on delete set null,
  content text not null,
  status text not null default 'published',
  created_at timestamptz not null default now()
);
create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid references public.profiles(id) on delete set null,
  target_type text, target_id text, reason text,
  status text not null default 'pending' check (status in ('pending','reviewing','resolved','dismissed')),
  created_at timestamptz not null default now()
);

-- Additive read access for admins (policies are OR-ed with whatever your apps already have).
do $$ declare t text; begin
  foreach t in array array['profiles','trainer_profiles','posts','reports'] loop
    execute format('drop policy if exists "admins read all" on public.%I', t);
    execute format('create policy "admins read all" on public.%I for select to authenticated using (public.is_admin())', t);
  end loop;
end $$;

-- ============ C. FRESH PROJECT ONLY (uncomment) ============
-- If these tables did not exist before today, nothing protects them until RLS is on.
-- Do NOT run this on tables your live apps use unless they already have their own policies.
-- alter table public.profiles enable row level security;
-- alter table public.trainer_profiles enable row level security;
-- alter table public.posts enable row level security;
-- alter table public.reports enable row level security;

-- ============ D. Make yourself an admin ============
-- 1) Create the user in Dashboard > Authentication > Users (email + password).
-- 2) Then run, with your email:
-- insert into public.admin_users (user_id) select id from auth.users where email = 'you@example.com' on conflict do nothing;
