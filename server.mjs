// FitTrack Admin server (zero dependencies, Node 20+).
// - Supabase Auth login happens HERE (password never touches Supabase from the browser).
// - Every request for the dashboard (HTML, JS, API) is verified server-side: valid Supabase session AND public.is_admin().
// - Tokens live in httpOnly cookies. The browser never sees Supabase keys.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { readFileSync, existsSync } from 'node:fs';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';

const root = fileURLToPath(new URL('.', import.meta.url));
if (existsSync(join(root, '.env'))) for (const l of readFileSync(join(root, '.env'), 'utf8').split('\n')) { const m = l.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/); if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, ''); }
const { SUPABASE_URL, SUPABASE_ANON_KEY, NODE_ENV } = process.env;
const PORT = process.env.PORT || 5173;
// Safety: the admin site must only ever hold the public ANON key. If a service_role key is pasted here by mistake it would bypass every RLS rule, so refuse to run.
const keyRole = (k) => { try { return JSON.parse(Buffer.from(String(k).split('.')[1] || '', 'base64url').toString()).role || null; } catch { return null; } };
const KEY_ROLE = keyRole(SUPABASE_ANON_KEY), BAD_KEY = KEY_ROLE === 'service_role' || /^sb_secret_/.test(SUPABASE_ANON_KEY || '');
if (BAD_KEY) console.error('FATAL: SUPABASE_ANON_KEY holds a service_role / secret key. Use the public anon key only. Refusing to serve.');
const configured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY) && !BAD_KEY;
const BASE = (SUPABASE_URL || '').replace(/\/$/, '');

// ---------- Supabase helpers ----------
const sb = (path, { method = 'GET', token, body, headers = {} } = {}) => fetch(BASE + path, {
  method, headers: { apikey: SUPABASE_ANON_KEY, Authorization: 'Bearer ' + (token || SUPABASE_ANON_KEY), 'Content-Type': 'application/json', ...headers },
  body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(10000) });
const CACHE_MS = Number(process.env.ADMIN_CACHE_MS ?? 30000);
const cache = new Map(); // token hash -> { admin, exp }  (30s; limits how long a revoked admin keeps access)
const hash = (s) => createHash('sha256').update(s).digest('hex');

async function checkAdmin(token) {
  const k = hash(token), hit = cache.get(k);
  if (hit && hit.exp > Date.now()) return hit.admin;
  let admin = null;
  try {
    const u = await sb('/auth/v1/user', { token });
    if (u.ok) {
      const user = await u.json();
      const r = await sb('/rest/v1/rpc/is_admin', { method: 'POST', token, body: {} });
      if (r.ok && (await r.json()) === true) admin = { id: user.id, email: user.email };
    }
  } catch { /* network error => deny */ }
  if (cache.size > 500) cache.clear();
  cache.set(k, { admin, exp: Date.now() + CACHE_MS });
  return admin;
}

// ---------- cookies / session ----------
const parseCookies = (req) => Object.fromEntries((req.headers.cookie || '').split(/;\s*/).filter(Boolean).map(c => { const i = c.indexOf('='); return [c.slice(0, i), decodeURIComponent(c.slice(i + 1))]; }));
const isSecure = (req) => NODE_ENV === 'production' || req.headers['x-forwarded-proto'] === 'https';
function cookie(req, name, val, maxAge) { return `${name}=${encodeURIComponent(val)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${isSecure(req) ? '; Secure' : ''}`; }
const setSession = (req, res, t) => res.setHeader('Set-Cookie', [cookie(req, 'ft_at', t.access_token, Math.max(60, t.expires_in || 3600)), cookie(req, 'ft_rt', t.refresh_token, 7 * 864e2)]);
const clearSession = (req, res) => res.setHeader('Set-Cookie', [cookie(req, 'ft_at', '', 0), cookie(req, 'ft_rt', '', 0)]);

async function getAdmin(req, res) {
  if (!configured) return null;
  const c = parseCookies(req); let token = c.ft_at, admin = token ? await checkAdmin(token) : null;
  if (!admin && c.ft_rt) {
    try {
      const r = await sb('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: c.ft_rt } });
      if (r.ok) { const t = await r.json(); admin = await checkAdmin(t.access_token); if (admin) { token = t.access_token; setSession(req, res, t); } }
    } catch {}
  }
  return admin ? { ...admin, token } : null;
}

// ---------- tiny utils ----------
const json = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); };
async function readJson(req, max = 10000) { let n = 0, s = ''; for await (const ch of req) { n += ch.length; if (n > max) throw new Error('too large'); s += ch; } return s ? JSON.parse(s) : {}; }
const fails = new Map();
const limited = (ip) => (fails.get(ip) || []).filter(t => t > Date.now() - 6e5).length >= 10;
const noteFail = (ip) => fails.set(ip, [...(fails.get(ip) || []).filter(t => t > Date.now() - 6e5), Date.now()]);

// ---------- data (all queries run with the ADMIN'S OWN token, so Postgres RLS is the last line of defence) ----------
async function errKind(r) { let j = {}; try { j = await r.json(); } catch {} const m = `${j.code || ''} ${j.message || ''}`; return r.status === 404 || /PGRST20[25]|42P01|does not exist|schema cache/i.test(m) ? 'missing' : (r.status === 401 || r.status === 403 || j.code === '42501') ? 'forbidden' : 'error'; }
async function count(token, table, filter = '') {
  try { const r = await sb(`/rest/v1/${table}?select=*${filter}`, { token, headers: { Prefer: 'count=exact', Range: '0-0' } });
    if (!r.ok) return { value: null, error: await errKind(r) };
    return { value: Number((r.headers.get('content-range') || '').split('/')[1]) || 0 }; } catch { return { value: null, error: 'error' }; }
}
async function rows(token, table, select, { filter = '', order = 'created_at.desc', limit = 5, from = 0, embedFallback } = {}) {
  const q = (sel) => sb(`/rest/v1/${table}?select=${encodeURIComponent(sel)}${filter}&order=${order}`, { token, headers: { Prefer: 'count=exact', Range: `${from}-${from + limit - 1}` } });
  try {
    let r = await q(select);
    if (!r.ok && embedFallback) r = await q(embedFallback);
    if (!r.ok) return { rows: null, error: await errKind(r) };
    return { rows: await r.json(), total: Number((r.headers.get('content-range') || '').split('/')[1]) || 0 };
  } catch { return { rows: null, error: 'error' }; }
}
async function overview(token) {
  const [tt, tv, tp, cl, po, pr, reg, app, rep] = await Promise.all([
    count(token, 'trainer_profiles'), count(token, 'trainer_profiles', '&status=eq.verified'), count(token, 'trainer_profiles', '&status=eq.pending'),
    count(token, 'profiles', '&role=eq.client'), count(token, 'posts'), count(token, 'reports', '&status=eq.pending'),
    rows(token, 'profiles', 'id,full_name,email,role,created_at'),
    rows(token, 'trainer_profiles', 'user_id,speciality,city,created_at,profiles(full_name,email)', { filter: '&status=eq.pending', embedFallback: 'user_id,speciality,city,created_at' }),
    rows(token, 'reports', 'id,target_type,reason,created_at', { filter: '&status=eq.pending' }),
  ]);
  return { stats: { trainers: tt, verified: tv, pending: tp, clients: cl, posts: po, reports: pr, complaints: await count(token, 'admin_complaint_overview', '&admin_unread=eq.true') }, activity: { registrations: reg, applications: app, reports: rep } };
}
const LISTS = {
  community: { table: 'posts', select: 'id,content,status,created_at,profiles(full_name,email)', fallback: 'id,content,status,created_at', filter: 'status' },
  reports: { table: 'reports', select: 'id,target_type,reason,status,created_at', filter: 'status' },
  notifications: { table: 'admin_notifications', select: 'id,title,body,read,created_at' },
};


// ---------- Phase 3: trainer management ----------
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TABS = { pending: '&status=in.(pending,resubmission_requested)', verified: '&status=eq.verified', rejected: '&status=eq.rejected', suspended: '&status=eq.suspended' };
const ACTIONS = new Set(['approve', 'reject', 'request_resubmission', 'suspend', 'reactivate', 'activate']);
const CERT_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);
async function trainerList(token, tab, qRaw, page) {
  const size = 20, q = String(qRaw || '').replace(/[^\w@.\- ]/g, '').trim().slice(0, 50);
  const counts = {}; await Promise.all(['all', ...Object.keys(TABS)].map(async (k) => { counts[k] = (await count(token, 'trainer_profiles', TABS[k] || '')).value; }));
  let filter = TABS[tab] || '';
  if (q) {
    const enc = encodeURIComponent, pat = `*${q}*`;
    const [a, b] = await Promise.all([
      rows(token, 'profiles', 'id', { filter: `&role=eq.trainer&or=${enc(`(full_name.ilike.${pat},email.ilike.${pat})`)}`, limit: 500, order: 'id.asc' }),
      rows(token, 'trainer_profiles', 'user_id', { filter: `&or=${enc(`(speciality.ilike.${pat},city.ilike.${pat})`)}`, limit: 500, order: 'user_id.asc' })]);
    const ids = [...new Set([...(a.rows || []).map(r => r.id), ...(b.rows || []).map(r => r.user_id)])].filter(i => UUID.test(i));
    if (!ids.length) return { rows: [], total: 0, counts, page, size };
    filter += `&user_id=in.(${ids.join(',')})`;
  }
  const r = await rows(token, 'trainer_profiles', 'user_id,speciality,city,status,is_active,created_at,profiles(full_name,email)', { filter, limit: size, from: (page - 1) * size, embedFallback: 'user_id,speciality,city,status,is_active,created_at' });
  if (r.rows?.length) {   // client counts (Phase 4 view; silently absent until phase4_clients.sql is run)
    const cc = await rows(token, 'admin_trainer_overview', 'user_id,client_count', { filter: `&user_id=in.(${r.rows.map(x => x.user_id).filter(i => UUID.test(i)).join(',')})`, limit: size, order: 'user_id.asc' });
    const m = new Map((cc.rows || []).map(x => [x.user_id, x.client_count]));
    for (const x of r.rows) x.client_count = m.has(x.user_id) ? m.get(x.user_id) : null;
  }
  return { ...r, counts, page, size };
}
async function trainerDetail(token, id) {
  const [tp, certs, events] = await Promise.all([
    rows(token, 'trainer_profiles', '*,profiles(full_name,email,created_at)', { filter: `&user_id=eq.${id}`, limit: 1, embedFallback: '*' }),
    rows(token, 'trainer_certificates', 'id,title,issuer,file_name,mime_type,size_bytes,uploaded_at', { filter: `&trainer_id=eq.${id}`, order: 'uploaded_at.desc', limit: 100 }),
    rows(token, 'trainer_verification_events', 'id,admin_email,action,from_status,to_status,note,created_at', { filter: `&trainer_id=eq.${id}`, limit: 100 })]);
  const links = await rows(token, 'client_trainer_links', 'id,client_id,started_at,ended_at,ended_reason', { filter: `&trainer_id=eq.${id}`, order: 'started_at.desc', limit: 200 });
  if (links.rows) { const m = await profileMap(token, links.rows.map(l => l.client_id)); links.rows = links.rows.map(l => ({ ...l, client: m.get(l.client_id) || null })); }
  return { trainer: tp.rows?.[0] || null, trainerError: tp.error, certificates: certs, events, clients: links };
}
async function rpcError(r, ctx = 'trainer') {
  let j = {}; try { j = await r.json(); } catch {}
  const m = `${j.message || ''} ${j.code || ''}`;
  if (/PGRST202|could not find the function/i.test(m) || r.status === 404) return [501, 'The database changes for this feature are not installed. Run the latest SQL file from supabase/ (phase3_trainers.sql, phase4_clients.sql, phase5_community.sql, phase6_support.sql, phase7_analytics.sql).'];
  if (/client_not_found|trainer_not_found/.test(m)) return [404, /trainer_not_found/.test(m) ? 'Trainer not found.' : 'Client not found.'];
  if (/client_not_active/.test(m)) return [409, 'Only active clients can be assigned to a trainer. Activate the client first.'];
  if (/trainer_not_verified/.test(m)) return [409, 'That trainer is not verified or is suspended. Choose an approved trainer.'];
  if (/trainer_not_active/.test(m)) return [409, 'That trainer is approved but not activated yet. Activate the trainer first.'];
  if (/already_linked/.test(m)) return [409, 'This client is already assigned to that trainer.'];
  if (/not_linked/.test(m)) return [409, 'This client has no trainer assigned.'];
  if (/self_action/.test(m)) return [403, 'You cannot change your own account here.'];
  if (/23505|duplicate key|one_active_trainer/.test(m)) return [409, 'Another admin just changed this client. Refresh and try again.'];
  if (/self_review/.test(m)) return [403, 'You cannot review your own trainer profile.'];
  if (/not_admin|42501/.test(m) || r.status === 401 || r.status === 403) return [403, 'Permission denied.'];
  if (/note_required/.test(m)) return [400, 'A note is required for this action.'];
  if (/note_too_long/.test(m)) return [400, 'The note is too long (max 1000 characters).'];
  const t = m.match(/invalid_transition:(\w+)/); if (t) return [409, `That action is not allowed while this ${ctx} is "${t[1].replace(/_/g, ' ')}". Refresh the page.`];
  const COMM = { content_not_found: [404, 'That content no longer exists.'], member_not_found: [404, 'Community member not found.'], report_not_found: [404, 'Report not found.'], group_not_found: [404, 'Group not found.'],
    report_closed: [409, 'This report is already closed.'], not_applicable: [409, 'That action does not apply to this kind of report.'], no_target_user: [409, 'This report has no member to act on.'],
    name_taken: [409, 'A group with that name already exists.'], name_invalid: [400, 'Group names must be 2 to 60 characters.'], description_too_long: [400, 'The description is too long (max 500 characters).'],
    already_member: [409, 'That member is already in the group.'], not_member: [409, 'That member is not in the group.'], member_not_eligible: [409, 'Only active clients with community access can be added to a group.'], invalid_action: [400, 'Unknown action.'] };
  const SUP = { complaint_not_found: [404, 'That request no longer exists.'], complaint_closed: [409, 'This request is closed, so it cannot be changed or answered.'], body_required: [400, 'Write a reply first.'], body_too_long: [400, 'The reply is too long (max 4000 characters).'],
    announcement_not_found: [404, 'Announcement not found.'], not_cancellable: [409, 'Only scheduled announcements that have not been sent yet can be cancelled.'], title_invalid: [400, 'The title must be 2 to 120 characters.'], message_invalid: [400, 'The message must be 1 to 2000 characters.'],
    no_recipients: [400, 'There is nobody to send this to. Choose at least one active user.'], recipient_invalid: [400, 'Only active clients and trainers can be selected as recipients.'], too_many_recipients: [400, 'Select at most 200 users, or send to all clients / all trainers.'], schedule_invalid: [400, 'Choose a send time within the next year.'] };
  for (const k in SUP) if (m.includes(k)) return SUP[k];
  for (const k in COMM) if (m.includes(k)) return COMM[k];
  if (/not_found|P0002/.test(m)) return [404, 'Trainer not found.'];
  return [500, 'The action failed.'];
}
async function sendCertificate(res, token, id, download) {
  const r = await rows(token, 'trainer_certificates', 'storage_path,file_name,mime_type', { filter: `&id=eq.${id}`, limit: 1, order: 'uploaded_at.desc' });
  const c = r.rows?.[0]; if (!c) return json(res, 404, { error: 'Certificate not found' });
  const sp = String(c.storage_path || ''); if (!sp || sp.startsWith('/') || sp.includes('..') || sp.includes('\\') || sp.includes('//')) return json(res, 400, { error: 'Bad file path' });
  let up; try { up = await fetch(`${BASE}/storage/v1/object/authenticated/trainer-certificates/${sp.split('/').map(encodeURIComponent).join('/')}`, { headers: { apikey: SUPABASE_ANON_KEY, Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(20000) }); } catch { return json(res, 502, { error: 'Storage unavailable' }); }
  if (!up.ok) return json(res, 404, { error: 'File not found in storage' });
  if (Number(up.headers.get('content-length')) > 10.5e6) return json(res, 413, { error: 'File too large' });
  const type = (up.headers.get('content-type') || '').split(';')[0].trim().toLowerCase(), safe = CERT_TYPES.has(type), name = String(c.file_name || 'certificate').replace(/[^\w.\- ]/g, '_').slice(0, 80);
  const h = { 'Content-Type': safe ? type : 'application/octet-stream', 'Content-Disposition': `${download || !safe ? 'attachment' : 'inline'}; filename="${name}"`, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': type === 'application/pdf' ? "frame-ancestors 'self'" : "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'self'" };
  res.writeHead(200, h); Readable.fromWeb(up.body).pipe(res);
}


// ---------- Phase 4: clients, linking, audit ----------
const CLIENT_STATUS = new Set(['active', 'suspended', 'deactivated']);
const CLIENT_ACTIONS = new Set(['activate', 'suspend', 'deactivate']);
async function profileMap(token, ids) {
  const u = [...new Set(ids.filter(i => UUID.test(i)))]; if (!u.length) return new Map();
  const r = await rows(token, 'profiles', 'id,full_name,email,account_status,role', { filter: `&id=in.(${u.join(',')})`, limit: 500, order: 'id.asc' });
  return new Map((r.rows || []).map(x => [x.id, x]));
}
async function clientList(token, p) {
  const size = 20, q = String(p.q || '').replace(/[^\w@.\- ]/g, '').trim().slice(0, 50);
  const counts = {}; await Promise.all(['all', ...CLIENT_STATUS].map(async (k) => { counts[k] = (await count(token, 'admin_client_overview', k === 'all' ? '' : `&account_status=eq.${k}`)).value; }));
  let filter = '';
  if (CLIENT_STATUS.has(p.status)) filter += `&account_status=eq.${p.status}`;
  if (p.trainer === 'unassigned') filter += '&trainer_id=is.null'; else if (UUID.test(p.trainer || '')) filter += `&trainer_id=eq.${p.trainer}`;
  if (q) filter += `&or=${encodeURIComponent(`(full_name.ilike.*${q}*,email.ilike.*${q}*)`)}`;
  const r = await rows(token, 'admin_client_overview', 'id,full_name,email,created_at,account_status,trainer_id,trainer_name,trainer_email', { filter, limit: size, from: (p.page - 1) * size });
  return { ...r, counts, page: p.page, size };
}
async function clientDetail(token, id) {
  const [cp, links, audit] = await Promise.all([
    rows(token, 'profiles', 'id,full_name,email,role,created_at,account_status', { filter: `&id=eq.${id}&role=eq.client`, limit: 1 }),
    rows(token, 'client_trainer_links', 'id,trainer_id,started_at,assigned_by_email,note,ended_at,ended_by_email,ended_reason', { filter: `&client_id=eq.${id}`, order: 'started_at.desc', limit: 200 }),
    rows(token, 'admin_audit_log', 'id,admin_email,action,details,note,created_at', { filter: `&target_id=eq.${id}`, limit: 100 })]);
  if (links.rows) { const m = await profileMap(token, links.rows.map(l => l.trainer_id)); links.rows = links.rows.map(l => ({ ...l, trainer: m.get(l.trainer_id) || null })); }
  const current = links.rows?.find(l => !l.ended_at) || null;
  if (current) { const t = await rows(token, 'trainer_profiles', 'user_id,status,is_active,speciality', { filter: `&user_id=eq.${current.trainer_id}`, limit: 1 }); current.trainer_profile = t.rows?.[0] || null; }
  return { client: cp.rows?.[0] || null, clientError: cp.error, links, current, audit };
}
async function callRpc(res, token, fn, args, ctx) {
  const r = await sb(`/rest/v1/rpc/${fn}`, { method: 'POST', token, body: args });
  if (!r.ok) { const [code, error] = await rpcError(r, ctx); return json(res, code, { error }); }
  return json(res, 200, { ok: true, ...(await r.json()) });
}
const noteOf = (b) => (b.note == null ? null : typeof b.note === 'string' && b.note.length <= 1000 ? b.note : false);


// ---------- Phase 5: community management ----------
const POST_STATUS = new Set(['published', 'flagged', 'removed']), MEMBER_STATUS = new Set(['active', 'suspended', 'blocked']), REPORT_STATUS = new Set(['pending', 'reviewing', 'resolved', 'dismissed']);
const REPORT_TYPES = new Set(['post', 'comment', 'user']), DECISIONS = new Set(['review', 'dismiss', 'remove_content', 'warn_user', 'suspend_user', 'block_user']), MEMBER_ACTIONS = new Set(['warn', 'suspend', 'block', 'reactivate']);
const HISTORY = { content: '(action.like.post_*,action.like.comment_*)', users: '(action.like.user_*)', reports: '(action.like.report_*)', groups: '(action.like.group_*,action.like.member_*)' };
const IMG_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const cq = (s) => String(s || '').replace(/[^\w@.\- ]/g, '').trim().slice(0, 50);
const orIlike = (q, cols) => (q ? `&or=${encodeURIComponent('(' + cols.map(c => `${c}.ilike.*${q}*`).join(',') + ')')}` : '');
async function tabCounts(token, view, col, values, base = '') {
  const out = {}; await Promise.all(['all', ...values].map(async (v) => { out[v] = (await count(token, view, base + (v === 'all' ? '' : `&${col}=eq.${v}`))).value; })); return out;
}
async function communityOverview(token) {
  const [members, active, posts, comments, open, removed, groups, rp, rr, rm, rl] = await Promise.all([
    count(token, 'admin_member_overview'), count(token, 'admin_member_overview', '&community_status=eq.active'), count(token, 'admin_post_overview', '&status=neq.removed'),
    count(token, 'admin_comment_overview', '&status=neq.removed'), count(token, 'admin_report_overview', '&status=in.(pending,reviewing)'), count(token, 'admin_post_overview', '&status=eq.removed'),
    count(token, 'admin_group_overview'),
    rows(token, 'admin_post_overview', 'id,content,status,created_at,author_name,author_email,open_reports'), rows(token, 'admin_report_overview', 'id,target_type,reason,status,created_at,reporter_name,reporter_email', { filter: '&status=in.(pending,reviewing)' }),
    rows(token, 'admin_member_overview', 'id,full_name,email,created_at,community_status'), rows(token, 'moderation_log', 'id,action,admin_email,target_label,note,created_at')]);
  return { stats: { members, active, posts, comments, openReports: open, removed, groups }, recent: { posts: rp, reports: rr, members: rm, moderation: rl } };
}
async function postList(token, p) {
  const size = 20, q = cq(p.q); let base = orIlike(q, ['content', 'author_name', 'author_email']);
  if (p.group === 'none') base += '&group_id=is.null'; else if (UUID.test(p.group || '')) base += `&group_id=eq.${p.group}`;
  const counts = await tabCounts(token, 'admin_post_overview', 'status', [...POST_STATUS], base); counts.reported = (await count(token, 'admin_post_overview', base + '&open_reports=gt.0')).value;
  const filter = base + (p.status === 'reported' ? '&open_reports=gt.0' : POST_STATUS.has(p.status) ? `&status=eq.${p.status}` : '');
  const r = await rows(token, 'admin_post_overview', 'id,content,status,created_at,author_id,author_name,author_email,group_id,group_name,like_count,comment_count,image_count,open_reports', { filter, limit: size, from: (p.page - 1) * size });
  return { ...r, counts, page: p.page, size };
}
async function postDetail(token, id) {
  const [po, imgs, cms, likes, reps, hist] = await Promise.all([
    rows(token, 'admin_post_overview', '*', { filter: `&id=eq.${id}`, limit: 1 }), rows(token, 'post_images', 'id,mime_type,created_at', { filter: `&post_id=eq.${id}`, order: 'created_at.asc', limit: 10 }),
    rows(token, 'admin_comment_overview', '*', { filter: `&post_id=eq.${id}`, order: 'created_at.asc', limit: 200 }), rows(token, 'post_likes', 'user_id,created_at', { filter: `&post_id=eq.${id}`, limit: 100 }),
    rows(token, 'admin_report_overview', '*', { filter: `&target_type=eq.post&target_id=eq.${id}`, limit: 100 }), rows(token, 'moderation_log', 'id,action,admin_email,note,content_snapshot,created_at', { filter: `&target_id=eq.${id}`, limit: 100 })]);
  if (likes.rows) { const m = await profileMap(token, likes.rows.map(l => l.user_id)); likes.rows = likes.rows.map(l => ({ ...l, user: m.get(l.user_id) ? { full_name: m.get(l.user_id).full_name, email: m.get(l.user_id).email } : null })); }
  return { post: po.rows?.[0] || null, postError: po.error, images: imgs, comments: cms, likes, reports: reps, history: hist };
}
async function memberList(token, p) {
  const size = 20, q = cq(p.q), base = orIlike(q, ['full_name', 'email']);
  const counts = await tabCounts(token, 'admin_member_overview', 'community_status', [...MEMBER_STATUS], base); counts.reported = (await count(token, 'admin_member_overview', base + '&open_report_count=gt.0')).value;
  const filter = base + (p.status === 'reported' ? '&open_report_count=gt.0' : MEMBER_STATUS.has(p.status) ? `&community_status=eq.${p.status}` : '');
  const r = await rows(token, 'admin_member_overview', 'id,full_name,email,created_at,account_status,community_status,post_count,comment_count,report_count,open_report_count,warning_count', { filter, limit: size, from: (p.page - 1) * size });
  return { ...r, counts, page: p.page, size };
}
async function memberDetail(token, id) {
  const [mb, posts, reps, hist, gm] = await Promise.all([
    rows(token, 'admin_member_overview', '*', { filter: `&id=eq.${id}`, limit: 1 }), rows(token, 'admin_post_overview', 'id,content,status,created_at,like_count,comment_count,open_reports', { filter: `&author_id=eq.${id}`, limit: 20 }),
    rows(token, 'admin_report_overview', '*', { filter: `&target_user_id=eq.${id}`, limit: 100 }), rows(token, 'moderation_log', 'id,action,admin_email,note,details,content_snapshot,created_at', { filter: `&target_user_id=eq.${id}`, limit: 100 }),
    rows(token, 'group_members', 'group_id,joined_at', { filter: `&user_id=eq.${id}`, limit: 100, order: 'joined_at.desc' })]);
  if (gm.rows?.length) { const g = await rows(token, 'admin_group_overview', 'id,name', { filter: `&id=in.(${gm.rows.map(x => x.group_id).filter(i => UUID.test(i)).join(',')})`, limit: 100, order: 'name.asc' }); const m = new Map((g.rows || []).map(x => [x.id, x.name])); gm.rows = gm.rows.map(x => ({ ...x, name: m.get(x.group_id) || null })); }
  return { member: mb.rows?.[0] || null, memberError: mb.error, posts, reports: reps, history: hist, groups: gm };
}
async function reportList(token, p) {
  const size = 20, base = REPORT_TYPES.has(p.type) ? `&target_type=eq.${p.type}` : '';
  const counts = await tabCounts(token, 'admin_report_overview', 'status', [...REPORT_STATUS], base);
  const r = await rows(token, 'admin_report_overview', 'id,target_type,target_id,reason,status,created_at,reporter_name,reporter_email,target_user_id,target_user_name,target_user_email,target_content,action_taken', { filter: base + (REPORT_STATUS.has(p.status) ? `&status=eq.${p.status}` : ''), limit: size, from: (p.page - 1) * size });
  return { ...r, counts, page: p.page, size };
}
async function reportDetail(token, id) {
  const [rp, hist] = await Promise.all([rows(token, 'admin_report_overview', '*', { filter: `&id=eq.${id}`, limit: 1 }), rows(token, 'moderation_log', 'id,action,admin_email,note,details,created_at', { filter: `&report_id=eq.${id}`, limit: 50 })]);
  const report = rp.rows?.[0] || null; let others = null;
  if (report) others = await rows(token, 'admin_report_overview', 'id,reason,status,created_at,reporter_name,reporter_email', { filter: `&target_type=eq.${report.target_type}&target_id=eq.${report.target_id}&id=neq.${id}`, limit: 50 });
  return { report, reportError: rp.error, others, history: hist };
}
async function groupDetail(token, id) {
  const [g, mem] = await Promise.all([rows(token, 'admin_group_overview', '*', { filter: `&id=eq.${id}`, limit: 1 }), rows(token, 'group_members', 'user_id,joined_at', { filter: `&group_id=eq.${id}`, order: 'joined_at.desc', limit: 500 })]);
  if (mem.rows) { const m = await profileMap(token, mem.rows.map(x => x.user_id)); mem.rows = mem.rows.map(x => ({ ...x, member: m.get(x.user_id) ? { full_name: m.get(x.user_id).full_name, email: m.get(x.user_id).email, account_status: m.get(x.user_id).account_status } : null })); }
  return { group: g.rows?.[0] || null, groupError: g.error, members: mem };
}
async function sendCommunityImage(res, token, id) {
  const r = await rows(token, 'post_images', 'storage_path', { filter: `&id=eq.${id}`, limit: 1, order: 'created_at.desc' }), sp = String(r.rows?.[0]?.storage_path || '');
  if (!r.rows?.[0]) return json(res, 404, { error: 'Image not found' });
  if (!sp || sp.startsWith('/') || sp.includes('..') || sp.includes('\\') || sp.includes('//')) return json(res, 400, { error: 'Bad file path' });
  let up; try { up = await fetch(`${BASE}/storage/v1/object/authenticated/community-media/${sp.split('/').map(encodeURIComponent).join('/')}`, { headers: { apikey: SUPABASE_ANON_KEY, Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(15000) }); } catch { return json(res, 502, { error: 'Storage unreachable' }); }
  if (!up.ok) return json(res, 404, { error: 'File not found in storage' });
  if (Number(up.headers.get('content-length')) > 10.5e6) return json(res, 413, { error: 'File too large' });
  const type = (up.headers.get('content-type') || '').split(';')[0].trim().toLowerCase(), safe = IMG_TYPES.has(type);
  res.writeHead(200, { 'Content-Type': safe ? type : 'application/octet-stream', 'Content-Disposition': safe ? 'inline' : 'attachment; filename="file"', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox" });
  Readable.fromWeb(up.body).pipe(res);
}
async function community(req, res, url, path, admin) {
  const g = (k) => url.searchParams.get(k) || '', page = Math.max(1, parseInt(g('page')) || 1), t = admin.token;
  const m = path.match(/^\/api\/community\/(\w+)(?:\/([^/]+))?(?:\/([^/]+))?$/); if (!m) return json(res, 404, { error: 'Not found' });
  const [, area, id, sub] = m, one = (d, err) => (d ? json(res, 200, d) : json(res, err === 'missing' ? 501 : 404, { error: err === 'missing' ? 'The database changes for this feature are not installed. Run supabase/phase5_community.sql.' : 'Not found' }));
  if (id && !UUID.test(id) && !(area === 'groups' && id === 'new' && req.method === 'POST')) return json(res, 400, { error: 'Bad id' });
  if (req.method === 'GET') {
    if (area === 'overview' && !id) return json(res, 200, await communityOverview(t));
    if (area === 'posts' && !id) return json(res, 200, await postList(t, { status: g('status'), group: g('group'), q: g('q'), page }));
    if (area === 'posts' && id && !sub) { const d = await postDetail(t, id); return one(d.post && d, d.postError); }
    if (area === 'members' && !id) return json(res, 200, await memberList(t, { status: g('status'), q: g('q'), page }));
    if (area === 'members' && id && !sub) { const d = await memberDetail(t, id); return one(d.member && d, d.memberError); }
    if (area === 'reports' && !id) return json(res, 200, await reportList(t, { status: g('status'), type: g('type'), page }));
    if (area === 'reports' && id && !sub) { const d = await reportDetail(t, id); return one(d.report && d, d.reportError); }
    if (area === 'groups' && !id) return json(res, 200, await rows(t, 'admin_group_overview', 'id,name,description,created_at,member_count,post_count', { order: 'name.asc', limit: 200 }));
    if (area === 'groups' && id && !sub) { const d = await groupDetail(t, id); return one(d.group && d, d.groupError); }
    if (area === 'groups' && id && sub === 'candidates') {
      const q = cq(g('q')), cur = await rows(t, 'group_members', 'user_id', { filter: `&group_id=eq.${id}`, limit: 1000, order: 'user_id.asc' }), have = new Set((cur.rows || []).map(x => x.user_id));
      const r = await rows(t, 'admin_member_overview', 'id,full_name,email,account_status,community_status', { filter: '&account_status=eq.active&community_status=eq.active' + orIlike(q, ['full_name', 'email']), limit: 50, order: 'full_name.asc' });
      return json(res, 200, { rows: (r.rows || []).filter(x => !have.has(x.id)).slice(0, 15), error: r.error });
    }
    if (area === 'history' && !id) {
      const ty = g('type'), r = await rows(t, 'moderation_log', 'id,action,target_type,target_id,target_user_id,target_label,content_snapshot,report_id,details,note,admin_email,created_at', { filter: HISTORY[ty] ? `&or=${encodeURIComponent(HISTORY[ty])}` : '', limit: 25, from: (page - 1) * 25 });
      return json(res, 200, { ...r, page, size: 25 });
    }
    if (area === 'images' && id) return sendCommunityImage(res, t, id);
    return json(res, 404, { error: 'Not found' });
  }
  if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
  if (!/^application\/json/.test(req.headers['content-type'] || '')) return json(res, 415, { error: 'JSON only' });
  let b; try { b = await readJson(req); } catch { return json(res, 400, { error: 'Invalid request.' }); }
  const note = noteOf(b); if (note === false) return json(res, 400, { error: 'The note is too long (max 1000 characters).' });
  if ((area === 'posts' || area === 'comments') && id && (sub === 'remove' || sub === 'restore')) return callRpc(res, t, 'admin_moderate_content', { p_type: area === 'posts' ? 'post' : 'comment', p_id: id, p_action: sub, p_note: note }, 'item');
  if (area === 'members' && id && sub === 'action') {
    if (!MEMBER_ACTIONS.has(b.action)) return json(res, 400, { error: 'Unknown action.' });
    if (id.toLowerCase() === admin.id) return json(res, 403, { error: 'You cannot change your own account here.' });
    return callRpc(res, t, 'admin_member_action', { p_user_id: id, p_action: b.action, p_note: note, p_report_id: null }, 'member');
  }
  if (area === 'reports' && id && sub === 'resolve') { if (!DECISIONS.has(b.decision)) return json(res, 400, { error: 'Unknown decision.' }); return callRpc(res, t, 'admin_resolve_report', { p_report_id: id, p_decision: b.decision, p_note: note }, 'report'); }
  const txt = (v, max) => (typeof v === 'string' && v.length <= max ? v : v == null ? '' : false);
  if (area === 'groups' && !sub && (id === 'new' || id)) {
    const name = txt(b.name, 60), desc = txt(b.description, 500);
    if (name === false || desc === false) return json(res, 400, { error: 'The name or description is too long.' });
    return callRpc(res, t, 'admin_group_save', { p_id: id === 'new' ? null : id, p_name: name, p_description: desc || null }, 'group');
  }
  if (area === 'groups' && id && sub === 'delete') return callRpc(res, t, 'admin_group_delete', { p_id: id, p_note: note }, 'group');
  if (area === 'groups' && id && sub === 'members') {
    if (typeof b.user_id !== 'string' || !UUID.test(b.user_id) || !['add', 'remove'].includes(b.action)) return json(res, 400, { error: 'Choose a member.' });
    return callRpc(res, t, 'admin_group_member', { p_group_id: id, p_user_id: b.user_id, p_action: b.action }, 'group');
  }
  return json(res, 404, { error: 'Not found' });
}

// ---------- Phase 6: complaints (support requests) and notifications ----------
const C_STATUS = new Set(['open', 'in_progress', 'resolved', 'closed']), C_CAT = new Set(['account', 'technical', 'workout', 'trainer', 'community', 'other']), C_PRI = new Set(['low', 'normal', 'high', 'urgent']), C_ROLE = new Set(['client', 'trainer']);
const A_KIND = new Set(['announcement', 'important', 'update']), A_AUD = new Set(['all_clients', 'all_trainers', 'selected']), A_STATE = new Set(['scheduled', 'sent', 'cancelled']);
const C_SELECT = 'id,user_id,user_name,user_email,user_role,category,subject,description,priority,status,admin_unread,created_at,updated_at,reply_count,last_reply_at,awaiting_admin';
const complaintFilter = (p) => (C_ROLE.has(p.role) ? `&user_role=eq.${p.role}` : '') + (C_CAT.has(p.category) ? `&category=eq.${p.category}` : '') + (C_PRI.has(p.priority) ? `&priority=eq.${p.priority}` : '')
  + (p.unread === '1' ? '&admin_unread=eq.true' : '') + orIlike(cq(p.q), ['subject', 'user_name', 'user_email']);
async function supportOverview(token) {
  const V = 'admin_complaint_overview', [total, pending, resolved, unread, urgent, awaiting, latest] = await Promise.all([count(token, V), count(token, V, '&status=in.(open,in_progress)'), count(token, V, '&status=eq.resolved'),
    count(token, V, '&admin_unread=eq.true'), count(token, V, '&priority=eq.urgent&status=in.(open,in_progress)'), count(token, V, '&awaiting_admin=eq.true&status=in.(open,in_progress)'),
    rows(token, V, 'id,user_name,user_email,user_role,category,subject,priority,status,admin_unread,created_at', { limit: 6 })]);
  const [open, prog, closed] = await Promise.all([count(token, V, '&status=eq.open'), count(token, V, '&status=eq.in_progress'), count(token, V, '&status=eq.closed')]);
  return { stats: { total, pending, resolved, closed, unread, urgent, awaiting, open, in_progress: prog }, latest };
}
async function complaintList(token, p) {
  const size = 20, base = complaintFilter(p), counts = await tabCounts(token, 'admin_complaint_overview', 'status', [...C_STATUS], base);
  const r = await rows(token, 'admin_complaint_overview', C_SELECT, { filter: base + (C_STATUS.has(p.status) ? `&status=eq.${p.status}` : ''), limit: size, from: (p.page - 1) * size });
  return { ...r, counts, page: p.page, size };
}
async function complaintDetail(token, id) {
  const [c, rep, hist] = await Promise.all([rows(token, 'admin_complaint_overview', '*', { filter: `&id=eq.${id}`, limit: 1 }),
    rows(token, 'support_replies', 'id,author_kind,author_email,body,is_note,created_at', { filter: `&complaint_id=eq.${id}`, order: 'created_at.asc', limit: 200 }),
    rows(token, 'support_history', 'id,event,actor_email,actor_kind,details,note,created_at', { filter: `&complaint_id=eq.${id}`, order: 'created_at.asc', limit: 200 })]);
  return { complaint: c.rows?.[0] || null, complaintError: c.error, replies: rep, history: hist };
}
async function announcementList(token, p) {
  const size = 20, counts = await tabCounts(token, 'admin_announcement_overview', 'state', [...A_STATE]);
  const r = await rows(token, 'admin_announcement_overview', 'id,title,message,kind,audience,state,scheduled_for,recipient_count,created_by_email,created_at,sent_count,delivered_count,read_count', { filter: A_STATE.has(p.state) ? `&state=eq.${p.state}` : '', limit: size, from: (p.page - 1) * size });
  return { ...r, counts, page: p.page, size };
}
async function announcementDetail(token, id) {
  const [a, rec] = await Promise.all([rows(token, 'admin_announcement_overview', '*', { filter: `&id=eq.${id}`, limit: 1 }),
    rows(token, 'user_notifications', 'id,user_id,deliver_at,delivered_at,read_at,profiles(full_name,email,role)', { filter: `&announcement_id=eq.${id}`, order: 'deliver_at.desc', limit: 100, embedFallback: 'id,user_id,deliver_at,delivered_at,read_at' })]);
  return { announcement: a.rows?.[0] || null, announcementError: a.error, recipients: rec };
}
async function rpcVoid(res, token, fn, args) {
  const r = await sb(`/rest/v1/rpc/${fn}`, { method: 'POST', token, body: args });
  if (!r.ok) { const [code, error] = await rpcError(r, 'request'); return json(res, code, { error }); }
  return json(res, 200, { ok: true });
}
async function support(req, res, url, path, admin) {
  const g = (k) => url.searchParams.get(k) || '', page = Math.max(1, parseInt(g('page')) || 1), t = admin.token;
  const m = path.match(/^\/api\/(support|notifications)\/(\w+)(?:\/([^/]+))?(?:\/([^/]+))?$/); if (!m) return json(res, 404, { error: 'Not found' });
  const [, mod, area, id, sub] = m, one = (d, err) => (d ? json(res, 200, d) : json(res, err === 'missing' ? 501 : 404, { error: err === 'missing' ? 'The database changes for this feature are not installed. Run supabase/phase6_support.sql.' : 'Not found' }));
  if (id && !UUID.test(id)) return json(res, 400, { error: 'Bad id' });
  if (req.method === 'GET') {
    if (mod === 'support' && area === 'overview' && !id) return json(res, 200, await supportOverview(t));
    if (mod === 'support' && area === 'complaints' && !id) return json(res, 200, await complaintList(t, { status: g('status'), role: g('role'), category: g('category'), priority: g('priority'), unread: g('unread'), q: g('q'), page }));
    if (mod === 'support' && area === 'complaints' && id && !sub) { const d = await complaintDetail(t, id); return one(d.complaint && d, d.complaintError); }
    if (mod === 'notifications' && area === 'announcements' && !id) return json(res, 200, await announcementList(t, { state: g('state'), page }));
    if (mod === 'notifications' && area === 'announcements' && id && !sub) { const d = await announcementDetail(t, id); return one(d.announcement && d, d.announcementError); }
    if (mod === 'notifications' && area === 'recipients' && !id) {
      const q = cq(g('q')), role = g('role');
      return json(res, 200, await rows(t, 'profiles', 'id,full_name,email,role', { filter: '&account_status=eq.active' + (C_ROLE.has(role) ? `&role=eq.${role}` : '') + orIlike(q, ['full_name', 'email']), limit: 15, order: 'full_name.asc' }));
    }
    return json(res, 404, { error: 'Not found' });
  }
  if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
  if (!/^application\/json/.test(req.headers['content-type'] || '')) return json(res, 415, { error: 'JSON only' });
  let b; try { b = await readJson(req, 30000); } catch { return json(res, 400, { error: 'Invalid request.' }); }
  const note = noteOf(b); if (note === false) return json(res, 400, { error: 'The note is too long (max 1000 characters).' });
  if (mod === 'support' && area === 'complaints' && id) {
    if (sub === 'read') return rpcVoid(res, t, 'admin_complaint_mark_read', { p_id: id });
    if (sub === 'reply') { if (typeof b.body !== 'string' || !b.body.trim()) return json(res, 400, { error: 'Write a reply first.' }); if (b.body.length > 4000) return json(res, 400, { error: 'The reply is too long (max 4000 characters).' }); return callRpc(res, t, 'admin_complaint_reply', { p_id: id, p_body: b.body }, 'request'); }
    if (sub === 'status') { if (!C_STATUS.has(b.status)) return json(res, 400, { error: 'Unknown status.' }); return callRpc(res, t, 'admin_complaint_status', { p_id: id, p_status: b.status, p_note: note }, 'request'); }
    if (sub === 'priority') { if (!C_PRI.has(b.priority)) return json(res, 400, { error: 'Unknown priority.' }); return callRpc(res, t, 'admin_complaint_priority', { p_id: id, p_priority: b.priority, p_note: note }, 'request'); }
    if (sub === 'note') { if (!note) return json(res, 400, { error: 'Write a note first.' }); return callRpc(res, t, 'admin_complaint_note', { p_id: id, p_note: note }, 'request'); }
  }
  if (mod === 'notifications' && area === 'announcements') {
    if (!id && !sub) {
      const title = typeof b.title === 'string' ? b.title.trim() : '', message = typeof b.message === 'string' ? b.message.trim() : '';
      if (title.length < 2 || title.length > 120) return json(res, 400, { error: 'The title must be 2 to 120 characters.' });
      if (message.length < 1 || message.length > 2000) return json(res, 400, { error: 'The message must be 1 to 2000 characters.' });
      if (!A_KIND.has(b.kind) || !A_AUD.has(b.audience)) return json(res, 400, { error: 'Choose a type and who should receive it.' });
      let ids = null;
      if (b.audience === 'selected') {
        if (!Array.isArray(b.user_ids) || !b.user_ids.length) return json(res, 400, { error: 'Select at least one recipient.' });
        if (b.user_ids.length > 200) return json(res, 400, { error: 'Select at most 200 users, or send to all clients / all trainers.' });
        if (!b.user_ids.every(x => typeof x === 'string' && UUID.test(x))) return json(res, 400, { error: 'Invalid recipient.' });
        ids = [...new Set(b.user_ids.map(x => x.toLowerCase()))];
      }
      let when = null;
      if (b.scheduled_for) { const d = new Date(b.scheduled_for); if (typeof b.scheduled_for !== 'string' || isNaN(d)) return json(res, 400, { error: 'Choose a valid send time.' }); when = d.toISOString(); }
      return callRpc(res, t, 'admin_send_announcement', { p_title: title, p_message: message, p_kind: b.kind, p_audience: b.audience, p_user_ids: ids, p_scheduled_for: when }, 'announcement');
    }
    if (id && sub === 'cancel') return callRpc(res, t, 'admin_cancel_announcement', { p_id: id, p_note: note }, 'announcement');
  }
  return json(res, 404, { error: 'Not found' });
}

// ---------- Phase 7: analytics, generated reports (CSV) and the admin activity log ----------
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/, ymd = (d) => d.toISOString().slice(0, 10);
const okDate = (x) => { if (!DATE_RE.test(x || '')) return false; const d = new Date(x + 'T00:00:00Z'); return !isNaN(d) && ymd(d) === x; };
const addDays = (x, n) => ymd(new Date(Date.parse(x + 'T00:00:00Z') + n * 864e5));
const BUCKET = { daily: 'day', weekly: 'week', monthly: 'month' }, BUCKETS = new Set(['day', 'week', 'month']);
const ACT_CATS = ['session', 'trainer', 'client', 'community', 'complaint', 'notification', 'report'];
const REPORT_COLS = [['trainer_registrations', 'New trainers'], ['trainer_approvals', 'Trainer approvals'], ['trainer_rejections', 'Trainer rejections'], ['client_registrations', 'New clients'], ['posts', 'Posts'], ['comments', 'Comments'],
  ['likes', 'Likes'], ['reports', 'Community reports'], ['content_removed', 'Content removed'], ['complaints', 'Complaints received'], ['complaints_resolved', 'Complaints resolved'], ['admin_actions', 'Admin actions']];
const A_ERR = { invalid_range: [400, 'Choose a valid date range: the start date must be on or before the end date.'], range_too_large: [400, 'That date range is too long for this period. Choose a shorter range, or weekly / monthly.'], invalid_action: [400, 'Unknown option.'] };
async function rpcData(token, fn, args) {
  const r = await sb(`/rest/v1/rpc/${fn}`, { method: 'POST', token, body: args });
  if (r.ok) { const txt = await r.text(); try { return { data: txt ? JSON.parse(txt) : null }; } catch { return { data: null }; } }
  let j = {}; try { j = await r.clone().json(); } catch {}
  const m = `${j.message || ''} ${j.code || ''}`; for (const k in A_ERR) if (m.includes(k)) return { err: A_ERR[k] };
  return { err: await rpcError(r, 'request') };
}
const logSession = (token, ev) => sb('/rest/v1/rpc/admin_log_session', { method: 'POST', token, body: { p_event: ev } }).catch(() => {});
function dateRange(g, days = 29) {
  const to = okDate(g('to')) ? g('to') : ymd(new Date()); const from = okDate(g('from')) ? g('from') : addDays(to, -days);
  return from > to ? null : { from, to };
}
// The real span a bucket covers, clipped to the requested range (the first / last bucket can be partial).
function span(b, period, from, to) {
  const next = period === 'daily' ? addDays(b, 1) : period === 'weekly' ? addDays(b, 7) : ymd(new Date(Date.UTC(+b.slice(0, 4), +b.slice(5, 7), 1)));
  return { period_start: b < from ? from : b, period_end: addDays(next, -1) > to ? to : addDays(next, -1) };
}
const csvCell = (v) => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
async function buildReport(token, period, from, to) {
  const r = await rpcData(token, 'admin_activity_series', { p_from: from, p_to: to, p_bucket: BUCKET[period] }); if (r.err) return r;
  const rows = r.data.map(x => ({ ...span(x.bucket, period, from, to), ...Object.fromEntries(REPORT_COLS.map(([k]) => [k, x[k]])) }));
  const totals = Object.fromEntries(REPORT_COLS.map(([k]) => [k, rows.reduce((a, x) => a + x[k], 0)]));
  return { data: { period, from, to, columns: REPORT_COLS.map(([key, label]) => ({ key, label })), rows, totals } };
}
async function analytics(req, res, url, path, admin) {
  const g = (k) => url.searchParams.get(k) || '', t = admin.token, send = (r) => (r.err ? json(res, r.err[0], { error: r.err[1] }) : json(res, 200, r.data));
  if (req.method !== 'GET') return json(res, 405, { error: 'Method not allowed' });
  if (path === '/api/analytics/summary') return send(await rpcData(t, 'admin_analytics_summary', {}));
  if (path === '/api/analytics/series' || path === '/api/analytics/profile') {
    const rg = dateRange(g, 29); if (!rg) return json(res, 400, { error: A_ERR.invalid_range[1] });
    if (path.endsWith('profile')) { const r = await rpcData(t, 'admin_community_profile', { p_from: rg.from, p_to: rg.to }); return r.err ? send(r) : json(res, 200, { ...rg, rows: r.data }); }
    const bucket = BUCKETS.has(g('bucket')) ? g('bucket') : 'day', r = await rpcData(t, 'admin_activity_series', { p_from: rg.from, p_to: rg.to, p_bucket: bucket });
    return r.err ? send(r) : json(res, 200, { ...rg, bucket, rows: r.data });
  }
  if (path === '/api/reports/generate') {
    const period = g('period') in BUCKET ? g('period') : 'daily', rg = dateRange(g, period === 'monthly' ? 364 : period === 'weekly' ? 83 : 29); if (!rg) return json(res, 400, { error: A_ERR.invalid_range[1] });
    const r = await buildReport(t, period, rg.from, rg.to); if (r.err) return send(r);
    if (g('format') !== 'csv') return json(res, 200, r.data);
    const logged = await rpcData(t, 'admin_log_report_export', { p_period: period, p_from: rg.from, p_to: rg.to, p_rows: r.data.rows.length });   // every export is recorded; no record, no file
    if (logged.err) return json(res, logged.err[0], { error: logged.err[1] });
    const d = r.data, head = ['Period start', 'Period end', ...d.columns.map(c => c.label)];
    const lines = [head, ...d.rows.map(x => [x.period_start, x.period_end, ...d.columns.map(c => x[c.key])]), ['Total', '', ...d.columns.map(c => d.totals[c.key])]].map(l => l.map(csvCell).join(','));
    res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="fittrack-${period}-report-${rg.from}_to_${rg.to}.csv"`, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    return res.end('﻿' + lines.join('\r\n') + '\r\n');
  }
  return json(res, 404, { error: 'Not found' });
}
async function activity(req, res, url, path, admin) {
  const g = (k) => url.searchParams.get(k) || '', t = admin.token, page = Math.max(1, parseInt(g('page')) || 1), size = 25;
  if (req.method !== 'GET') return json(res, 405, { error: 'Method not allowed' });
  if (path === '/api/activity/admins') {
    const r = await rows(t, 'admin_activity_overview', 'admin_id,admin_name,admin_email', { limit: 1000 }); if (r.rows == null) return json(res, r.error === 'missing' ? 501 : 500, { error: r.error === 'missing' ? 'The database changes for this feature are not installed. Run supabase/phase7_analytics.sql.' : 'Could not load admins.' });
    const m = new Map(); for (const x of r.rows) if (x.admin_id && !m.has(x.admin_id)) m.set(x.admin_id, { id: x.admin_id, name: x.admin_name || x.admin_email || 'Unknown admin', email: x.admin_email });
    return json(res, 200, { rows: [...m.values()].sort((a, b) => a.name.localeCompare(b.name)) });
  }
  if (path !== '/api/activity') return json(res, 404, { error: 'Not found' });
  let base = '';
  if (UUID.test(g('admin'))) base += `&admin_id=eq.${g('admin')}`;
  if (g('from') || g('to')) { if ((g('from') && !okDate(g('from'))) || (g('to') && !okDate(g('to'))) || (g('from') && g('to') && g('from') > g('to'))) return json(res, 400, { error: A_ERR.invalid_range[1] }); }
  if (g('from')) base += `&created_at=gte.${g('from')}T00:00:00Z`;
  if (g('to')) base += `&created_at=lt.${addDays(g('to'), 1)}T00:00:00Z`;
  base += orIlike(cq(g('q')), ['action', 'target_label', 'admin_name', 'note']);
  const counts = await tabCounts(t, 'admin_activity_overview', 'category', ACT_CATS, base);
  const r = await rows(t, 'admin_activity_overview', 'id,created_at,admin_id,admin_name,admin_email,action,category,target_type,target_id,target_label,details,note', { filter: base + (ACT_CATS.includes(g('category')) ? `&category=eq.${g('category')}` : ''), limit: size, from: (page - 1) * size });
  return json(res, 200, { ...r, counts, page, size });
}

// ---------- static files ----------
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json' };
const PUBLIC = new Set(['/login', '/src/js/login-page.js']);
const isPublicAsset = (p) => PUBLIC.has(p) || /^\/src\/styles\/[\w.-]+\.css$/.test(p);
async function sendFile(res, rel, status = 200) {
  const full = normalize(join(root, rel));
  if (!full.startsWith(join(root, 'src') + sep) && !['index.html', 'login.html'].includes(rel)) return json(res, 404, { error: 'Not found' });
  try { const data = await readFile(full); res.writeHead(status, { 'Content-Type': TYPES[extname(full)] || 'application/octet-stream', 'Cache-Control': 'no-store' }); res.end(data); }
  catch { json(res, 404, { error: 'Not found' }); }
}
const CSP = "default-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; script-src 'self'; connect-src 'self'; frame-ancestors 'self'; frame-src 'self'; object-src 'none'; form-action 'self'; base-uri 'none'";

const handler = async (req, res) => {
  if (NODE_ENV === 'production') res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  res.setHeader('Content-Security-Policy', CSP); res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('X-Frame-Options', 'SAMEORIGIN'); res.setHeader('Referrer-Policy', 'same-origin');
  const url = new URL(req.url, 'http://x'); let path; try { path = decodeURIComponent(url.pathname); } catch { return json(res, 400, { error: 'Bad request' }); }
  const ip = (process.env.VERCEL && String(req.headers['x-forwarded-for'] || '').split(',')[0].trim()) || req.socket.remoteAddress;   // behind Vercel's proxy the real client is in x-forwarded-for
  try {
    if (req.method === 'POST') { const o = req.headers.origin; if (o && new URL(o).host !== req.headers.host) return json(res, 403, { error: 'Bad origin' }); }

    if (path === '/api/health' && req.method === 'GET') return json(res, 200, { ok: true, configured });   // public, reveals nothing else: for deploy checks / uptime monitors
    if (path === '/api/login' && req.method === 'POST') {
      if (!configured) return json(res, 503, { error: 'Server is not configured. Set SUPABASE_URL and SUPABASE_ANON_KEY in .env.' });
      if (limited(ip)) return json(res, 429, { error: 'Too many attempts. Try again in a few minutes.' });
      let b; try { b = await readJson(req); } catch { return json(res, 400, { error: 'Invalid request.' }); }
      const GENERIC = 'Invalid credentials, or this account is not an admin.';
      if (typeof b.email !== 'string' || typeof b.password !== 'string' || !b.email || !b.password) return json(res, 400, { error: 'Enter your email and password.' });
      const r = await sb('/auth/v1/token?grant_type=password', { method: 'POST', body: { email: b.email.trim(), password: b.password } });
      if (!r.ok) { noteFail(ip); return json(res, 401, { error: GENERIC }); }
      const t = await r.json(), admin = await checkAdmin(t.access_token);
      if (!admin) { noteFail(ip); await sb('/auth/v1/logout', { method: 'POST', token: t.access_token }).catch(() => {}); return json(res, 401, { error: GENERIC }); }
      setSession(req, res, t); await logSession(t.access_token, 'login'); return json(res, 200, { ok: true, email: admin.email });
    }
    if (path === '/api/logout' && req.method === 'POST') {
      const at = parseCookies(req).ft_at; if (at) { await logSession(at, 'logout'); cache.delete(hash(at)); sb('/auth/v1/logout', { method: 'POST', token: at }).catch(() => {}); }
      clearSession(req, res); return json(res, 200, { ok: true });
    }

    const admin = await getAdmin(req, res);
    if (path === '/login') { if (admin) { res.writeHead(302, { Location: '/' }); return res.end(); } return await sendFile(res, 'login.html'); }
    if (isPublicAsset(path) && path !== '/login') return await sendFile(res, path.slice(1));

    // ----- everything below requires a verified admin -----
    if (!admin) {
      if (path.startsWith('/api/') || path.startsWith('/src/')) { clearSession(req, res); return json(res, 401, { error: 'Not signed in' }); }
      res.writeHead(302, { Location: '/login' }); return res.end();
    }
    if (path === '/api/me') return json(res, 200, { email: admin.email, id: admin.id });
    if (path === '/api/overview') return json(res, 200, await overview(admin.token));
    if (path === '/api/trainers' && req.method === 'GET') { const st = url.searchParams.get('status') || 'all'; return json(res, 200, await trainerList(admin.token, st, url.searchParams.get('q'), Math.max(1, parseInt(url.searchParams.get('page')) || 1))); }
    let tm = path.match(/^\/api\/trainers\/([^/]+)$/);
    if (tm && req.method === 'GET') { if (!UUID.test(tm[1])) return json(res, 400, { error: 'Bad id' }); const d = await trainerDetail(admin.token, tm[1]); return d.trainer ? json(res, 200, d) : json(res, d.trainerError === 'missing' ? 501 : 404, { error: d.trainerError === 'missing' ? 'Trainer tables are not set up. Run the SQL files in supabase/.' : 'Trainer not found' }); }
    tm = path.match(/^\/api\/trainers\/([^/]+)\/action$/);
    if (tm && req.method === 'POST') {
      if (!/^application\/json/.test(req.headers['content-type'] || '')) return json(res, 415, { error: 'JSON only' });
      if (!UUID.test(tm[1])) return json(res, 400, { error: 'Bad id' });
      let b; try { b = await readJson(req); } catch { return json(res, 400, { error: 'Invalid request.' }); }
      if (!ACTIONS.has(b.action)) return json(res, 400, { error: 'Unknown action.' });
      if (b.note != null && (typeof b.note !== 'string' || b.note.length > 1000)) return json(res, 400, { error: 'The note is too long (max 1000 characters).' });
      if (tm[1].toLowerCase() === admin.id) return json(res, 403, { error: 'You cannot review your own trainer profile.' });
      const r = await sb('/rest/v1/rpc/admin_trainer_action', { method: 'POST', token: admin.token, body: { p_trainer_id: tm[1], p_action: b.action, p_note: b.note || null, p_activate: b.activate === true } });
      if (!r.ok) { const [code, error] = await rpcError(r); return json(res, code, { error }); }
      return json(res, 200, { ok: true, ...(await r.json()) });
    }
    tm = path.match(/^\/api\/certificates\/([^/]+)$/);
    if (tm && req.method === 'GET') { if (!UUID.test(tm[1])) return json(res, 400, { error: 'Bad id' }); return await sendCertificate(res, admin.token, tm[1], url.searchParams.get('download') === '1'); }
    if (path === '/api/clients' && req.method === 'GET') { const g = (k) => url.searchParams.get(k) || ''; return json(res, 200, await clientList(admin.token, { status: g('status'), trainer: g('trainer'), q: g('q'), page: Math.max(1, parseInt(g('page')) || 1) })); }
    if (path === '/api/trainer-options' && req.method === 'GET') return json(res, 200, await rows(admin.token, 'admin_trainer_overview', 'user_id,full_name,email,speciality,status,is_active,client_count', { filter: '&status=eq.verified', order: 'full_name.asc', limit: 500 }));
    if (path === '/api/audit' && req.method === 'GET') {
      const t = url.searchParams.get('type'), page = Math.max(1, parseInt(url.searchParams.get('page')) || 1), size = 25;
      const r = await rows(admin.token, 'admin_audit_log', 'id,admin_email,action,target_type,target_id,target_label,details,note,created_at', { filter: ['client', 'trainer', 'link', 'complaint', 'announcement'].includes(t) ? `&target_type=eq.${t}` : '', limit: size, from: (page - 1) * size });
      return json(res, 200, { ...r, page, size });
    }
    let cm = path.match(/^\/api\/clients\/([^/]+)$/);
    if (cm && req.method === 'GET') { if (!UUID.test(cm[1])) return json(res, 400, { error: 'Bad id' }); const d = await clientDetail(admin.token, cm[1]); return d.client ? json(res, 200, d) : json(res, d.clientError === 'missing' ? 501 : 404, { error: d.clientError === 'missing' ? 'Client tables are not set up.' : 'Client not found' }); }
    cm = path.match(/^\/api\/clients\/([^/]+)\/(action|link|unlink)$/);
    if (cm && req.method === 'POST') {
      if (!/^application\/json/.test(req.headers['content-type'] || '')) return json(res, 415, { error: 'JSON only' });
      if (!UUID.test(cm[1])) return json(res, 400, { error: 'Bad id' });
      let b; try { b = await readJson(req); } catch { return json(res, 400, { error: 'Invalid request.' }); }
      const note = noteOf(b); if (note === false) return json(res, 400, { error: 'The note is too long (max 1000 characters).' });
      if (cm[2] === 'action') {
        if (!CLIENT_ACTIONS.has(b.action)) return json(res, 400, { error: 'Unknown action.' });
        if (cm[1].toLowerCase() === admin.id) return json(res, 403, { error: 'You cannot change your own account here.' });
        return await callRpc(res, admin.token, 'admin_client_action', { p_client_id: cm[1], p_action: b.action, p_note: note });
      }
      if (cm[2] === 'link') { if (typeof b.trainer_id !== 'string' || !UUID.test(b.trainer_id)) return json(res, 400, { error: 'Choose a trainer.' }); return await callRpc(res, admin.token, 'admin_link_client', { p_client_id: cm[1], p_trainer_id: b.trainer_id, p_note: note }); }
      return await callRpc(res, admin.token, 'admin_unlink_client', { p_client_id: cm[1], p_note: note });
    }
    if (path.startsWith('/api/community/')) return await community(req, res, url, path, admin);
    if (path.startsWith('/api/support/') || path.startsWith('/api/notifications/')) return await support(req, res, url, path, admin);
    if (path.startsWith('/api/analytics/') || path.startsWith('/api/reports/')) return await analytics(req, res, url, path, admin);
    if (path === '/api/activity' || path.startsWith('/api/activity/')) return await activity(req, res, url, path, admin);
    const m = path.match(/^\/api\/list\/(\w+)$/);
    if (m) {
      const c = LISTS[m[1]]; if (!c) return json(res, 404, { error: 'Unknown list' });
      const st = url.searchParams.get('status'), page = Math.max(1, parseInt(url.searchParams.get('page')) || 1), size = 20;
      const filter = (c.fixed || '') + (c.filter && st && /^[a-z_]+$/.test(st) ? `&${c.filter}=eq.${st}` : '');
      return json(res, 200, { ...(await rows(admin.token, c.table, c.select, { filter, limit: size, from: (page - 1) * size, embedFallback: c.fallback })), page, size });
    }
    if (path === '/' || path === '/index.html') return await sendFile(res, 'index.html');
    if (path.startsWith('/src/')) return await sendFile(res, path.slice(1));
    return json(res, 404, { error: 'Not found' });
  } catch (e) { console.error(e); json(res, 500, { error: 'Server error' }); }
};
export default handler;   // used by api/index.js on Vercel
if (!process.env.VERCEL) {
  if (BAD_KEY) process.exit(1);
  createServer(handler).listen(PORT, () => console.log(`FitTrack Admin on http://localhost:${PORT}` + (configured ? '' : '  (NOT CONFIGURED: copy .env.example to .env)')));
}
