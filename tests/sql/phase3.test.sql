-- Runs against a scratch Postgres (see run.sh). Any failed assertion aborts with a message.
\set ON_ERROR_STOP on
\set QUIET on
insert into auth.users values ('a0000000-0000-0000-0000-000000000001','admin@t.test'),('a0000000-0000-0000-0000-000000000002','admin2@t.test'),
 ('b0000000-0000-0000-0000-000000000001','t1@t.test'),('b0000000-0000-0000-0000-000000000002','t2@t.test'),('b0000000-0000-0000-0000-000000000003','t3@t.test'),('c0000000-0000-0000-0000-000000000001','client@t.test');
insert into public.admin_users values ('a0000000-0000-0000-0000-000000000001'),('a0000000-0000-0000-0000-000000000002');
insert into public.profiles (id, full_name, email, role) values
 ('a0000000-0000-0000-0000-000000000002','Admin Two','admin2@t.test','trainer'),
 ('b0000000-0000-0000-0000-000000000001','T One','t1@t.test','trainer'),('b0000000-0000-0000-0000-000000000002','T Two','t2@t.test','trainer'),('b0000000-0000-0000-0000-000000000003','T Three','t3@t.test','trainer');
insert into public.trainer_profiles (user_id, speciality) values
 ('a0000000-0000-0000-0000-000000000002','Yoga'),('b0000000-0000-0000-0000-000000000001','HIIT'),('b0000000-0000-0000-0000-000000000002','Pilates'),('b0000000-0000-0000-0000-000000000003','Strength');
-- Emulate the Trainer app's own policies (they exist outside this project): trainers read/update only their own row, insert own row.
alter table public.trainer_profiles enable row level security;
create policy app_own_select on public.trainer_profiles for select to authenticated using (user_id = auth.uid());
create policy app_own_update on public.trainer_profiles for update to authenticated using (user_id = auth.uid());
create policy app_own_insert on public.trainer_profiles for insert to authenticated with check (user_id = auth.uid());
grant all on all tables in schema public to anon, authenticated;
grant all on storage.objects, storage.buckets to authenticated;

\set A '''a0000000-0000-0000-0000-000000000001'''
\set A2 '''a0000000-0000-0000-0000-000000000002'''
\set T1 '''b0000000-0000-0000-0000-000000000001'''
\set T2 '''b0000000-0000-0000-0000-000000000002'''
\set T3 '''b0000000-0000-0000-0000-000000000003'''
\set CL '''c0000000-0000-0000-0000-000000000001'''


-- ===== admin RPC =====
set role anon; select tst.as_user('', 'anon');
select tst.expect_fail('anon cannot call admin_trainer_action', format('select public.admin_trainer_action(%L,''approve'')', 'b0000000-0000-0000-0000-000000000001'), 'permission denied');
reset role; select tst.as_user('', '');
set role authenticated; select tst.as_user('b0000000-0000-0000-0000-000000000003', 'authenticated');
select tst.expect_fail('non-admin trainer cannot approve anyone', format('select public.admin_trainer_action(%L,''approve'')', 'b0000000-0000-0000-0000-000000000001'), 'not_admin');
select tst.expect_fail('non-admin trainer cannot approve THEMSELVES', format('select public.admin_trainer_action(%L,''approve'')', 'b0000000-0000-0000-0000-000000000003'), 'not_admin');
select tst.as_user('c0000000-0000-0000-0000-000000000001', 'authenticated');
select tst.expect_fail('client cannot call RPC', format('select public.admin_trainer_action(%L,''approve'')', 'b0000000-0000-0000-0000-000000000001'), 'not_admin');
reset role; select tst.as_user('', '');

set role authenticated; select tst.as_user('a0000000-0000-0000-0000-000000000001', 'authenticated');
select tst.expect_eq('approve+activate', (public.admin_trainer_action('b0000000-0000-0000-0000-000000000001','approve','ok docs', true))::text, '{"status": "verified", "is_active": true}');
select tst.expect_fail('reject needs a note', format('select public.admin_trainer_action(%L,''reject'')', 'b0000000-0000-0000-0000-000000000002'), 'note_required');
select tst.expect_fail('resubmission needs a note', format('select public.admin_trainer_action(%L,''request_resubmission'',''  '')', 'b0000000-0000-0000-0000-000000000002'), 'note_required');
select tst.expect_eq('request resubmission', (public.admin_trainer_action('b0000000-0000-0000-0000-000000000002','request_resubmission','Certificate is blurry'))->>'status', 'resubmission_requested');
select tst.expect_fail('cannot request resubmission twice', format('select public.admin_trainer_action(%L,''request_resubmission'',''x'')', 'b0000000-0000-0000-0000-000000000002'), 'invalid_transition');
select tst.expect_eq('reject from resubmission_requested', (public.admin_trainer_action('b0000000-0000-0000-0000-000000000002','reject','Not valid'))->>'status', 'rejected');
select tst.expect_fail('cannot suspend a rejected trainer', format('select public.admin_trainer_action(%L,''suspend'',''x'')', 'b0000000-0000-0000-0000-000000000002'), 'invalid_transition');
select tst.expect_fail('cannot approve an already verified trainer', format('select public.admin_trainer_action(%L,''approve'')', 'b0000000-0000-0000-0000-000000000001'), 'invalid_transition');
select tst.expect_fail('cannot activate an already active trainer', format('select public.admin_trainer_action(%L,''activate'')', 'b0000000-0000-0000-0000-000000000001'), 'invalid_transition');
select tst.expect_fail('unknown action rejected', format('select public.admin_trainer_action(%L,''delete'')', 'b0000000-0000-0000-0000-000000000001'), 'invalid_action');
select tst.expect_fail('over-long note rejected', format('select public.admin_trainer_action(%L,''suspend'',%L)', 'b0000000-0000-0000-0000-000000000001', repeat('x', 1001)), 'note_too_long');
select tst.expect_fail('unknown trainer id', 'select public.admin_trainer_action(gen_random_uuid(),''approve'')', 'not_found');
select tst.expect_eq('suspend', (public.admin_trainer_action('b0000000-0000-0000-0000-000000000001','suspend','policy breach'))::text, '{"status": "suspended", "is_active": false}');
select tst.expect_eq('reactivate', (public.admin_trainer_action('b0000000-0000-0000-0000-000000000001','reactivate'))::text, '{"status": "verified", "is_active": true}');
select tst.expect_eq('approve rejected trainer (reconsider) without activating', (public.admin_trainer_action('b0000000-0000-0000-0000-000000000002','approve'))::text, '{"status": "verified", "is_active": false}');
select tst.expect_eq('activate later', (public.admin_trainer_action('b0000000-0000-0000-0000-000000000002','activate'))->>'is_active', 'true');
-- an admin who is also a trainer cannot review their own profile
select tst.as_user('a0000000-0000-0000-0000-000000000002', 'authenticated');
select tst.expect_fail('admin cannot review their OWN trainer profile', format('select public.admin_trainer_action(%L,''approve'')', 'a0000000-0000-0000-0000-000000000002'), 'self_review');
select tst.as_user('a0000000-0000-0000-0000-000000000001', 'authenticated');
select tst.expect_eq('events audit trail written', (select count(*)::text from public.trainer_verification_events), '7');
select tst.expect_eq('event stores admin email + transition', (select admin_email || ':' || from_status || '>' || to_status from public.trainer_verification_events where action = 'reject'), 'admin@t.test:resubmission_requested>rejected');
select tst.expect_eq('review fields stamped', (select reviewed_by::text from public.trainer_profiles where user_id = 'b0000000-0000-0000-0000-000000000001'), 'a0000000-0000-0000-0000-000000000001');
-- admin cannot bypass the RPC by writing directly (no admin UPDATE policy / no event insert policy)
select tst.expect_eq('admin direct UPDATE of status blocked by RLS (0 rows)', tst.affected('update public.trainer_profiles set status = ''verified'' where user_id = ''b0000000-0000-0000-0000-000000000003'''), '0');
select tst.expect_fail('admin cannot forge audit events', 'insert into public.trainer_verification_events (trainer_id, action) values (''b0000000-0000-0000-0000-000000000003'',''approve'')', 'row-level security');
reset role; select tst.as_user('', '');

-- ===== trainers cannot approve themselves, even though their app may update own row =====
set role authenticated; select tst.as_user('b0000000-0000-0000-0000-000000000003', 'authenticated');
select tst.expect_fail('trainer cannot set own status=verified', 'update public.trainer_profiles set status = ''verified'' where user_id = auth.uid()', 'Only admins');
select tst.expect_fail('trainer cannot set own is_active', 'update public.trainer_profiles set is_active = true where user_id = auth.uid()', 'Only admins');
select tst.expect_fail('trainer cannot forge reviewed_by', 'update public.trainer_profiles set reviewed_by = auth.uid() where user_id = auth.uid()', 'Only admins');
select tst.expect_fail('trainer cannot forge verified_at', 'update public.trainer_profiles set verified_at = now() where user_id = auth.uid()', 'Only admins');
select tst.expect_fail('trainer cannot go pending -> verified', 'update public.trainer_profiles set status = ''verified'', is_active = true where user_id = auth.uid()', 'Only admins');
update public.trainer_profiles set speciality = 'Strength & Mobility', bio = 'Hi' where user_id = auth.uid();
select tst.expect_eq('trainer CAN edit normal profile fields', (select speciality from public.trainer_profiles where user_id = auth.uid()), 'Strength & Mobility');
select tst.expect_eq('trainer cannot touch another trainer (0 rows)', tst.affected('update public.trainer_profiles set speciality = ''hacked'' where user_id = ''b0000000-0000-0000-0000-000000000001'''), '0');
reset role; select tst.as_user('', '');
-- resubmission flow: only resubmission_requested -> pending is allowed for the trainer
update public.trainer_profiles set status = 'resubmission_requested' where user_id = 'b0000000-0000-0000-0000-000000000003';
set role authenticated; select tst.as_user('b0000000-0000-0000-0000-000000000003', 'authenticated');
update public.trainer_profiles set status = 'pending' where user_id = auth.uid();
select tst.expect_eq('trainer can resubmit (resubmission_requested -> pending)', (select status from public.trainer_profiles where user_id = auth.uid()), 'pending');
reset role; select tst.as_user('', '');
-- inserting a pre-approved row is neutralised
insert into public.profiles (id, full_name, email, role) values ('c0000000-0000-0000-0000-000000000001','Client','client@t.test','trainer');
set role authenticated; select tst.as_user('c0000000-0000-0000-0000-000000000001', 'authenticated');
insert into public.trainer_profiles (user_id, speciality, status, is_active, verified_at, review_note) values (auth.uid(), 'Sneaky', 'verified', true, now(), 'self approved');
select tst.expect_eq('self-inserted verified row is forced to pending/inactive', (select status || ':' || is_active || ':' || coalesce(review_note, 'null') from public.trainer_profiles where user_id = auth.uid()), 'pending:false:null');
reset role; select tst.as_user('', '');
-- worst case: RLS switched OFF on the table (weak Trainer-app setup). The trigger still blocks status changes.
alter table public.trainer_profiles disable row level security;
set role anon; select tst.as_user('', 'anon');
select tst.expect_fail('RLS off: anon still cannot change status', 'update public.trainer_profiles set status = ''verified''', 'Only admins');
select tst.expect_fail('RLS off: anon still cannot set is_active', 'update public.trainer_profiles set is_active = true', 'Only admins');
reset role; select tst.as_user('', '');
set role authenticated; select tst.as_user('b0000000-0000-0000-0000-000000000003', 'authenticated');
select tst.expect_fail('RLS off: trainer still cannot approve self', 'update public.trainer_profiles set status = ''verified'' where user_id = auth.uid()', 'Only admins');
reset role; select tst.as_user('', '');
alter table public.trainer_profiles enable row level security;

-- ===== certificates + private storage =====
set role authenticated; select tst.as_user('b0000000-0000-0000-0000-000000000003', 'authenticated');
insert into public.trainer_certificates (trainer_id, title, storage_path, mime_type) values (auth.uid(), 'ACE CPT', auth.uid()::text || '/ace.pdf', 'application/pdf');
select tst.expect_fail('trainer cannot register a cert for someone else', 'insert into public.trainer_certificates (trainer_id, storage_path) values (''b0000000-0000-0000-0000-000000000001'', ''b0000000-0000-0000-0000-000000000001/x.pdf'')', 'row-level security');
select tst.expect_fail('trainer cannot point cert at another folder', 'insert into public.trainer_certificates (trainer_id, storage_path) values (auth.uid(), ''b0000000-0000-0000-0000-000000000001/x.pdf'')', 'row-level security');
insert into storage.objects (bucket_id, name) values ('trainer-certificates', 'b0000000-0000-0000-0000-000000000003/ace.pdf');
select tst.expect_fail('trainer cannot upload into another trainer folder', 'insert into storage.objects (bucket_id, name) values (''trainer-certificates'', ''b0000000-0000-0000-0000-000000000001/evil.pdf'')', 'row-level security');
select tst.expect_eq('trainer cannot delete uploaded certificate (0 rows)', tst.affected('delete from storage.objects where name like ''b0000000-0000-0000-0000-000000000003/%'''), '0');
select tst.expect_eq('trainer cannot overwrite certificate (0 rows)', tst.affected('update storage.objects set name = name where bucket_id = ''trainer-certificates'''), '0');
reset role; select tst.as_user('', '');
insert into storage.objects (bucket_id, name) values ('trainer-certificates', 'b0000000-0000-0000-0000-000000000001/other.pdf');
insert into public.trainer_certificates (trainer_id, title, storage_path) values ('b0000000-0000-0000-0000-000000000001', 'Other', 'b0000000-0000-0000-0000-000000000001/other.pdf');
set role authenticated; select tst.as_user('b0000000-0000-0000-0000-000000000003', 'authenticated');
select tst.expect_eq('trainer sees only own file objects', (select count(*)::text from storage.objects where bucket_id = 'trainer-certificates'), '1');
select tst.expect_eq('trainer sees only own certificate rows', (select count(*)::text from public.trainer_certificates), '1');
select tst.as_user('c0000000-0000-0000-0000-000000000001', 'authenticated');
select tst.expect_eq('client sees no certificate files', (select count(*)::text from storage.objects where bucket_id = 'trainer-certificates'), '0');
select tst.as_user('a0000000-0000-0000-0000-000000000001', 'authenticated');
select tst.expect_eq('admin sees all certificate files', (select count(*)::text from storage.objects where bucket_id = 'trainer-certificates'), '2');
select tst.expect_eq('admin sees all certificate rows', (select count(*)::text from public.trainer_certificates), '2');
reset role; select tst.as_user('', '');
select tst.expect_eq('bucket is private', (select public::text from storage.buckets where id = 'trainer-certificates'), 'false');
\echo ALL SQL CHECKS PASSED
