-- FitTrack: READ-ONLY security audit of your Supabase project. Run in the Supabase SQL editor (as the owner). It changes nothing.
-- It returns one table: check | status | detail.   FAIL = fix before going live.  REVIEW = look at it and decide.  PASS / INFO = fine.
-- It covers EVERY table in the public schema, including the tables your Trainer and Client apps own.
with
tabs as (select c.oid, c.relname, c.relrowsecurity as rls, c.relkind from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind in ('r','p')),
pol as (select p.* from pg_policies p where p.schemaname = 'public'),
fn as (select p.oid, p.proname, p.prosecdef, p.proconfig, p.prosrc from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.prokind = 'f')
-- 1. RLS must be ON for every table (the anon/authenticated keys can reach every public table through the API)
select '1. row level security on every table'::text as "check",
       case when count(*) filter (where not rls) = 0 then 'PASS' else 'FAIL' end as status,
       case when count(*) filter (where not rls) = 0 then count(*) || ' tables, all protected' else 'RLS is OFF on: ' || string_agg(relname, ', ' order by relname) filter (where not rls) end as detail from tabs
union all
-- 2. policies that let anyone (including signed-out visitors) read everything
select '2. no policy open to everyone', case when count(*) = 0 then 'PASS' else 'FAIL' end,
       case when count(*) = 0 then 'no policy is "using (true)" for signed-out or all roles' else string_agg(tablename || '.' || policyname, ', ') end
from pol where (roles && array['public','anon']::name[]) and cmd in ('SELECT','ALL','UPDATE','DELETE') and coalesce(qual, 'true') in ('true', '(true)')
union all
select '3. policies that apply to signed-out visitors', case when count(*) = 0 then 'PASS' else 'REVIEW' end,
       case when count(*) = 0 then 'none' else 'check these use auth.uid() or is_admin(): ' || string_agg(tablename || '.' || policyname, ', ') end
from pol where (roles && array['public','anon']::name[]) and coalesce(qual, with_check, '') !~ 'auth\.uid|is_admin|is_assigned|is_community|is_client_user'
union all
-- 4. the admin log tables must be append-only for API users
select '4. activity logs cannot be edited by API users', case when bool_and(not (has_table_privilege('authenticated', 'public.' || t, 'UPDATE') or has_table_privilege('authenticated', 'public.' || t, 'DELETE') or has_table_privilege('authenticated', 'public.' || t, 'INSERT')
       or has_table_privilege('anon', 'public.' || t, 'UPDATE') or has_table_privilege('anon', 'public.' || t, 'DELETE') or has_table_privilege('anon', 'public.' || t, 'INSERT'))) then 'PASS' else 'FAIL' end,
       'admin_audit_log, moderation_log: ' || case when bool_and(not has_table_privilege('authenticated', 'public.' || t, 'UPDATE')) then 'no write privileges for API roles' else 'API roles still hold write privileges. Run phase7_analytics.sql' end
from unnest(array['admin_audit_log','moderation_log']) t where to_regclass('public.' || t) is not null
union all
select '5. log tables have tamper triggers', case when (select count(*) from pg_trigger tg where not tg.tgisinternal and tg.tgrelid in ('public.admin_audit_log'::regclass, 'public.moderation_log'::regclass) and tg.tgname like 'trg_protect%') >= 4 then 'PASS' else 'FAIL' end,
       (select count(*) from pg_trigger tg where not tg.tgisinternal and tg.tgrelid in ('public.admin_audit_log'::regclass, 'public.moderation_log'::regclass) and tg.tgname like 'trg_protect%') || ' protection triggers found (expect 4)'
where to_regclass('public.admin_audit_log') is not null and to_regclass('public.moderation_log') is not null
union all
-- 6. SECURITY DEFINER functions must pin search_path (otherwise they can be hijacked)
select '6. SECURITY DEFINER functions pin search_path', case when count(*) = 0 then 'PASS' else 'FAIL' end,
       case when count(*) = 0 then (select count(*) from fn where prosecdef) || ' functions checked' else string_agg(proname, ', ') end
from fn where prosecdef and not coalesce(proconfig::text, '') like '%search_path%'
union all
-- 7. internal helpers and admin functions must not be callable by signed-out visitors
select '7. admin functions closed to signed-out visitors', case when count(*) = 0 then 'PASS' else 'FAIL' end,
       case when count(*) = 0 then (select count(*) from fn where proname like 'admin\_%' or proname like '\_%') || ' admin / internal functions checked' else 'callable by anon: ' || string_agg(proname, ', ') end
from fn where (proname like 'admin\_%' or proname like '\_%') and has_function_privilege('anon', oid, 'execute')
union all
select '8. internal helpers closed to every API user', case when count(*) = 0 then 'PASS' else 'FAIL' end,
       case when count(*) = 0 then 'helpers starting with _ are not executable by authenticated users' else string_agg(proname, ', ') end
from fn where proname like '\_%' and has_function_privilege('authenticated', oid, 'execute')
union all
-- 9. every admin_* function must check is_admin() itself (they are SECURITY DEFINER, so this is the only gate)
select '9. every admin_ function checks is_admin()', case when count(*) = 0 then 'PASS' else 'FAIL' end,
       case when count(*) = 0 then (select count(*) from fn where proname like 'admin\_%' and prosecdef) || ' functions checked' else 'missing is_admin(): ' || string_agg(proname, ', ') end
from fn where proname like 'admin\_%' and prosecdef and prosrc !~* 'is_admin\(\)'
union all
-- 10. admin views must run with the caller's rights and filter on is_admin()
select '10. admin views are admin-only', case when count(*) = 0 then 'PASS' else 'FAIL' end,
       case when count(*) = 0 then (select count(*) from pg_views where schemaname = 'public' and viewname like 'admin\_%') || ' views checked' else 'not safe: ' || string_agg(v.viewname, ', ') end
from pg_views v join pg_class c on c.relname = v.viewname and c.relnamespace = 'public'::regnamespace
where v.schemaname = 'public' and v.viewname like 'admin\_%' and (not coalesce(c.reloptions::text, '') like '%security_invoker=true%' or v.definition !~* 'is_admin\(\)')
union all
-- 11. private files
select '11. private storage buckets', case when count(*) filter (where public) = 0 then 'PASS' else 'FAIL' end,
       coalesce(string_agg(id || case when public then ' (PUBLIC!)' else ' (private)' end, ', ' order by id), 'no buckets')
from storage.buckets where id in ('trainer-certificates', 'community-media')
union all
select '12. certificate files are not readable by other trainers', case when exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'trainers read own certificate files' and qual ~ 'foldername') then 'PASS' else 'FAIL' end,
       'storage policy restricts trainers to their own folder'
union all
-- 13. who is an admin
select '13. admin accounts', case when n between 1 and 5 then 'INFO' else 'REVIEW' end, n || ' admin account(s) in admin_users. Remove anyone who should not have access: delete from admin_users where user_id = ...'
from (select count(*) n from public.admin_users) a
union all
select '14. admin_users is not readable through the API', case when exists (select 1 from tabs where relname = 'admin_users' and rls) and not exists (select 1 from pol where tablename = 'admin_users' and not (cmd = 'SELECT' and qual ~ 'user_id\s*=\s*\(?\s*select auth\.uid|user_id\s*=\s*auth\.uid')) and not has_table_privilege('authenticated', 'public.admin_users', 'INSERT') and not has_table_privilege('authenticated', 'public.admin_users', 'UPDATE') and not has_table_privilege('authenticated', 'public.admin_users', 'DELETE') then 'PASS' else 'FAIL' end, 'RLS on; the only policy lets a user see their OWN admin row; nobody can write through the API'
order by 1;
