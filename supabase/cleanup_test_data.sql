-- FitTrack: REMOVE TEST ACCOUNTS before going live. Nothing is deleted until you do step 3 yourself.
-- Step 1: run the list below. Step 2: read it. Step 3: put the real ids/emails of the TEST accounts in the `doomed` list and un-comment the delete block.
-- Never delete your own admin account. The audit/moderation logs are append-only on purpose and are NOT cleaned (they keep the admin's email text).
select u.id, u.email, p.role, p.full_name, u.created_at,
       exists (select 1 from public.admin_users a where a.user_id = u.id) as is_admin
from auth.users u left join public.profiles p on p.id = u.id
where u.email ~* '(test|demo|example|dummy|sample|fake)' or p.full_name ~* '(test|demo|dummy|sample|fake)'
order by u.created_at;

-- 3. DELETE (commented out on purpose). Replace the emails with the ones you checked above.
-- begin;
-- create temp table doomed as select id from auth.users where email in ('test1@example.com', 'test2@example.com');
-- delete from public.admin_users where user_id in (select id from doomed);        -- only if a test account was an admin
-- delete from storage.objects where bucket_id = 'trainer-certificates' and (storage.foldername(name))[1]::uuid in (select id from doomed);
-- delete from auth.users where id in (select id from doomed);                      -- cascades to profiles, links, posts, etc. where foreign keys cascade
-- select count(*) as accounts_left from auth.users;
-- commit;   -- or: rollback;
