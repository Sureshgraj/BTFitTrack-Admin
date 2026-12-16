-- FitTrack Phase 8: small additive hardening. Safe to re-run. Run AFTER phase4_clients.sql.
-- The two overview views already run with the caller's rights (security_invoker), so RLS limited what a non-admin could see.
-- This adds an explicit is_admin() gate as a second lock, matching every other admin_* view. Columns are unchanged.
create or replace view public.admin_client_overview with (security_invoker = true) as
select p.id, p.full_name, p.email, p.created_at, p.account_status,
       l.trainer_id, tp.full_name as trainer_name, tp.email as trainer_email, l.started_at as linked_since
from public.profiles p
left join public.client_trainer_links l on l.client_id = p.id and l.ended_at is null
left join public.profiles tp on tp.id = l.trainer_id
where p.role = 'client' and public.is_admin();

create or replace view public.admin_trainer_overview with (security_invoker = true) as
select t.user_id, p.full_name, p.email, t.speciality, t.city, t.status, t.is_active, t.created_at,
       (select count(*) from public.client_trainer_links l where l.trainer_id = t.user_id and l.ended_at is null)::int as client_count
from public.trainer_profiles t left join public.profiles p on p.id = t.user_id
where public.is_admin();
revoke all on public.admin_client_overview, public.admin_trainer_overview from anon;
grant select on public.admin_client_overview, public.admin_trainer_overview to authenticated;

-- admin_users: nobody can write or read it through the API except a user seeing their own row (the select policy in schema.sql).
-- Making someone an admin is done by the project owner in the SQL editor only. (Supabase grants new tables to API roles by default; RLS already
-- blocked these, this removes the privileges as well so there are two locks.)
revoke all on public.admin_users from anon;
revoke insert, update, delete, truncate on public.admin_users from authenticated;
