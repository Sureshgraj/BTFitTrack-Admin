// Thin fetch wrapper. A 401 from the server means the session is gone: go to /login.
export async function api(path, opts = {}) {
  const r = await fetch(path, { credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, ...opts });
  if (r.status === 401) { location.replace('/login'); throw new Error('Not signed in'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || 'Request failed'), { status: r.status });
  return j;
}
let ov, ovAt = 0;
export function overview(force) {
  if (force || !ov || Date.now() - ovAt > 15000) { ovAt = Date.now(); ov = api('/api/overview').catch(e => { ov = null; throw e; }); }
  return ov;
}
let _me; export const getMe = () => (_me ||= api('/api/me').catch(e => { _me = null; throw e; }));
