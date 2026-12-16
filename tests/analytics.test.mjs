// Phase 7 analytics, reports (CSV) and admin activity log tests (server side) against the mock Supabase.  Run: npm run test:analytics
import { boot, ok, summary } from './helpers.mjs';
const json = (r) => r.json();
let s = await boot(54441, 5241); let C = await s.asAdmin();
const G = (p) => s.req(p, C), J = async (p) => json(await G(p));
const day = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);

console.log('Not signed in / not an admin');
for (const p of ['/api/analytics/summary', '/api/analytics/series', '/api/analytics/profile', '/api/reports/generate', '/api/reports/generate?format=csv', '/api/activity', '/api/activity/admins']) {
  const r = await s.req(p); ok(r.status === 401, `GET ${p} → 401`); }
ok((await s.login('client@example.test')).status === 401, 'a non-admin account cannot sign in');
ok((await s.login('admin@example.test', 'wrong')).status === 401, 'wrong password cannot sign in');
{ const a = await json(await s.req('/api/activity?category=session', C)); ok(a.rows.length === 1 && a.rows[0].action === 'admin_login' && a.rows[0].admin_email === 'admin@example.test', 'only the successful admin sign-in was recorded (failed and non-admin attempts are not)'); }

console.log('Analytics summary: real numbers, consistent with the other modules');
const sm = await J('/api/analytics/summary'), ov = await J('/api/overview'), T = sm.trainers, Cl = sm.clients, Cm = sm.community, Cp = sm.complaints;
ok(T.total === ov.stats.trainers.value && T.verified === ov.stats.verified.value && T.pending === ov.stats.pending.value, 'trainer totals match the dashboard');
ok(T.verified + T.pending + T.resubmission + T.rejected + T.suspended === T.total, 'trainer statuses add up to the total');
ok(T.total === 7 && T.verified === 2 && T.pending === 2 && T.suspended === 1 && T.active === 1, 'trainers: 7 total, 2 verified, 2 pending, 1 suspended, 1 active');
ok(Cl.total === ov.stats.clients.value && Cl.active + Cl.suspended + Cl.deactivated === Cl.total, 'clients match the dashboard; statuses add up');
ok(Cl.assigned <= Cl.total && Cl.new_30d <= Cl.total && Cl.new_7d <= Cl.new_30d, 'client assignment and growth numbers are sane');
ok(Cm.posts === 5 && Cm.comments === 3 && Cm.likes === 3, 'community counts client posts / comments / likes only (the trainer post is excluded)');
ok(Cm.posts_published + Cm.posts_flagged + Cm.posts_removed === Cm.posts, 'post statuses add up');
ok(Cm.reports === 6 && Cm.reports_pending + Cm.reports_reviewing + Cm.reports_resolved + Cm.reports_dismissed === Cm.reports, 'report statuses add up (trainer reports are not community reports)');
ok(Cm.members === (await J('/api/community/overview')).stats.active.value, 'community members match the Community module');
ok(Cp.total === 6 && Cp.open === 3 && Cp.in_progress === 1 && Cp.resolved === 1 && Cp.closed === 1 && Cp.unread === 2, 'complaints: 6 total, 3 open, 1 in progress, 1 resolved, 1 closed, 2 unread');
ok(Cp.avg_resolution_hours === 48, 'average resolution time comes from real timestamps (48 h)');
ok(Object.values(Cp.by_category).reduce((a, b) => a + b, 0) === 6 && Cp.by_category.technical === 1 && Cp.by_priority.urgent === 1, 'complaints by category / priority add up');
ok(Array.isArray(T.top_by_clients) && T.top_by_clients.length <= 10 && T.top_by_clients[0].clients === 2 && T.top_by_clients.every((x, i, a) => !i || a[i - 1].clients >= x.clients), 'clients per trainer: sorted, top trainer has 2');
ok(T.with_clients + T.verified_without_clients === T.verified, 'verified trainers split into with / without clients');
ok(sm.admin.actions >= 0 && sm.admin.logins_30d >= 1, 'admin activity totals present');

console.log('Time series (daily / weekly / monthly) with date filters');
let d = await J(`/api/analytics/series?from=${day(29)}&to=${day(0)}&bucket=day`);
ok(d.rows.length === 30 && d.bucket === 'day' && d.rows[0].bucket === day(29) && d.rows[29].bucket === day(0), 'daily: 30 continuous days, zero-filled');
ok(d.rows.every((r, i, a) => !i || r.bucket > a[i - 1].bucket), 'days are in order');
const sum = (rows, k) => rows.reduce((a, r) => a + r[k], 0);
ok(sum(d.rows, 'posts') === 5 && sum(d.rows, 'comments') === 3 && sum(d.rows, 'likes') === 3 && sum(d.rows, 'complaints') === 6 && sum(d.rows, 'complaints_resolved') === 1, 'daily totals equal the real rows');
ok(sum(d.rows, 'reports') === 6 && sum(d.rows, 'content_removed') === 1 && sum(d.rows, 'client_registrations') === Cl.new_30d, 'reports, removals and new clients agree with the summary');
d = await J(`/api/analytics/series?from=${day(89)}&to=${day(0)}&bucket=day`); ok(sum(d.rows, 'trainer_registrations') === T.total, 'trainer registrations over 90 days = all trainers');
const w = await J(`/api/analytics/series?from=${day(89)}&to=${day(0)}&bucket=week`);
ok(w.bucket === 'week' && w.rows.every(r => new Date(r.bucket + 'T00:00:00Z').getUTCDay() === 1), 'weekly buckets start on Monday');
ok(sum(w.rows, 'posts') === 5 && sum(w.rows, 'complaints') === 6, 'weekly totals equal daily totals');
const mo = await J(`/api/analytics/series?from=${day(89)}&to=${day(0)}&bucket=month`);
ok(mo.rows.every(r => r.bucket.endsWith('-01')) && sum(mo.rows, 'posts') === 5 && sum(mo.rows, 'trainer_registrations') === T.total, 'monthly buckets start on the 1st; totals equal');
d = await J(`/api/analytics/series?from=${day(2)}&to=${day(0)}&bucket=day`); ok(d.rows.length === 3, 'date filter narrows the range');
d = await J('/api/analytics/series'); ok(d.rows.length === 30 && d.bucket === 'day', 'defaults to the last 30 days, daily');
d = await J('/api/analytics/series?bucket=hourly&from=garbage&to=2020-13-45'); ok(d.rows.length === 30 && d.bucket === 'day', 'junk parameters fall back to safe defaults');
d = await J('/api/analytics/series?from=2001-01-01&to=2001-01-10'); ok(d.rows.length === 10 && sum(d.rows, 'posts') + sum(d.rows, 'complaints') + sum(d.rows, 'reports') === 0, 'a range with no activity → zeros, nothing invented');
let r = await G(`/api/analytics/series?from=${day(0)}&to=${day(5)}`); ok(r.status === 400 && /start date/i.test((await json(r)).error), 'start after end → 400 with a clear message');
r = await G('/api/analytics/series?from=1990-01-01&to=2020-01-01&bucket=day'); ok(r.status === 400 && /too long/i.test((await json(r)).error), 'absurd range → 400');
r = await s.req('/api/analytics/series', { ...C, method: 'POST', body: '{}' }); ok(r.status === 405, 'analytics is read-only (POST → 405)');

console.log('Community profile (most active periods)');
const pf = await J(`/api/analytics/profile?from=${day(29)}&to=${day(0)}`);
ok(pf.rows.filter(x => x.kind === 'hour').length === 24 && pf.rows.filter(x => x.kind === 'dow').length === 7, '24 hour slots and 7 weekday slots');
ok(pf.rows.filter(x => x.kind === 'hour').reduce((a, x) => a + x.n, 0) === 8 && pf.rows.filter(x => x.kind === 'dow').reduce((a, x) => a + x.n, 0) === 8, 'every client post (5) and comment (3) counted once');
ok((await G('/api/analytics/profile?from=2030-02-01&to=2030-01-01')).status === 400, 'profile: bad range → 400');

console.log('Generated reports: daily / weekly / monthly + CSV');
let rp = await J(`/api/reports/generate?period=daily&from=${day(6)}&to=${day(0)}`);
ok(rp.period === 'daily' && rp.rows.length === 7 && rp.columns.length === 12 && rp.rows[0].period_start === day(6) && rp.rows[0].period_end === day(6), 'daily report: one row per day with start / end');
ok(rp.columns.map(c => c.label).join() === 'New trainers,Trainer approvals,Trainer rejections,New clients,Posts,Comments,Likes,Community reports,Content removed,Complaints received,Complaints resolved,Admin actions', 'report columns');
ok(Object.keys(rp.totals).every(k => rp.totals[k] === sum(rp.rows, k)), 'totals row = sum of the rows');
rp = await J(`/api/reports/generate?period=weekly&from=${day(20)}&to=${day(0)}`);
ok(rp.rows[0].period_start === day(20) && rp.rows.at(-1).period_end === day(0) && rp.rows.every(x => x.period_start <= x.period_end), 'weekly report: first / last week are clipped to the chosen dates');
ok(rp.rows.slice(1).every(x => new Date(x.period_start + 'T00:00:00Z').getUTCDay() === 1), 'weekly report: every full week starts on Monday');
rp = await J(`/api/reports/generate?period=monthly&from=${day(60)}&to=${day(0)}`); ok(rp.rows.length >= 2 && rp.rows.slice(1).every(x => x.period_start.endsWith('-01')), 'monthly report: months start on the 1st');
ok(rp.totals.posts === 5 && rp.totals.complaints === 6, 'monthly report totals match the data');
rp = await J('/api/reports/generate'); ok(rp.period === 'daily' && rp.rows.length === 30, 'default report: daily, last 30 days');
rp = await J('/api/reports/generate?period=yearly'); ok(rp.period === 'daily', 'unknown period → daily');
ok((await G(`/api/reports/generate?from=${day(0)}&to=${day(3)}`)).status === 400, 'report: start after end → 400');
const before = (await J('/api/activity?category=report')).total; ok(before === 0, 'viewing a report on screen is not logged as an export');
r = await G(`/api/reports/generate?period=weekly&from=${day(20)}&to=${day(0)}&format=csv`);
const buf = Buffer.from(await r.arrayBuffer()), csv = buf.toString('utf8'), lines = csv.replace(/^\ufeff/, '').split('\r\n');
ok(r.status === 200 && /^text\/csv/.test(r.headers.get('content-type')) && new RegExp(`filename="fittrack-weekly-report-${day(20)}_to_${day(0)}\\.csv"`).test(r.headers.get('content-disposition')), 'CSV download with a descriptive file name');
ok(csv.startsWith('﻿"Period start","Period end","New trainers"') && lines.at(-2).startsWith('"Total"') && lines.at(-1) === '', 'CSV has a header (UTF-8 BOM for Excel), data rows and a Total row');
const tot = lines.at(-2).split(',').slice(2).map(x => +x.replace(/"/g, '')); ok(tot.length === 12 && tot[4] === 5 && tot[9] === 6, 'CSV totals are the real totals (5 posts, 6 complaints)');
ok(lines.length - 3 === (await J(`/api/reports/generate?period=weekly&from=${day(20)}&to=${day(0)}`)).rows.length, 'CSV has one line per period');
const ex = await J('/api/activity?category=report'); ok(ex.total === 1 && ex.rows[0].action === 'report_exported' && ex.rows[0].details.rows === lines.length - 3 && ex.rows[0].admin_email === 'admin@example.test', 'the export was recorded in the activity log with the admin and row count');
r = await G('/api/reports/generate?format=csv&from=2030-02-01&to=2030-01-01'); ok(r.status === 400 && (await J('/api/activity?category=report')).total === 1, 'a refused export is not logged and sends no file');

console.log('Admin activity log');
let a = await J('/api/activity'); ok(a.size === 25 && a.total === a.counts.all && a.rows.length === Math.min(25, a.total), 'activity list with total and paging');
ok(a.rows.every((x, i, arr) => !i || arr[i - 1].created_at >= x.created_at), 'newest first');
ok(a.rows.every(x => x.admin_name && x.action && x.category && x.created_at), 'every row has admin name, action, category and time');
ok(Object.keys(a.counts).sort().join() === 'all,client,community,complaint,notification,report,session,trainer', 'tab counts for every category');
ok(['session', 'trainer', 'client', 'community', 'complaint', 'notification', 'report'].reduce((n, k) => n + a.counts[k], 0) === a.counts.all, 'category counts add up to the total');
ok(a.counts.community === 4 && a.counts.client === 1 && a.counts.session === 1, 'community moderation, account changes and sign-ins are all in the log');
a = await J('/api/activity?category=community'); ok(a.rows.length === 4 && a.rows.every(x => x.category === 'community') && a.rows.some(x => x.action === 'post_removed' && x.target_label), 'filter by category (community moderation with affected record)');
ok((await J('/api/activity?category=bogus')).total === a.counts.all, 'unknown category is ignored');
a = await J('/api/activity?q=blocked'); ok(a.rows.length === 1 && a.rows[0].action === 'user_blocked', 'search by action');
a = await J(`/api/activity?from=${day(1)}&to=${day(0)}`); ok(a.rows.every(x => x.created_at.slice(0, 10) >= day(1)) && a.total < (await J('/api/activity')).total, 'date filter');
a = await J('/api/activity?from=2001-01-01&to=2001-01-02'); ok(a.rows.length === 0 && a.total === 0, 'empty range → empty state data');
ok((await G('/api/activity?from=2030-02-01&to=2030-01-01')).status === 400 && (await G('/api/activity?from=notadate')).status === 400, 'bad dates → 400');
const adms = await J('/api/activity/admins'); ok(adms.rows.length >= 1 && adms.rows.every(x => x.id && x.name), 'admins list for the filter');
a = await J(`/api/activity?admin=${adms.rows[0].id}`); ok(a.rows.length > 0 && a.rows.every(x => x.admin_id === adms.rows[0].id), 'filter by admin');
ok((await J('/api/activity?admin=not-a-uuid')).total === (await J('/api/activity')).total, 'invalid admin id is ignored');
a = await J("/api/activity?q=%27%29%3Bdrop%20table"); ok(Array.isArray(a.rows), 'search input is sanitised');
for (const m of ['POST', 'PUT', 'DELETE', 'PATCH']) { r = await s.req('/api/activity', { ...C, method: m, body: m === 'DELETE' ? undefined : '{}' }); ok(r.status === 405, `${m} /api/activity → 405 (the log is read-only through the site)`); }
ok((await s.req('/api/audit', C)).status === 200, 'the earlier audit endpoint still works');

console.log('Sign-in and sign-out are recorded');
const L = await s.login('admin@example.test'), C2 = { headers: { Cookie: s.cookieOf(L) } };
let sess = await json(await s.req('/api/activity?category=session', C2)); ok(sess.rows.filter(x => x.action === 'admin_login').length === 2, 'each admin sign-in adds an entry');
const out = await s.req('/api/logout', { ...C2, method: 'POST', body: '{}' }); ok(out.status === 200, 'sign out works');
const L2 = await s.login('admin@example.test'); sess = await json(await s.req('/api/activity?category=session', { headers: { Cookie: s.cookieOf(L2) } }));
ok(sess.rows.some(x => x.action === 'admin_logout' && x.admin_email === 'admin@example.test') && sess.rows.filter(x => x.action === 'admin_login').length === 3, 'sign out is recorded with the admin and time');
ok(s.mock.log.rpc.filter(x => x.fn === 'admin_log_session').every(x => x.by === 'admin@example.test'), 'entries were written with the admin\'s own session');
ok(s.mock.log.rpc.filter(x => ['admin_analytics_summary', 'admin_activity_series', 'admin_log_report_export'].includes(x.fn)).every(x => x.by === 'admin@example.test'), 'analytics ran with the admin\'s own session (database rules are the last line of defence)');
s.done();

console.log('Database changes not installed');
s = await boot(54442, 5242, { nophase7: true }); C = await s.asAdmin();
r = await G('/api/analytics/summary'); ok(r.status === 501 && /phase7_analytics\.sql|latest SQL/i.test((await json(r)).error), 'summary → 501 pointing at the SQL file (not zeros)');
ok((await G('/api/analytics/series')).status === 501 && (await G('/api/analytics/profile')).status === 501 && (await G('/api/reports/generate')).status === 501, 'series / profile / report → 501');
r = await G('/api/reports/generate?format=csv'); ok(r.status === 501 && !/^text\/csv/.test(r.headers.get('content-type')), 'CSV → 501, no file');
a = await J('/api/activity'); ok(a.rows === null && a.error === 'missing', 'activity → "missing" (not an empty list)');
ok((await G('/api/activity/admins')).status === 501, 'admins list → 501');
ok((await s.login('admin@example.test')).status === 200 && (await J('/api/overview')).stats.trainers.value === 7 && (await G('/api/audit')).status === 200, 'sign-in and the earlier modules keep working');
s.done();

console.log('Empty database');
s = await boot(54443, 5243, { empty: true }); C = await s.asAdmin();
const e = await J('/api/analytics/summary');
ok(e.trainers.total === 0 && e.clients.total === 0 && e.community.posts === 0 && e.complaints.total === 0 && e.complaints.avg_resolution_hours === null && e.trainers.top_by_clients.length === 0, 'everything is zero / none, nothing invented');
d = await J('/api/analytics/series'); ok(d.rows.length === 30 && d.rows.every(x => Object.entries(x).every(([k, v]) => k === 'bucket' || v === 0 || k === 'admin_actions')), 'series is all zeros');
rp = await J('/api/reports/generate'); ok(rp.totals.posts === 0 && rp.totals.complaints === 0, 'report totals are zero');
a = await J('/api/activity'); ok(a.rows.every(x => x.category === 'session'), 'the only activity is the sign-in that just happened');
s.done();
summary();
