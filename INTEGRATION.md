# Connecting the Trainer and Client apps to the same Supabase project

## Honest starting point
The two HTML apps you gave me (`FitTrack.html` and the Client app) **do not use Supabase at all today**. They keep everything in the browser (`localStorage`, about 60 `fit_*` keys) and have their own sign-in (`fit_users`, `fit_session`). That means:
- A trainer who registers in the Trainer app is **not** visible to the admin site.
- Certificates uploaded in the app never reach the private bucket.
- Client accounts, trainer-client links, workouts and community posts made in the apps are **not synchronised**.

**Integration is therefore NOT done and NOT tested.** The admin site, database, security rules and storage are ready for it; the apps still need to be changed and tested one by one. This document is the plan and the test list. I did not change either app in this phase, so no existing app feature or user data was touched.

## What the admin database already expects
| App data | localStorage key(s) today | Supabase table | Notes |
|---|---|---|---|
| Account (both apps) | `fit_users`, `fit_session`, `fit_profiles` | `auth.users` + `profiles(id, full_name, email, role)` | role is `client` or `trainer`. Needs Supabase Auth sign-up/sign-in instead of the custom hash login. |
| Trainer registration | `fit_tprofile`, `fit_treq` | `trainer_profiles(user_id, speciality, city, status…)` | A new trainer starts as `pending`. Only the admin can approve (enforced by trigger). |
| Certificate upload | inside `fit_tprofile` | `trainer_certificates` + private bucket `trainer-certificates`, path `<user id>/<file>` | Trainer may only touch their own folder. |
| Trainer ↔ client | `fit_tclients`, `fit_asg` | `client_trainer_links` | Created by the admin (or later by a request flow you decide). Trainers see only their active, assigned clients. |
| Community | `fit_com_posts`, `fit_com_groups`, `fit_com_report`… | `posts`, `post_comments`, `post_likes`, `post_images`, `community_groups`, `group_members`, `reports` | Bucket `community-media` is private. |
| Complaints / tickets | `fit_tickets` | `support_complaints`, `support_replies` | Users send; admin replies; users read admin replies via `user_notifications`. |
| Workouts, measurements, goals, nutrition | `fit_wlog`, `fit_wplans`, `fit_trk_meas`, `fit_goals`… | **no table yet** | Design with the template in `phase4_clients.sql` section 6: the client owns rows, the assigned trainer reads them, admins deliberately cannot. |

## Steps for each app (do them in this order, one app at a time)
1. Add the Supabase JS client with the **anon** key only (never service_role) and Supabase Auth sign-up / sign-in.
2. On registration, insert a `profiles` row (RLS lets a user insert only their own id). For trainers also insert `trainer_profiles`.
3. Replace each `localStorage` read/write for a table above with a Supabase call. Keep a local cache only if you want offline use.
4. **Migrate existing users' data**: export the `fit_*` keys from each user's browser, then insert into the tables above after they sign in once. Do not delete the local copy until the migration is verified for that user.
5. Run `supabase/verify_integration.sql` and `supabase/security_audit.sql`.

## Test checklist (nothing here is tested yet)
Trainer app
- [ ] Register a new trainer → appears as *Pending* in Admin → Trainers
- [ ] Upload a certificate → admin can open it; a second trainer cannot
- [ ] Admin approves → trainer sees *Verified*; admin rejects with a note → trainer sees the note
- [ ] Admin suspends → trainer is blocked from posting and from seeing clients
- [ ] Existing trainer data and features still work after the switch
Client app
- [ ] Register a client → appears in Admin → Clients
- [ ] Admin links client to trainer → the trainer sees only that client; the old trainer loses access on reassignment
- [ ] Client posts in the community → appears in Admin → Community; admin removal hides it
- [ ] Client sends a complaint → appears in Admin → Complaints; admin reply arrives as a notification
- [ ] Suspended client cannot post and cannot reactivate themselves
- [ ] Existing workouts, goals, tracking still work after the switch
Both
- [ ] A client cannot read another client's data (try with two accounts)
- [ ] `verify_integration.sql` shows rows for every line, none of the "must be 0" lines non-zero

I can do the app changes next if you want; send the Client app file too, and say whether the apps should keep working offline.

## Update (steps 1 and 2, built after Phase 8)
- `supabase/phase9_app_access.sql`: sign-up / sign-in rules for the app (own profile only, trainer registration forced to Pending, role cannot be changed, `my_trainer()`, `my_clients()`, `my_account_state()`).
- `supabase/phase10_shared_data.sql`: table `shared_items` for data shared by one client and their assigned trainer (plans, workouts, goals, reminders, logs, check-ins). Admins cannot read it. Tested on PostgreSQL (`tests/sql/phase9.test.src`, `phase10.test.src`).
- The merged app (`fittrack-app` project) uses them: `ft-cloud.js` (accounts) and `ft-sync.js` (sharing).
Still NOT shared: exercise videos, photos, community, certificates and trainer profile details, notifications. Nothing has been tested against a real Supabase project or real phones.

## Update (step 3: trainer profile, certificates, community)
Run `phase11_trainer_profile.sql` then `phase12_community_app.sql` (both in `npm run test:sql`). Community stays locked in the app until `app_flags.community_enabled` is set to true (SQL in the app README). Tested only against a fake Supabase and a scratch PostgreSQL, not a real project or phones.
