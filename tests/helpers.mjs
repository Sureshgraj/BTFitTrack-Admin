import { startMock } from './mock-supabase.mjs';
import { spawn } from 'node:child_process';
export let pass = 0, fail = 0;
export const ok = (c, m) => { c ? pass++ : fail++; console.log((c ? '  ✓ ' : '  ✗ ') + m); };
export const summary = () => { console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0); };
export async function boot(mockPort, appPort, mopt) {
  const mock = await startMock(mockPort, mopt);
  const app = spawn('node', ['server.mjs'], { env: { ...process.env, PORT: appPort, SUPABASE_URL: `http://localhost:${mockPort}`, SUPABASE_ANON_KEY: 'mock-anon', ADMIN_CACHE_MS: '0' }, stdio: process.env.SHOW_SERVER ? 'inherit' : 'ignore' });
  await new Promise(r => setTimeout(r, 700));
  const base = `http://localhost:${appPort}`;
  const req = (p, o = {}) => fetch(base + p, { redirect: 'manual', ...o, headers: { 'Content-Type': 'application/json', ...(o.headers || {}) } });
  const login = (email, password = 'Passw0rd!') => req('/api/login', { method: 'POST', body: JSON.stringify({ email, password }) });
  const cookieOf = (r) => r.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
  const asAdmin = async () => { const r = await login('admin@example.test'); return { headers: { Cookie: cookieOf(r) } }; };
  const post = (p, C, body, extra = {}) => req(p, { method: 'POST', ...C, headers: { ...C.headers, ...extra }, body: JSON.stringify(body) });
  return { mock, app, req, login, cookieOf, asAdmin, post, done: () => { app.kill(); mock.close(); } };
}
