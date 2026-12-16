# FitTrack Admin: security model and how it was checked

**Layers.** (1) The admin site's server checks the session cookie (httpOnly, SameSite=Strict, Secure on https) and calls `is_admin()` for every request (cached 30 s). (2) Every database query runs with the admin's own token, so Supabase RLS is the last line of defence. (3) Every change goes through a `SECURITY DEFINER` function that checks `is_admin()` itself. (4) Log tables are append-only: no API write rights plus tamper triggers that also stop the table owner.

**Keys.** Only the anon key is used. `service_role` is never read; the server exits if the key it was given has the service_role role. `.env` is git-ignored. `npm run build` fails if a secret or test account appears in shipped code.

**Private certificates.** Bucket `trainer-certificates` is private; a trainer can only reach their own folder; the admin site streams files after an admin check (RLS on the certificate table and bucket applies with the admin's own token). Certificate views are not written to the audit log.

**Headers.** CSP with `script-src 'self'` (no inline scripts), HSTS in production, same-origin check and JSON content-type on every POST, `X-Content-Type-Options`, `Referrer-Policy`, `frame-ancestors 'self'`.

## What was tested (and how)
| Area | Test | Result |
|---|---|---|
| Audit script `supabase/security_audit.sql` on a fresh install | 14 checks | no FAIL |
| Role matrix on a real PostgreSQL: anon, client, unassigned client, suspended client, verified/pending/suspended trainer, admin | `tests/sql/phase8.test.src` | all pass |
| Every `admin_*` function refused for each non-admin role | same file, loops over all functions | pass |
| Suspended users cannot post or reactivate themselves | same file | pass |
| Audit/moderation logs cannot be edited or deleted, even by admin or owner | same file | pass |
| Server: unauthenticated, non-admin, CSRF, bad input, rate limit, headers | `tests/security.test.mjs` etc. | 37 + other suites pass |

**Fixed during Phase 8:** `admin_client_overview` and `admin_trainer_overview` had no explicit `is_admin()` gate (RLS limited them already); gate added in `phase8_hardening.sql`, along with removing API write rights on `admin_users`. A malformed date could crash the server; fixed.

## Not tested / open
- Everything was tested against a local PostgreSQL stand-in for Supabase and a fake Supabase API. **Not tested against your real Supabase project.** Run `security_audit.sql` there; it covers every table, including the apps' own.
- RLS for the Trainer and Client apps' future tables (workouts etc.) cannot be verified until those tables exist. `phase4_clients.sql` section 6 holds a policy template.
- Storage policies were tested against a stub; test a real certificate upload as trainer A and try to fetch it as trainer B.
- Rate limiting and admin cache are per serverless instance on Vercel.
- No automated penetration test, no dependency scan (the project has zero runtime dependencies).
