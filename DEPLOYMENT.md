# Deploying FitTrack Admin (GitHub + Vercel + Supabase)

Nothing in this guide has been run against your real Supabase, GitHub or Vercel accounts. The code, SQL and the Vercel adapter were tested locally (see STATUS.md). **Do the "first deploy check" at the end and tell me what you see.**

You need: a Supabase project, a GitHub account, a Vercel account (free Hobby plan is enough). Node 20+ only if you want to run it on your own computer.

## Part 1. Supabase (database)
1. Open your Supabase project, then **SQL Editor**.
2. Run these files **in this order**, one at a time (paste the file, press Run). Each is safe to run again:
   `supabase/schema.sql` → `phase3_trainers.sql` → `phase4_clients.sql` → `phase5_community.sql` → `phase6_support.sql` → `phase7_analytics.sql` → `phase8_hardening.sql`
3. If the apps' tables (`profiles`, `trainer_profiles`, `posts`, `reports`) already exist and are used by live apps, **do not** uncomment section C of `schema.sql` unless they already have their own RLS policies.
4. Create your admin: sign up once at **Authentication → Users → Add user** (email + password), then run (your email):
   `insert into public.admin_users (user_id) select id from auth.users where email = 'you@example.com' on conflict do nothing;`
5. Run **`supabase/security_audit.sql`**. Every row must say PASS, INFO or REVIEW. Any FAIL must be fixed before launch. (Row 13 says REVIEW if you have no admin or more than 5.)
6. In **Authentication → URL Configuration** set *Site URL* to your Vercel address after step 2 of Part 3.
7. Copy two values from **Project Settings → API**: the **Project URL** and the **anon public** key. **Never** copy the `service_role` key anywhere in this project; the server refuses to start if it is given one.

## Part 2. GitHub
Run in the project folder (needs [git](https://git-scm.com)):
```
git init -b main
git add .
git commit -m "FitTrack Admin v1.0.0"
```
Create an **empty** repository on github.com (no README), then:
```
git remote add origin https://github.com/YOUR-NAME/fittrack-admin.git
git push -u origin main
```
`.gitignore` already excludes `.env` and `node_modules`. Check on GitHub that no `.env` file is there. The CI workflow (`.github/workflows/ci.yml`) then runs `npm run build` and `npm test` on each push.

## Part 3. Vercel
1. vercel.com → **Add New… → Project** → import the GitHub repository.
2. Framework preset: **Other**. Leave build/output settings as they are (`vercel.json` sets them).
3. **Environment Variables** (Production, and Preview if you want previews): 
   - `SUPABASE_URL` = your Project URL
   - `SUPABASE_ANON_KEY` = the anon public key
   - `NODE_ENV` = `production`
   Do **not** add a service_role key.
4. Press **Deploy**. Vercel shows the live address (like `https://fittrack-admin-xxxx.vercel.app`).
5. Put that address into Supabase **Authentication → URL Configuration → Site URL**.

## First deploy check (please do this)
1. Open `https://YOUR-URL/api/health`. Expect `{"ok":true,"configured":true}`. If `configured` is false, an environment variable is missing or wrong.
2. Open `/login`, sign in with the admin account. Open each page in the sidebar.
3. Sign in with a normal (non-admin) account: you must be refused.
4. Open the Activity log: your sign-in should be listed.
Things I could not test because they only exist on real Vercel: the `/api/index.js` adapter, the rewrite rule, and file bundling (`includeFiles`). If `/login` or a page shows 404 or a blank screen, send me the Vercel **Functions log** text.

## Updating and redeploying
- Change code → `git add . && git commit -m "what changed" && git push`. Vercel redeploys automatically in about a minute. Pull requests get their own preview address.
- Database changes: run the new SQL file in the Supabase SQL editor (files are re-runnable), then `security_audit.sql`.
- Changing an environment variable: Vercel → Project → Settings → Environment Variables, edit, then **Deployments → ⋯ → Redeploy**.
- Rollback: Vercel → Deployments → pick the last good one → **Promote to Production**.
- Own domain: Vercel → Settings → Domains, then update the Supabase Site URL.

## Run on your own computer
```
cp .env.example .env     # fill in the two values
npm start                # http://localhost:5173
```

## Known limits on Vercel
- The login rate limit and the 30-second admin check cache live in each serverless instance's memory, so they are weaker than on a single server. Supabase's own Auth rate limits still apply.
- Remove test accounts before launch with `supabase/cleanup_test_data.sql` (it lists first and deletes nothing until you edit it).
