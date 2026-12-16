-- FitTrack: READ-ONLY integration check. Run in the Supabase SQL editor AFTER the Trainer and Client apps have been connected and used once.
-- It changes nothing. It tells you whether each app has actually written data the admin site can see. A row count of 0 means "not proven yet", not "broken".
select '1. trainers registered through the Trainer app' as "check", count(*)::text as value from public.trainer_profiles
union all select '2. trainer certificates uploaded (database rows)', count(*)::text from public.trainer_certificates
union all select '3. certificate files in the private bucket', count(*)::text from storage.objects where bucket_id = 'trainer-certificates'
union all select '4. certificate rows whose file is missing', count(*)::text from public.trainer_certificates c where not exists (select 1 from storage.objects o where o.bucket_id = 'trainer-certificates' and o.name = c.file_path)
union all select '5. client accounts', count(*)::text from public.profiles where role = 'client'
union all select '6. active trainer-client links', count(*)::text from public.client_trainer_links where ended_at is null
union all select '7. clients with more than one active trainer (must be 0)', count(*)::text from (select client_id from public.client_trainer_links where ended_at is null group by 1 having count(*) > 1) x
union all select '8. profiles with no matching auth user (must be 0)', count(*)::text from public.profiles p where not exists (select 1 from auth.users u where u.id = p.id)
union all select '9. posts / comments / likes', (select count(*) from public.posts) || ' / ' || (select count(*) from public.post_comments) || ' / ' || (select count(*) from public.post_likes)
union all select '10. community groups', count(*)::text from public.community_groups
union all select '11. workout and progress tables (created by the apps)', coalesce(string_agg(table_name, ', ' order by table_name), 'NONE YET: workouts are still only inside each browser') from information_schema.tables where table_schema = 'public' and (table_name like '%workout%' or table_name like '%measure%' or table_name like '%progress%')
order by 1;
