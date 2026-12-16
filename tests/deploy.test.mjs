// Phase 8: production hardening, Vercel mode, key guard, static-file protection and a sweep of every API route. Run: npm run test:deploy
import { boot, ok, summary } from './helpers.mjs';
import { spawn, spawnSync } from 'node:child_process';
import { IDS, CIDS } from './mock-supabase.mjs';
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (role) => `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ role, iss: 'supabase' })}.sig`;
const run = (env, code) => spawnSync(process.execPath, ['--input-type=module', '-e', code], { cwd: new URL('..', import.meta.url).pathname, env: { PATH: process.env.PATH, ...env }, encoding: 'utf8', timeout: 8000 });
const base = { SUPABASE_URL: 'http://localhost:1', PORT: '0' };

console.log('Service-role key guard');
let r = run({ ...base, SUPABASE_ANON_KEY: jwt('service_role') }, "await import('./server.mjs')");
ok(r.status === 1 && /service_role/.test(r.stderr), 'a service_role key makes `npm start` refuse to run (exit 1, clear message)');
r = run({ ...base, SUPABASE_ANON_KEY: 'sb_secret_abcdef1234567890' }, "await import('./server.mjs')");
ok(r.status === 1 && /service_role|secret/.test(r.stderr), 'a new-style sb_secret_ key is refused too');
r = run({ ...base, SUPABASE_ANON_KEY: jwt('service_role'), VERCEL: '1' }, `const m = await import('./server.mjs'); const res = { h: {}, setHeader(k, v) { this.h[k] = v; }, writeHead(c) { this.code = c; }, end(b) { this.body = b; } };
  await m.default({ method: 'POST', url: '/api/login', headers: { host: 'x', 'content-type': 'application/json' }, socket: {}, [Symbol.asyncIterator]: async function* () { yield Buffer.from('{"email":"a@b.c","password":"x"}'); } }, res); console.log(res.code);`);
ok(/^503/m.test(r.stdout), 'on Vercel a service_role key disables login (503) instead of serving');
r = run({ ...base, SUPABASE_ANON_KEY: jwt('anon'), VERCEL: '1' }, "const m = await import('./server.mjs'); console.log(typeof m.default)");
ok(r.status === 0 && r.stdout.trim() === 'function', 'Vercel mode: the module exports a request handler and does not open a port (process exits)');
r = run({ ...base, SUPABASE_ANON_KEY: jwt('anon') }, "import('./server.mjs'); setTimeout(() => process.exit(0), 600)");
ok(r.status === 0 && !/FATAL/.test(r.stderr), 'a normal anon key starts fine');

console.log('Security headers, cookies and health check');
let s = await boot(54451, 5251); let C = await s.asAdmin(); const G = (p, o = {}) => s.req(p, { ...C, ...o });
let res = await s.req('/api/health'); let j = await res.json();
ok(res.status === 200 && j.ok === true && j.configured === true && Object.keys(j).length === 2, '/api/health is public and reveals only ok + configured');
res = await G('/'); const h = (k) => res.headers.get(k);
const sc = (h('content-security-policy').split(';').find(d => d.trim().startsWith('script-src')) || '').trim();
ok(sc === "script-src 'self'" && /object-src 'none'/.test(h('content-security-policy')), 'CSP: scripts only from this site, no inline scripts, no plugins');
ok(h('x-content-type-options') === 'nosniff' && h('x-frame-options') === 'SAMEORIGIN' && h('referrer-policy') === 'same-origin' && h('cache-control') === 'no-store', 'nosniff, frame protection, referrer policy, no caching of the app');
ok(!/powered/i.test([...res.headers.keys()].join()), 'no X-Powered-By');
res = await s.req('/api/nothing-here', C); j = await res.json(); ok(res.status === 404 && JSON.stringify(j) === '{"error":"Not found"}', 'unknown API route → plain 404, no stack trace');
s.done();
// production mode: HSTS and Secure cookies
{ const mock = (await import('./mock-supabase.mjs')).startMock; const m = await mock(54452); const app = spawn(process.execPath, ['server.mjs'], { env: { ...process.env, PORT: '5252', NODE_ENV: 'production', SUPABASE_URL: 'http://localhost:54452', SUPABASE_ANON_KEY: jwt('anon') }, stdio: 'ignore' }); await new Promise(r => setTimeout(r, 700));
  const lr = await fetch('http://localhost:5252/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'admin@example.test', password: 'Passw0rd!' }) });
  const ck = lr.headers.getSetCookie().join('\n');
  ok(lr.status === 200 && /ft_at=[^;]+;.*HttpOnly/i.test(ck) && /Secure/i.test(ck) && /SameSite=Strict/i.test(ck), 'production: session cookies are HttpOnly + Secure + SameSite=Strict');
  ok(/max-age=31536000/.test(lr.headers.get('strict-transport-security') || ''), 'production: HSTS header is sent');
  app.kill(); m.close(); }

console.log('Protected files: nothing but the app is ever served');
s = await boot(54453, 5253); C = await s.asAdmin();
const leaks = ['/.env', '/.env.example', '/server.mjs', '/package.json', '/vercel.json', '/README.md', '/api/index.js', '/scripts/check.mjs', '/supabase/phase7_analytics.sql', '/supabase/schema.sql', '/tests/mock-supabase.mjs', '/tests/helpers.mjs', '/.git/config', '/node_modules/x',
  '/src/../server.mjs', '/src/%2e%2e/server.mjs', '/%2e%2e/server.mjs', '/src/js/../../.env', '/src/..%2f..%2f.env', '/src/%2e%2e%2f.env', '/src//etc/passwd', '/src/js/nope.js', '/src', '/src/', '/src/js'];
let leaked = [];
for (const p of leaks) for (const cookies of [{}, C]) { const x = await s.req(p, cookies); const t = await x.text(); if (x.status === 200 && !/<!doctype html>/i.test(t.slice(0, 20))) leaked.push(p + (cookies.headers ? ' (admin)' : '')); if (/SUPABASE_ANON_KEY|createServer|CREATE TABLE|mock-anon/i.test(t)) leaked.push('content of ' + p); }
ok(leaked.length === 0, `${leaks.length} sensitive / traversal paths, with and without an admin session, never return file contents` + (leaked.length ? ': ' + leaked.join(', ') : ''));
for (const p of ['/src/js/main.js', '/src/js/views/analytics.js', '/src/js/views/support.js', '/src/js/api.js']) { const x = await s.req(p); ok(x.status === 401 || x.status === 302, `${p} needs a session`); }
ok((await s.req('/src/styles/components.css')).status === 200 && (await s.req('/login')).status === 200, 'only the login page and CSS are public');

console.log('Every API route refuses an unauthenticated caller');
const ids = { u: IDS.c1, c: CIDS.q1, a: CIDS.a1, p: CIDS.p1, k: CIDS.k1, r: CIDS.r1, g: CIDS.g1, t: IDS.verified };
const GETS = ['/api/me', '/api/overview', '/api/trainers', `/api/trainers/${ids.t}`, '/api/clients', `/api/clients/${ids.u}`, '/api/trainer-options', '/api/audit', '/api/activity', '/api/activity/admins', '/api/analytics/summary', '/api/analytics/series', '/api/analytics/profile', '/api/reports/generate', '/api/reports/generate?format=csv',
  '/api/community/overview', '/api/community/posts', `/api/community/posts/${ids.p}`, '/api/community/members', '/api/community/reports', `/api/community/reports/${ids.r}`, '/api/community/groups', '/api/community/history', '/api/support/overview', '/api/support/complaints', `/api/support/complaints/${ids.c}`,
  '/api/notifications/announcements', `/api/notifications/announcements/${ids.a}`, '/api/notifications/recipients', '/api/list/notifications', '/api/list/reports', `/api/certificates/${IDS.certNew}`];
const POSTS = [`/api/trainers/${ids.t}/action`, `/api/clients/${ids.u}/action`, `/api/clients/${ids.u}/link`, `/api/clients/${ids.u}/unlink`, `/api/community/posts/${ids.p}/remove`, `/api/community/reports/${ids.r}/resolve`, `/api/community/groups`, `/api/support/complaints/${ids.c}/reply`, `/api/support/complaints/${ids.c}/status`, `/api/support/complaints/${ids.c}/priority`, `/api/support/complaints/${ids.c}/note`, '/api/notifications/announcements', `/api/notifications/announcements/${ids.a}/cancel`];
let open_ = [];
for (const p of GETS) { const x = await s.req(p); if (x.status !== 401) open_.push('GET ' + p + ' → ' + x.status); }
for (const p of POSTS) { const x = await s.req(p, { method: 'POST', body: '{}' }); if (x.status !== 401) open_.push('POST ' + p + ' → ' + x.status); }
ok(open_.length === 0, `${GETS.length} read routes and ${POSTS.length} write routes all return 401 without a session` + (open_.length ? ': ' + open_.join('; ') : ''));
const forged = { headers: { Cookie: 'ft_at=forged.token.value; ft_rt=forged' } }; open_ = [];
for (const p of GETS.slice(0, 12)) { const x = await s.req(p, forged); if (x.status !== 401) open_.push(p + ' → ' + x.status); }
ok(open_.length === 0, 'forged cookies are rejected on the same routes' + (open_.length ? ': ' + open_.join('; ') : ''));
const cl = await s.login('client@example.test'); ok(cl.status === 401 && !cl.headers.getSetCookie().length, 'a Client or Trainer account (valid in Supabase, not an admin) cannot sign in to the admin site');

console.log('Request hardening');
let x = await s.post('/api/support/complaints/' + ids.c + '/note', C, { note: 'x' }, { Origin: 'https://evil.example' }); ok(x.status === 403, 'cross-site POST (Origin mismatch) → 403');
x = await s.req('/api/support/complaints/' + ids.c + '/note', { method: 'POST', ...C, headers: { ...C.headers, 'Content-Type': 'text/plain' }, body: 'note=x' }); ok(x.status === 415 || x.status === 400, 'non-JSON body refused');
x = await s.req('/api/trainers/not-a-uuid', C); ok(x.status === 400, 'malformed ids → 400');
x = await s.req('/api/support/complaints/' + ids.c + '/reply', { method: 'POST', ...C, body: JSON.stringify({ body: 'a'.repeat(50000) }) }); ok(x.status === 400, 'oversized body refused');
x = await s.req('/api/clients?q=' + encodeURIComponent("'; drop table profiles; --") + '&status=%00', C); ok(x.status === 200, 'hostile search text is sanitised, no error');
for (let i = 0; i < 11; i++) await s.login('admin@example.test', 'wrong' + i); x = await s.login('admin@example.test'); ok(x.status === 429, 'login is rate-limited after repeated failures (even with the right password)');
s.done();
summary();
