// Minimal fake Supabase (Auth + REST + RPC + Storage) for local testing only. NOT used in production.
// Options: empty (no rows) | missing:[tables] (404) | ttl (token seconds) | nophase3 (Phase 3 objects absent)
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
const U = (n) => `b0000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const C = (n) => `f1000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
export const IDS = { c1: C(1), c2: C(2), c3: C(3), c4: C(4), c5: C(5), admin: 'a0000000-0000-0000-0000-000000000001', client: 'c0000000-0000-0000-0000-000000000001', pending: U(4), resub: U(5), rejected: U(6), suspended: U(7), verified: U(3), inactive: U(8), certNew: 'd0000000-0000-0000-0000-000000000001', certOld: 'd0000000-0000-0000-0000-000000000002' };
const CK = (pre, n) => `${pre}5000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
export const CIDS = { p1: CK('d', 1), p2: CK('d', 2), p3: CK('d', 3), p4: CK('d', 4), p5: CK('d', 5), p6: CK('d', 6), k1: CK('c', 1), k2: CK('c', 2), k3: CK('c', 3), r1: CK('e', 1), r2: CK('e', 2), r3: CK('e', 3), r4: CK('e', 4), r5: CK('e', 5), r6: CK('e', 6), r7: CK('e', 7), g1: CK('9', 1), g2: CK('9', 2), img1: CK('8', 1) };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==', 'base64');
const PDF = Buffer.from('%PDF-1.1\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 100]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF');
export function startMock(port, opt = {}) {
  const ttl = Number(opt.ttl ?? process.env.MOCK_TTL ?? 3600), empty = opt.empty ?? process.env.MOCK_EMPTY === '1';
  const missing = [].concat(opt.missing ?? (process.env.MOCK_MISSING || '').split(',')).filter(Boolean);
  const nop3 = opt.nophase3 ?? process.env.MOCK_NOPHASE3 === '1', nop4 = opt.nophase4 ?? process.env.MOCK_NOPHASE4 === '1';
  const users = { 'admin@example.test': { id: IDS.admin, admin: true }, 'client@example.test': { id: IDS.client, admin: false } };
  const PASS = 'Passw0rd!', at = new Map(), rt = new Map(), log = { logouts: 0, storageFetches: [], rpc: [] };
  const ago = (d) => new Date(Date.now() - d * 864e5).toISOString();
  const tp = (id, speciality, city, status, is_active, d, extra = {}) => ({ user_id: id, speciality, city, certification: 'ACE-CPT', status, is_active, created_at: ago(d), phone: '+91 90000 00000', experience_years: 4, bio: 'Bio of ' + speciality, verified_at: null, reviewed_by: null, reviewed_at: null, review_note: null, ...extra });
  const T = empty ? { profiles: [], trainer_profiles: [], posts: [], reports: [], admin_notifications: [], trainer_certificates: [], trainer_verification_events: [], client_trainer_links: [], admin_audit_log: [] } : {
    profiles: [
      { id: C(1), full_name: 'Test Client One', email: 'one@example.test', role: 'client', created_at: ago(1) }, { id: C(2), full_name: 'Test Client Two', email: 'two@example.test', role: 'client', created_at: ago(3) }, { id: C(3), full_name: 'Cora Suspended', email: 'cora@example.test', role: 'client', created_at: ago(8), account_status: 'suspended' }, { id: C(4), full_name: 'Dan Deactivated', email: 'dan@example.test', role: 'client', created_at: ago(20), account_status: 'deactivated' }, { id: C(5), full_name: 'Eve Unassigned', email: 'eve@example.test', role: 'client', created_at: ago(0.5) },
      { id: IDS.verified, full_name: 'Vera Verified', email: 'vera@example.test', role: 'trainer', created_at: ago(30) }, { id: IDS.pending, full_name: 'Pia Pending', email: 'pia@example.test', role: 'trainer', created_at: ago(2) },
      { id: IDS.resub, full_name: 'Rex Resub', email: 'rex@example.test', role: 'trainer', created_at: ago(6) }, { id: IDS.rejected, full_name: 'Rita Rejected', email: 'rita@example.test', role: 'trainer', created_at: ago(9) },
      { id: IDS.suspended, full_name: 'Sam Suspended', email: 'sam@example.test', role: 'trainer', created_at: ago(40) }, { id: IDS.inactive, full_name: 'Ivy Inactive', email: 'ivy@example.test', role: 'trainer', created_at: ago(12) },
      { id: IDS.admin, full_name: 'Admin Trainer', email: 'admin@example.test', role: 'trainer', created_at: ago(50) }],
    trainer_profiles: [tp(IDS.verified, 'Yoga', 'Pune', 'verified', true, 30, { verified_at: ago(29) }), tp(IDS.pending, 'HIIT', 'Delhi', 'pending', false, 2), tp(IDS.resub, 'Pilates', 'Mumbai', 'resubmission_requested', false, 6),
      tp(IDS.rejected, 'Zumba', 'Goa', 'rejected', false, 9), tp(IDS.suspended, 'CrossFit', 'Chandigarh', 'suspended', false, 40), tp(IDS.inactive, 'Strength', 'Kochi', 'verified', false, 12, { verified_at: ago(11) }), tp(IDS.admin, 'Admin Fitness', 'Pune', 'pending', false, 50)],
    posts: [{ id: 'x1', author_id: C(1), content: 'Day 30 streak!', status: 'published', created_at: ago(1) }],
    reports: [{ id: 'r1', reporter_id: C(1), target_type: 'post', reason: 'Spam link', status: 'pending', created_at: ago(1) }, { id: 'r2', reporter_id: C(2), target_type: 'trainer', reason: 'No-show', status: 'resolved', created_at: ago(4) }],
    admin_notifications: [],
    client_trainer_links: [
      { id: 'a1000000-0000-0000-0000-000000000001', client_id: C(1), trainer_id: IDS.suspended, started_at: ago(20), assigned_by: IDS.admin, assigned_by_email: 'older-admin@example.test', note: 'first match', ended_at: ago(5), ended_by: IDS.admin, ended_by_email: 'older-admin@example.test', ended_reason: 'reassigned' },
      { id: 'a1000000-0000-0000-0000-000000000002', client_id: C(1), trainer_id: IDS.verified, started_at: ago(5), assigned_by: IDS.admin, assigned_by_email: 'older-admin@example.test', note: null, ended_at: null, ended_by: null, ended_by_email: null, ended_reason: null },
      { id: 'a1000000-0000-0000-0000-000000000003', client_id: C(3), trainer_id: IDS.verified, started_at: ago(10), assigned_by: IDS.admin, assigned_by_email: 'older-admin@example.test', note: null, ended_at: null, ended_by: null, ended_by_email: null, ended_reason: null },
      { id: 'a1000000-0000-0000-0000-000000000004', client_id: C(4), trainer_id: IDS.verified, started_at: ago(18), assigned_by: IDS.admin, assigned_by_email: 'older-admin@example.test', note: null, ended_at: ago(12), ended_by: IDS.admin, ended_by_email: 'older-admin@example.test', ended_reason: 'client_deactivated' }],
    admin_audit_log: [{ id: 'g1', admin_id: IDS.admin, admin_email: 'older-admin@example.test', action: 'client_suspend', target_type: 'client', target_id: C(3), target_label: 'Cora Suspended', details: { from: 'active', to: 'suspended' }, note: 'Chargeback', created_at: ago(7) }],
    trainer_certificates: [
      { id: IDS.certNew, trainer_id: IDS.pending, title: 'ACE CPT (2026)', issuer: 'ACE', storage_path: `${IDS.pending}/ace-2026.png`, file_name: 'ace-2026.png', mime_type: 'image/png', size_bytes: PNG.length, uploaded_at: ago(1) },
      { id: IDS.certOld, trainer_id: IDS.pending, title: 'First upload', issuer: 'ACE', storage_path: `${IDS.pending}/old.pdf`, file_name: 'old.pdf', mime_type: 'application/pdf', size_bytes: PDF.length, uploaded_at: ago(2) },
      { id: 'd0000000-0000-0000-0000-000000000003', trainer_id: IDS.verified, title: 'RYT-200', issuer: 'Yoga Alliance', storage_path: `${IDS.verified}/ryt.pdf`, file_name: 'ryt.pdf', mime_type: 'application/pdf', size_bytes: PDF.length, uploaded_at: ago(30) }],
    trainer_verification_events: [
      { id: 'e1', trainer_id: IDS.verified, admin_id: IDS.admin, admin_email: 'older-admin@example.test', action: 'approve', from_status: 'pending', to_status: 'verified', note: 'Docs checked', created_at: ago(29) },
      { id: 'e2', trainer_id: IDS.resub, admin_id: IDS.admin, admin_email: 'older-admin@example.test', action: 'request_resubmission', from_status: 'pending', to_status: 'resubmission_requested', note: 'Blurry scan', created_at: ago(5) }],
  };
  const OBJ = { [`${IDS.pending}/ace-2026.png`]: [PNG, 'image/png'], [`${IDS.pending}/old.pdf`]: [PDF, 'application/pdf'], [`${IDS.verified}/ryt.pdf`]: [PDF, 'application/pdf'] };
  const P3 = ['trainer_certificates', 'trainer_verification_events'], P4 = ['client_trainer_links', 'admin_audit_log', 'admin_client_overview', 'admin_trainer_overview'];
  for (const r of T.profiles) r.account_status ??= 'active';
  const issue = (email) => { const a = randomUUID(), r = randomUUID(); at.set(a, { email, exp: Date.now() + ttl * 1000 }); rt.set(r, email); return { access_token: a, refresh_token: r, expires_in: ttl, user: { id: users[email].id, email } }; };
  const body = async (req) => { let s = ''; for await (const c of req) s += c; try { return JSON.parse(s || '{}'); } catch { return {}; } };
  const send = (res, code, o, h = {}) => { res.writeHead(code, { 'Content-Type': 'application/json', ...h }); res.end(JSON.stringify(o)); };
  const match = (x, op, val) => op === 'is' ? (val === 'null' ? x == null : val === 'true' ? x === true : x === false) : op === 'eq' ? String(x) === val : op === 'neq' ? String(x) !== val : op === 'gt' ? Number(x) > Number(val) : op === 'gte' ? new Date(x) >= new Date(val) : op === 'lt' ? new Date(x) < new Date(val) : op === 'like' ? new RegExp('^' + val.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$').test(String(x ?? '')) : op === 'in' ? val.replace(/^\(|\)$/g, '').split(',').includes(String(x)) : op === 'ilike' ? new RegExp('^' + val.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$', 'i').test(String(x ?? '')) : true;
  const topSplit = (s) => { const out = []; let d = 0, cur = ''; for (const ch of s) { if (ch === '(') d++; if (ch === ')') d--; if (ch === ',' && !d) { out.push(cur); cur = ''; } else cur += ch; } out.push(cur); return out; };
  const VIEWS = {
    admin_client_overview: () => T.profiles.filter(x => x.role === 'client').map(c => { const l = T.client_trainer_links.find(k => k.client_id === c.id && !k.ended_at); const t = l && T.profiles.find(x => x.id === l.trainer_id); return { id: c.id, full_name: c.full_name, email: c.email, created_at: c.created_at, account_status: c.account_status, trainer_id: l?.trainer_id ?? null, trainer_name: t?.full_name ?? null, trainer_email: t?.email ?? null, linked_since: l?.started_at ?? null }; }),
    admin_trainer_overview: () => T.trainer_profiles.map(t => { const p = T.profiles.find(x => x.id === t.user_id); return { user_id: t.user_id, full_name: p?.full_name, email: p?.email, speciality: t.speciality, city: t.city, status: t.status, is_active: t.is_active, created_at: t.created_at, client_count: T.client_trainer_links.filter(l => l.trainer_id === t.user_id && !l.ended_at).length }; }),
  };
  const OBJ_EXTRA = {};
  // ---- Phase 5 (community) seed + views ----
  const nop5 = opt.nophase5 ?? process.env.MOCK_NOPHASE5 === '1';
  const P5 = ['post_comments', 'post_likes', 'post_images', 'community_groups', 'group_members', 'moderation_log', 'admin_post_overview', 'admin_comment_overview', 'admin_member_overview', 'admin_report_overview', 'admin_group_overview'];
  const NEWT = ['post_comments', 'post_likes', 'post_images', 'community_groups', 'group_members', 'moderation_log'];
  for (const r of T.profiles) r.community_status ??= 'active';
  if (empty) for (const k of NEWT) T[k] = [];
  else {
    const pc = (id) => T.profiles.find(x => x.id === id); if (pc(C(3))) pc(C(3)).community_status = 'suspended'; if (pc(C(4))) pc(C(4)).community_status = 'blocked';
    const post = (n, author, content, status, d, extra = {}) => ({ id: CIDS['p' + n], author_id: author, content, status, created_at: ago(d), group_id: null, status_before_removal: null, removed_at: null, removed_by: null, removed_by_email: null, removal_note: null, ...extra });
    T.posts = [post(1, C(1), 'Day 30 streak! Feeling strong.', 'published', 1, { group_id: CIDS.g1 }), post(2, C(2), 'Buy cheap pills here, DM me', 'published', 2), post(3, C(3), 'Leg day PR today', 'published', 3, { group_id: CIDS.g1 }),
      post(4, C(4), 'An insulting message about another member', 'removed', 6, { status_before_removal: 'published', removed_at: ago(5), removed_by: IDS.admin, removed_by_email: 'older-admin@example.test', removal_note: 'Harassment' }),
      post(5, C(1), 'Try this extreme 500-calorie diet', 'flagged', 0.5), post(6, IDS.verified, 'A trainer post that must never show in Community', 'published', 4)];
    const cm = (n, post_, author, content, d) => ({ id: CIDS['k' + n], post_id: CIDS['p' + post_], author_id: author, content, status: 'published', created_at: ago(d), status_before_removal: null, removed_at: null, removed_by: null, removed_by_email: null, removal_note: null });
    T.post_comments = [cm(1, 1, C(2), 'Nice work!', 0.9), cm(2, 1, C(3), 'This is a rude comment', 0.8), cm(3, 2, C(1), 'Agree', 1.5)];
    T.post_likes = [{ post_id: CIDS.p1, user_id: C(2), created_at: ago(0.9) }, { post_id: CIDS.p1, user_id: C(3), created_at: ago(0.8) }, { post_id: CIDS.p2, user_id: C(1), created_at: ago(1) }];
    T.post_images = [{ id: CIDS.img1, post_id: CIDS.p1, storage_path: `${C(1)}/streak.png`, mime_type: 'image/png', created_at: ago(1) }];
    T.community_groups = [{ id: CIDS.g1, name: 'Morning Runners', description: 'Early birds who run before work', created_by: IDS.admin, created_at: ago(20), updated_at: ago(20) }, { id: CIDS.g2, name: 'Yoga Beginners', description: null, created_by: IDS.admin, created_at: ago(10), updated_at: ago(10) }];
    T.group_members = [{ group_id: CIDS.g1, user_id: C(1), joined_at: ago(15), added_by: IDS.admin }, { group_id: CIDS.g1, user_id: C(3), joined_at: ago(14), added_by: IDS.admin }, { group_id: CIDS.g2, user_id: C(2), joined_at: ago(8), added_by: IDS.admin }];
    const rp = (n, reporter, type, target, tuser, reason, status, d, extra = {}) => ({ id: CIDS['r' + n], reporter_id: reporter, target_type: type, target_id: target, target_user_id: tuser, reason, details: null, status, created_at: ago(d), action_taken: null, moderation_note: null, reviewed_by: null, reviewed_by_email: null, reviewed_at: null, ...extra });
    T.reports = [rp(1, C(1), 'post', CIDS.p2, C(2), 'Spam link', 'pending', 1, { details: 'Selling pills in the feed' }), rp(2, C(2), 'trainer', IDS.verified, IDS.verified, 'No-show', 'resolved', 4),
      rp(3, C(3), 'post', CIDS.p2, C(2), 'Scam', 'reviewing', 1.5, { reviewed_by_email: 'older-admin@example.test', reviewed_at: ago(1) }), rp(4, C(2), 'comment', CIDS.k2, C(3), 'Harassment', 'pending', 0.7),
      rp(5, C(1), 'user', C(4), C(4), 'Repeated abuse in DMs', 'pending', 0.6), rp(6, C(2), 'post', CIDS.p3, C(3), 'Not relevant', 'dismissed', 3, { moderation_note: 'Fine to post', reviewed_by_email: 'older-admin@example.test', reviewed_at: ago(2) }),
      rp(7, C(1), 'post', CIDS.p4, C(4), 'Insulting', 'resolved', 6, { action_taken: 'remove_content', moderation_note: 'Harassment', reviewed_by_email: 'older-admin@example.test', reviewed_at: ago(5) })];
    const ml = (action, type, target, user, label, snap, note, d, details = null) => ({ id: randomUUID(), admin_id: IDS.admin, admin_email: 'older-admin@example.test', action, target_type: type, target_id: target, target_user_id: user, target_label: label, content_snapshot: snap, report_id: null, details, note, created_at: ago(d) });
    T.moderation_log = [ml('group_created', 'group', CIDS.g1, null, 'Morning Runners', null, null, 20), ml('post_removed', 'post', CIDS.p4, C(4), 'An insulting message about another me', 'An insulting message about another member', 'Harassment', 5, { reports_resolved: 1 }),
      ml('user_warned', 'user', C(4), C(4), 'Test Client Four', null, 'First warning', 5.5, { from: 'active', to: 'active' }), ml('user_blocked', 'user', C(4), C(4), 'Test Client Four', null, 'Repeat offender', 4, { from: 'active', to: 'blocked' })];
  }
  OBJ_EXTRA[`${C(1)}/streak.png`] = [PNG, 'image/png'];
  const pr = (id) => T.profiles.find(x => x.id === id);
  Object.assign(VIEWS, {
    admin_post_overview: () => T.posts.filter(p => pr(p.author_id)?.role === 'client').map(p => { const a = pr(p.author_id), g = T.community_groups.find(x => x.id === p.group_id); return { id: p.id, content: p.content, status: p.status, created_at: p.created_at, group_id: p.group_id, group_name: g?.name ?? null, author_id: p.author_id, author_name: a.full_name, author_email: a.email, author_community_status: a.community_status,
      like_count: T.post_likes.filter(l => l.post_id === p.id).length, comment_count: T.post_comments.filter(c => c.post_id === p.id && c.status !== 'removed').length, image_count: T.post_images.filter(i => i.post_id === p.id).length,
      open_reports: T.reports.filter(r => r.target_type === 'post' && r.target_id === p.id && ['pending', 'reviewing'].includes(r.status)).length, removed_at: p.removed_at, removed_by_email: p.removed_by_email, removal_note: p.removal_note }; }),
    admin_comment_overview: () => T.post_comments.filter(c => pr(c.author_id)?.role === 'client').map(c => { const a = pr(c.author_id); return { id: c.id, post_id: c.post_id, content: c.content, status: c.status, created_at: c.created_at, author_id: c.author_id, author_name: a.full_name, author_email: a.email,
      open_reports: T.reports.filter(r => r.target_type === 'comment' && r.target_id === c.id && ['pending', 'reviewing'].includes(r.status)).length, removed_at: c.removed_at, removed_by_email: c.removed_by_email, removal_note: c.removal_note }; }),
    admin_member_overview: () => T.profiles.filter(x => x.role === 'client').map(c => ({ id: c.id, full_name: c.full_name, email: c.email, created_at: c.created_at, account_status: c.account_status, community_status: c.community_status,
      post_count: T.posts.filter(p => p.author_id === c.id && p.status !== 'removed').length, comment_count: T.post_comments.filter(p => p.author_id === c.id && p.status !== 'removed').length,
      report_count: T.reports.filter(r => r.target_user_id === c.id).length, open_report_count: T.reports.filter(r => r.target_user_id === c.id && ['pending', 'reviewing'].includes(r.status)).length,
      warning_count: T.moderation_log.filter(m => m.target_user_id === c.id && m.action === 'user_warned').length })),
    admin_report_overview: () => T.reports.filter(r => ['post', 'comment', 'user'].includes(r.target_type)).map(r => { const rp_ = pr(r.reporter_id), tu = pr(r.target_user_id), it = r.target_type === 'post' ? T.posts.find(x => x.id === r.target_id) : r.target_type === 'comment' ? T.post_comments.find(x => x.id === r.target_id) : null;
      return { id: r.id, target_type: r.target_type, target_id: r.target_id, reason: r.reason, details: r.details, status: r.status, created_at: r.created_at, reporter_id: r.reporter_id, reporter_name: rp_?.full_name ?? null, reporter_email: rp_?.email ?? null,
        target_user_id: r.target_user_id, target_user_name: tu?.full_name ?? null, target_user_email: tu?.email ?? null, target_user_status: tu?.community_status ?? null, target_content: it?.content ?? null, target_content_status: it?.status ?? null,
        action_taken: r.action_taken, moderation_note: r.moderation_note, reviewed_by_email: r.reviewed_by_email, reviewed_at: r.reviewed_at }; }),
    admin_group_overview: () => T.community_groups.map(g => ({ ...g, member_count: T.group_members.filter(m => m.group_id === g.id).length, post_count: T.posts.filter(p => p.group_id === g.id).length })),
  });

  // ---- Phase 6 (complaints + notifications) seed + views ----
  const nop6 = opt.nophase6 ?? process.env.MOCK_NOPHASE6 === '1', nop7 = opt.nophase7 ?? process.env.MOCK_NOPHASE7 === '1';
  const P6 = ['support_complaints', 'support_replies', 'support_history', 'announcements', 'user_notifications', 'admin_complaint_overview', 'admin_announcement_overview'];
  const SK = (n) => `${'9'}6000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
  Object.assign(CIDS, { q1: SK(1), q2: SK(2), q3: SK(3), q4: SK(4), q5: SK(5), q6: SK(6), a1: SK(11), a2: SK(12) });
  const cplx = (n, user, category, subject, description, priority, status, unread, d, extra = {}) => ({ id: CIDS['q' + n], user_id: user, category, subject, description, priority, status, admin_unread: unread, resolution_note: null, resolved_at: null, closed_at: null, created_at: ago(d), updated_at: ago(d), ...extra });
  if (empty) for (const k of ['support_complaints', 'support_replies', 'support_history', 'announcements', 'user_notifications']) T[k] = [];
  else {
    T.support_complaints = [cplx(1, C(1), 'account', 'Cannot change my email address', 'I tried to change my email in settings but the app says it is not allowed.', 'normal', 'open', true, 2),
      cplx(2, IDS.verified, 'technical', 'App crashes when I upload a certificate', 'Every time I pick a PDF the app closes. Android 14.', 'high', 'in_progress', false, 3),
      cplx(3, C(2), 'workout', 'Workout plan not showing', 'My plan from last week disappeared.', 'normal', 'resolved', false, 6, { resolution_note: 'Plan restored from backup', resolved_at: ago(4) }),
      cplx(4, C(3), 'community', 'Rude comments in the feed', 'A member keeps posting insulting comments.', 'low', 'closed', false, 9, { resolution_note: 'Member warned', closed_at: ago(7) }),
      cplx(5, C(4), 'trainer', 'My trainer never replies', 'I have messaged my trainer five times this week with no answer.', 'urgent', 'open', true, 0.5),
      cplx(6, IDS.verified, 'other', 'Feature request: dark mode', 'Please add a dark theme to the trainer app.', 'low', 'open', false, 1)];
    const rep = (n, cid, kind, email, body, note, d) => ({ id: SK(100 + n), complaint_id: CIDS[cid], author_id: null, author_kind: kind, author_email: email, body, is_note: note, created_at: ago(d) });
    T.support_replies = [rep(1, 'q2', 'admin', 'older-admin@example.test', 'Thanks for reporting. Which phone model do you use?', false, 2.5), rep(2, 'q2', 'user', 'vera@example.test', 'A Pixel 7 on Android 14.', false, 2.2), rep(3, 'q2', 'admin', 'older-admin@example.test', 'We can reproduce it and are fixing it.', false, 2), rep(4, 'q2', 'admin', 'older-admin@example.test', 'Internal: crash is in the PDF picker, ticket FT-212', true, 1.9),
      rep(5, 'q3', 'admin', 'older-admin@example.test', 'We restored your plan, please check.', false, 4.2)];
    const hs = (n, cid, event, actor, kind, details, note, d) => ({ id: SK(200 + n), complaint_id: CIDS[cid], event, actor_id: null, actor_email: actor, actor_kind: kind, details, note, created_at: ago(d) });
    T.support_history = [hs(1, 'q1', 'created', 'one@example.test', 'user', { category: 'account' }, null, 2), hs(2, 'q2', 'created', 'vera@example.test', 'user', { category: 'technical' }, null, 3), hs(3, 'q2', 'reply', 'older-admin@example.test', 'admin', { status_moved: true }, 'Thanks for reporting.', 2.5),
      hs(4, 'q2', 'status_changed', 'older-admin@example.test', 'admin', { from: 'open', to: 'in_progress', automatic: true }, null, 2.5), hs(5, 'q2', 'priority_changed', 'older-admin@example.test', 'admin', { from: 'normal', to: 'high' }, 'Blocks uploads', 2.4),
      hs(6, 'q2', 'note', 'older-admin@example.test', 'admin', null, 'Internal: crash is in the PDF picker, ticket FT-212', 1.9), hs(7, 'q3', 'created', 'two@example.test', 'user', { category: 'workout' }, null, 6), hs(8, 'q3', 'status_changed', 'older-admin@example.test', 'admin', { from: 'in_progress', to: 'resolved' }, 'Plan restored from backup', 4),
      hs(9, 'q4', 'created', 'three@example.test', 'user', { category: 'community' }, null, 9), hs(10, 'q4', 'status_changed', 'older-admin@example.test', 'admin', { from: 'resolved', to: 'closed' }, 'Member warned', 7),
      hs(11, 'q5', 'created', 'four@example.test', 'user', { category: 'trainer' }, null, 0.5), hs(12, 'q6', 'created', 'vera@example.test', 'user', { category: 'other' }, null, 1)];
    T.announcements = [{ id: CIDS.a1, title: 'Welcome to FitTrack 2.0', message: 'We shipped a new workout tracker. Update the app to see it.', kind: 'announcement', audience: 'all_clients', status: 'active', scheduled_for: null, recipient_count: 3, created_by: IDS.admin, created_by_email: 'older-admin@example.test', created_at: ago(5), cancelled_at: null, cancel_note: null },
      { id: CIDS.a2, title: 'Trainer payout schedule', message: 'Payouts move to the 5th of each month.', kind: 'important', audience: 'all_trainers', status: 'active', scheduled_for: new Date(Date.now() + 2 * 864e5).toISOString(), recipient_count: 2, created_by: IDS.admin, created_by_email: 'older-admin@example.test', created_at: ago(1), cancelled_at: null, cancel_note: null }];
    const un = (n, user, kind, title, message, extra = {}) => ({ id: SK(300 + n), user_id: user, kind, title, message, announcement_id: null, complaint_id: null, deliver_at: ago(1), delivered_at: null, read_at: null, created_at: ago(1), ...extra });
    T.user_notifications = [un(1, C(1), 'announcement', 'Welcome to FitTrack 2.0', 'x', { announcement_id: CIDS.a1, deliver_at: ago(5), delivered_at: ago(4.9), read_at: ago(4.8) }), un(2, C(2), 'announcement', 'Welcome to FitTrack 2.0', 'x', { announcement_id: CIDS.a1, deliver_at: ago(5), delivered_at: ago(4.9) }),
      un(3, C(3), 'announcement', 'Welcome to FitTrack 2.0', 'x', { announcement_id: CIDS.a1, deliver_at: ago(5) }),
      un(4, IDS.verified, 'important', 'Trainer payout schedule', 'x', { announcement_id: CIDS.a2, deliver_at: new Date(Date.now() + 2 * 864e5).toISOString() }), un(5, IDS.suspended, 'important', 'Trainer payout schedule', 'x', { announcement_id: CIDS.a2, deliver_at: new Date(Date.now() + 2 * 864e5).toISOString() }),
      un(6, IDS.verified, 'complaint_reply', 'New reply to your request', 'Support replied', { complaint_id: CIDS.q2, delivered_at: ago(1.9) })];
  }
  const ctext = (c) => { const u = pr(c.user_id); return { user_name: u?.full_name ?? null, user_email: u?.email ?? null, user_role: u?.role ?? null }; };
  Object.assign(VIEWS, {
    admin_complaint_overview: () => T.support_complaints.map(c => { const rs = T.support_replies.filter(r => r.complaint_id === c.id && !r.is_note).sort((a, b) => a.created_at.localeCompare(b.created_at)), last = rs[rs.length - 1];
      return { ...c, ...ctext(c), reply_count: rs.length, last_reply_at: last?.created_at ?? null, awaiting_admin: last ? last.author_kind === 'user' : true }; }),
    admin_announcement_overview: () => T.announcements.map(a => { const n = T.user_notifications.filter(x => x.announcement_id === a.id);
      return { ...a, state: a.status === 'cancelled' ? 'cancelled' : a.scheduled_for && new Date(a.scheduled_for) > new Date() ? 'scheduled' : 'sent', sent_count: n.length, delivered_count: n.filter(x => x.delivered_at).length, read_count: n.filter(x => x.read_at).length }; }),
  });

  // ---- Phase 7 helpers: unified activity view + summary (mirrors supabase/phase7_analytics.sql) ----
  const P7 = ['admin_activity_overview'];
  const cat7 = (a) => a.target_type === 'session' ? 'session' : a.target_type === 'trainer' ? 'trainer' : ['client', 'link'].includes(a.target_type) ? 'client' : a.target_type === 'complaint' ? 'complaint' : a.target_type === 'announcement' ? 'notification' : a.target_type === 'report' ? 'report' : 'other';
  const activity7 = () => [...T.admin_audit_log.map(a => ({ ...a, category: cat7(a) })), ...(T.moderation_log || []).map(m => ({ ...m, category: 'community' }))]
    .map(a => ({ id: a.id, created_at: a.created_at, admin_id: a.admin_id, admin_email: a.admin_email, admin_name: pr(a.admin_id)?.full_name || a.admin_email, action: a.action, category: a.category, target_type: a.target_type, target_id: a.target_id, target_label: a.target_label, details: a.details ?? null, note: a.note ?? null }));
  const summary7 = () => {
    const tp = T.trainer_profiles, cl = T.profiles.filter(x => x.role === 'client'), cli = (id) => pr(id)?.role === 'client', rep = T.reports.filter(r => ['post', 'comment', 'user'].includes(r.target_type)), cp = T.support_complaints;
    const posts = T.posts.filter(x => cli(x.author_id)), cms = T.post_comments.filter(x => cli(x.author_id)), act = T.client_trainer_links.filter(l => !l.ended_at), cnt = (a, f) => a.filter(f).length, within = (ts, d) => Date.now() - new Date(ts) <= d * 864e5;
    const nT = (id) => act.filter(l => l.trainer_id === id).length, by = (k) => cp.reduce((o, c) => ({ ...o, [c[k]]: (o[c[k]] || 0) + 1 }), {});
    const res_ = cp.filter(c => c.resolved_at), avg = res_.length ? Math.round(res_.reduce((a, c) => a + (new Date(c.resolved_at) - new Date(c.created_at)), 0) / res_.length / 36e5 * 10) / 10 : null;
    return { trainers: { total: tp.length, verified: cnt(tp, t => t.status === 'verified'), pending: cnt(tp, t => t.status === 'pending'), resubmission: cnt(tp, t => t.status === 'resubmission_requested'), rejected: cnt(tp, t => t.status === 'rejected'), suspended: cnt(tp, t => t.status === 'suspended'),
        active: cnt(tp, t => t.status === 'verified' && t.is_active), with_clients: new Set(act.filter(l => tp.find(t => t.user_id === l.trainer_id)?.status === 'verified').map(l => l.trainer_id)).size, verified_without_clients: cnt(tp, t => t.status === 'verified' && !nT(t.user_id)),
        top_by_clients: tp.map(t => ({ id: t.user_id, name: pr(t.user_id)?.full_name || pr(t.user_id)?.email || 'Unnamed trainer', status: t.status, clients: nT(t.user_id) })).sort((a, b) => b.clients - a.clients || a.name.localeCompare(b.name)).slice(0, 10) },
      clients: { total: cl.length, active: cnt(cl, c => c.account_status === 'active'), suspended: cnt(cl, c => c.account_status === 'suspended'), deactivated: cnt(cl, c => c.account_status === 'deactivated'), assigned: new Set(act.filter(l => cli(l.client_id)).map(l => l.client_id)).size, new_7d: cnt(cl, c => within(c.created_at, 7)), new_30d: cnt(cl, c => within(c.created_at, 30)) },
      community: { members: cnt(cl, c => c.account_status === 'active' && c.community_status === 'active'), posts: posts.length, posts_published: cnt(posts, x => x.status === 'published'), posts_flagged: cnt(posts, x => x.status === 'flagged'), posts_removed: cnt(posts, x => x.status === 'removed'),
        comments: cms.length, comments_removed: cnt(cms, x => x.status === 'removed'), likes: cnt(T.post_likes, l => cli(T.posts.find(x => x.id === l.post_id)?.author_id)), reports: rep.length, reports_pending: cnt(rep, r => r.status === 'pending'), reports_reviewing: cnt(rep, r => r.status === 'reviewing'),
        reports_resolved: cnt(rep, r => r.status === 'resolved'), reports_dismissed: cnt(rep, r => r.status === 'dismissed'), members_restricted: cnt(cl, c => c.community_status !== 'active') },
      complaints: { total: cp.length, open: cnt(cp, c => c.status === 'open'), in_progress: cnt(cp, c => c.status === 'in_progress'), resolved: cnt(cp, c => c.status === 'resolved'), closed: cnt(cp, c => c.status === 'closed'), unread: cnt(cp, c => c.admin_unread), avg_resolution_hours: avg, by_category: by('category'), by_priority: by('priority') },
      admin: { actions: activity7().filter(x => x.category !== 'session').length, logins_30d: activity7().filter(x => x.action === 'admin_login' && within(x.created_at, 30)).length } };
  };
  Object.assign(VIEWS, { admin_activity_overview: () => activity7() });
  const srv = createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x'), p = u.pathname, tok = (req.headers.authorization || '').replace('Bearer ', ''), sess = at.get(tok);
    const live = sess && sess.exp > Date.now() ? sess : null, me = live && users[live.email];
    if (p === '/auth/v1/token') {
      const b = await body(req);
      if (u.searchParams.get('grant_type') === 'password') return users[b.email] && b.password === PASS ? send(res, 200, issue(b.email)) : send(res, 400, { error: 'invalid_grant', error_description: 'Invalid login credentials' });
      const e = rt.get(b.refresh_token); return e ? send(res, 200, issue(e)) : send(res, 400, { error: 'invalid_grant' });
    }
    if (p === '/auth/v1/logout') { log.logouts++; at.delete(tok); res.writeHead(204); return res.end(); }
    if (p === '/auth/v1/user') return live ? send(res, 200, { id: me.id, email: live.email }) : send(res, 401, { msg: 'invalid JWT' });
    if (!live) return send(res, 401, { code: 'PGRST301', message: 'JWT expired' });
    if (p === '/rest/v1/rpc/is_admin') return send(res, 200, me.admin);
    if (p === '/rest/v1/rpc/admin_trainer_action') {
      if (nop3) return send(res, 404, { code: 'PGRST202', message: 'Could not find the function public.admin_trainer_action' });
      const b = await body(req); log.rpc.push({ ...b, by: live.email });
      const fail = (code, msg) => send(res, 400, { code, message: msg });
      if (!me.admin) return fail('42501', 'not_admin'); if (b.p_trainer_id === me.id) return fail('42501', 'self_review');
      const t = T.trainer_profiles.find(x => x.user_id === b.p_trainer_id); if (!t) return fail('P0002', 'not_found');
      const n = (b.p_note || '').trim() || null; if (n && n.length > 1000) return fail('22023', 'note_too_long');
      const bad = () => fail('P0001', 'invalid_transition:' + t.status), need = () => (n ? null : fail('22023', 'note_required'));
      let ns = t.status, na = t.is_active; const a = b.p_action;
      if (a === 'approve') { if (!['pending', 'resubmission_requested', 'rejected'].includes(t.status)) return bad(); ns = 'verified'; na = b.p_activate === true; }
      else if (a === 'reject') { if (!['pending', 'resubmission_requested'].includes(t.status)) return bad(); if (!n) return need(); ns = 'rejected'; na = false; }
      else if (a === 'request_resubmission') { if (t.status !== 'pending') return bad(); if (!n) return need(); ns = 'resubmission_requested'; na = false; }
      else if (a === 'suspend') { if (t.status !== 'verified') return bad(); if (!n) return need(); ns = 'suspended'; na = false; }
      else if (a === 'reactivate') { if (t.status !== 'suspended') return bad(); ns = 'verified'; na = true; }
      else if (a === 'activate') { if (t.status !== 'verified' || t.is_active) return bad(); na = true; }
      else return fail('22023', 'invalid_action');
      T.trainer_verification_events.push({ id: randomUUID(), trainer_id: t.user_id, admin_id: me.id, admin_email: live.email, action: a, from_status: t.status, to_status: ns, note: n, created_at: new Date().toISOString() });
      Object.assign(t, { status: ns, is_active: na, reviewed_by: me.id, reviewed_at: new Date().toISOString(), review_note: n ?? t.review_note, verified_at: a === 'approve' ? new Date().toISOString() : t.verified_at });
      return send(res, 200, { status: ns, is_active: na });
    }

    const aud = (action, type, id, label, details, note) => T.admin_audit_log.push({ id: randomUUID(), admin_id: me.id, admin_email: live.email, action, target_type: type, target_id: id, target_label: label, details, note, created_at: new Date().toISOString() });
    const P4RPC = ['admin_client_action', 'admin_link_client', 'admin_unlink_client'].find(n => p === '/rest/v1/rpc/' + n);
    if (P4RPC) {
      if (nop4) return send(res, 404, { code: 'PGRST202', message: 'Could not find the function public.' + P4RPC });
      const b = await body(req); log.rpc.push({ fn: P4RPC, ...b, by: live.email });
      const fail = (code, msg) => send(res, 400, { code, message: msg });
      if (!me.admin) return fail('42501', 'not_admin');
      const n = (b.p_note || '').trim() || null; if (n && n.length > 1000) return fail('22023', 'note_too_long');
      const c = T.profiles.find(x => x.id === b.p_client_id && x.role === 'client'); const cur = c && T.client_trainer_links.find(l => l.client_id === c.id && !l.ended_at); const label = c && (c.full_name || c.email);
      if (P4RPC === 'admin_client_action') {
        if (b.p_client_id === me.id) return fail('42501', 'self_action'); if (!c) return fail('P0002', 'client_not_found');
        const bad = () => fail('P0001', 'invalid_transition:' + c.account_status); let ns;
        if (b.p_action === 'activate') { if (c.account_status === 'active') return bad(); ns = 'active'; }
        else if (b.p_action === 'suspend') { if (c.account_status !== 'active') return bad(); if (!n) return fail('22023', 'note_required'); ns = 'suspended'; }
        else if (b.p_action === 'deactivate') { if (c.account_status === 'deactivated') return bad(); if (!n) return fail('22023', 'note_required'); ns = 'deactivated'; }
        else return fail('22023', 'invalid_action');
        aud('client_' + b.p_action, 'client', c.id, label, { from: c.account_status, to: ns }, n); c.account_status = ns; let ended = 0;
        if (ns === 'deactivated' && cur) { Object.assign(cur, { ended_at: new Date().toISOString(), ended_by: me.id, ended_by_email: live.email, ended_reason: 'client_deactivated' }); ended = 1; aud('link_end_on_deactivate', 'link', c.id, label, { links_ended: 1 }, n); }
        return send(res, 200, { account_status: ns, links_ended: ended });
      }
      if (!c) return fail('P0002', 'client_not_found');
      if (P4RPC === 'admin_unlink_client') {
        if (!cur) return fail('P0001', 'not_linked');
        Object.assign(cur, { ended_at: new Date().toISOString(), ended_by: me.id, ended_by_email: live.email, ended_reason: 'unlinked', note: n ?? cur.note }); aud('link_unlink', 'link', c.id, label, { from_trainer: cur.trainer_id }, n); return send(res, 200, { unlinked: true });
      }
      if (c.account_status !== 'active') return fail('P0001', 'client_not_active');
      const t = T.trainer_profiles.find(x => x.user_id === b.p_trainer_id); if (!t) return fail('P0002', 'trainer_not_found');
      if (t.status !== 'verified') return fail('P0001', 'trainer_not_verified'); if (!t.is_active) return fail('P0001', 'trainer_not_active');
      if (cur && cur.trainer_id === t.user_id) return fail('P0001', 'already_linked');
      const tl = T.profiles.find(x => x.id === t.user_id); if (cur) Object.assign(cur, { ended_at: new Date().toISOString(), ended_by: me.id, ended_by_email: live.email, ended_reason: 'reassigned' });
      T.client_trainer_links.push({ id: randomUUID(), client_id: c.id, trainer_id: t.user_id, started_at: new Date().toISOString(), assigned_by: me.id, assigned_by_email: live.email, note: n, ended_at: null, ended_by: null, ended_by_email: null, ended_reason: null });
      const act = cur ? 'link_reassign' : 'link_assign'; aud(act, 'link', c.id, label, { from_trainer: cur?.trainer_id ?? null, to_trainer: t.user_id, to_trainer_name: tl?.full_name }, n);
      return send(res, 200, { action: act, trainer_id: t.user_id });
    }
    const P5RPC = ['admin_moderate_content', 'admin_member_action', 'admin_resolve_report', 'admin_group_save', 'admin_group_delete', 'admin_group_member'].find(n => p === '/rest/v1/rpc/' + n);
    if (P5RPC) {
      if (nop5) return send(res, 404, { code: 'PGRST202', message: 'Could not find the function public.' + P5RPC });
      const b = await body(req); log.rpc.push({ fn: P5RPC, ...b, by: live.email });
      const fail = (code, msg) => send(res, 400, { code, message: msg }), E = (code, msg) => ({ err: [code, msg] }), now = () => new Date().toISOString();
      if (!me.admin) return fail('42501', 'not_admin');
      const n = (b.p_note || '').trim() || null; if (n && n.length > 1000) return fail('22023', 'note_too_long');
      const mlog = (action, type, target, user, label, snap, report, details, note) => T.moderation_log.push({ id: randomUUID(), admin_id: me.id, admin_email: live.email, action, target_type: type, target_id: target, target_user_id: user, target_label: label, content_snapshot: snap, report_id: report, details, note, created_at: now() });
      const moderate = (type, id, action, note) => {
        if (!['post', 'comment'].includes(type) || !['remove', 'restore'].includes(action)) return E('22023', 'invalid_action'); if (action === 'remove' && !note) return E('22023', 'note_required');
        const it = (type === 'post' ? T.posts : T.post_comments).find(x => x.id === id && T.profiles.find(u => u.id === x.author_id)?.role === 'client'); if (!it) return E('P0002', 'content_not_found');
        if (action === 'remove') {
          if (it.status === 'removed') return E('P0001', 'invalid_transition:removed');
          Object.assign(it, { status_before_removal: it.status, status: 'removed', removed_at: now(), removed_by: me.id, removed_by_email: live.email, removal_note: note }); let k = 0;
          for (const r of T.reports) if (r.target_type === type && r.target_id === id && ['pending', 'reviewing'].includes(r.status)) { Object.assign(r, { status: 'resolved', action_taken: 'remove_content', reviewed_by: me.id, reviewed_by_email: live.email, reviewed_at: now(), moderation_note: r.moderation_note ?? note }); k++; }
          mlog(type + '_removed', type, id, it.author_id, (it.content || '').slice(0, 60), it.content, null, { reports_resolved: k }, note); return { ok: { status: 'removed', reports_resolved: k } };
        }
        if (it.status !== 'removed') return E('P0001', 'invalid_transition:' + it.status);
        const ns = ['published', 'flagged'].includes(it.status_before_removal) ? it.status_before_removal : 'published';
        Object.assign(it, { status: ns, status_before_removal: null, removed_at: null, removed_by: null, removed_by_email: null, removal_note: null });
        mlog(type + '_restored', type, id, it.author_id, (it.content || '').slice(0, 60), it.content, null, { to: ns }, note); return { ok: { status: ns, reports_resolved: 0 } };
      };
      const member = (uid, action, note, reportId) => {
        if (uid === me.id) return E('42501', 'self_action'); if (!['warn', 'suspend', 'block', 'reactivate'].includes(action)) return E('22023', 'invalid_action');
        const c = T.profiles.find(x => x.id === uid && x.role === 'client'); if (!c) return E('P0002', 'member_not_found'); if (['warn', 'suspend', 'block'].includes(action) && !note) return E('22023', 'note_required');
        const from = c.community_status; let ns = from;
        if (action === 'suspend') { if (from !== 'active') return E('P0001', 'invalid_transition:' + from); ns = 'suspended'; }
        else if (action === 'block') { if (from === 'blocked') return E('P0001', 'invalid_transition:' + from); ns = 'blocked'; }
        else if (action === 'reactivate') { if (from === 'active') return E('P0001', 'invalid_transition:' + from); ns = 'active'; }
        c.community_status = ns; mlog('user_' + { warn: 'warned', suspend: 'suspended', block: 'blocked', reactivate: 'reactivated' }[action], 'user', uid, uid, c.full_name || c.email, null, reportId, { from, to: ns }, note); return { ok: { community_status: ns } };
      };
      let out;
      if (P5RPC === 'admin_moderate_content') out = moderate(b.p_type, b.p_id, b.p_action, n);
      else if (P5RPC === 'admin_member_action') out = member(b.p_user_id, b.p_action, n, b.p_report_id ?? null);
      else if (P5RPC === 'admin_resolve_report') {
        const dec = b.p_decision, r = T.reports.find(x => x.id === b.p_report_id);
        if (!['review', 'dismiss', 'remove_content', 'warn_user', 'suspend_user', 'block_user'].includes(dec)) out = E('22023', 'invalid_action');
        else if (!r) out = E('P0002', 'report_not_found'); else if (['resolved', 'dismissed'].includes(r.status)) out = E('P0001', 'report_closed');
        else if (dec === 'review' && r.status !== 'pending') out = E('P0001', 'invalid_transition:' + r.status);
        else if (['remove_content', 'warn_user', 'suspend_user', 'block_user'].includes(dec) && !n) out = E('22023', 'note_required');
        else {
          if (dec === 'remove_content') {
            if (!['post', 'comment'].includes(r.target_type)) out = E('P0001', 'not_applicable');
            else { const it = (r.target_type === 'post' ? T.posts : T.post_comments).find(x => x.id === r.target_id); if (!it) out = E('P0002', 'content_not_found'); else if (it.status !== 'removed') out = moderate(r.target_type, r.target_id, 'remove', n); }
          } else if (['warn_user', 'suspend_user', 'block_user'].includes(dec)) out = r.target_user_id ? member(r.target_user_id, { warn_user: 'warn', suspend_user: 'suspend', block_user: 'block' }[dec], n, r.id) : E('P0001', 'no_target_user');
          if (!out?.err) {
            const ns = dec === 'review' ? 'reviewing' : dec === 'dismiss' ? 'dismissed' : 'resolved';
            Object.assign(r, { status: ns, action_taken: ['review', 'dismiss'].includes(dec) ? r.action_taken : dec, moderation_note: n ?? r.moderation_note, reviewed_by: me.id, reviewed_by_email: live.email, reviewed_at: now() });
            mlog(dec === 'review' ? 'report_reviewing' : dec === 'dismiss' ? 'report_dismissed' : 'report_resolved', 'report', r.id, r.target_user_id, r.target_type + ' report', null, r.id, { decision: dec, target_type: r.target_type, target_id: r.target_id, reason: r.reason }, n);
            out = { ok: { status: ns, decision: dec } };
          }
        }
      }
      else if (P5RPC === 'admin_group_save') {
        const nm = (b.p_name || '').trim(), ds = (b.p_description || '').trim() || null;
        if (nm.length < 2 || nm.length > 60) out = E('22023', 'name_invalid'); else if (ds && ds.length > 500) out = E('22023', 'description_too_long');
        else if (T.community_groups.some(g => g.id !== b.p_id && g.name.trim().toLowerCase() === nm.toLowerCase())) out = E('P0001', 'name_taken');
        else if (!b.p_id) { const id = randomUUID(); T.community_groups.push({ id, name: nm, description: ds, created_by: me.id, created_at: now(), updated_at: now() }); mlog('group_created', 'group', id, null, nm, null, null, { description: ds }, null); out = { ok: { id } }; }
        else { const g = T.community_groups.find(x => x.id === b.p_id); if (!g) out = E('P0002', 'group_not_found'); else { const old = { ...g }; Object.assign(g, { name: nm, description: ds, updated_at: now() }); mlog('group_edited', 'group', g.id, null, nm, null, null, { old_name: old.name, old_description: old.description, description: ds }, null); out = { ok: { id: g.id } }; } }
      } else if (P5RPC === 'admin_group_delete') {
        const g = T.community_groups.find(x => x.id === b.p_id);
        if (!n) out = E('22023', 'note_required'); else if (!g) out = E('P0002', 'group_not_found');
        else { const mc = T.group_members.filter(m => m.group_id === g.id).length, pc_ = T.posts.filter(x => x.group_id === g.id).length; mlog('group_deleted', 'group', g.id, null, g.name, null, null, { description: g.description, members_removed: mc, posts_kept: pc_ }, n);
          T.group_members = T.group_members.filter(m => m.group_id !== g.id); T.posts.forEach(x => { if (x.group_id === g.id) x.group_id = null; }); T.community_groups = T.community_groups.filter(x => x.id !== g.id); out = { ok: { deleted: true, members_removed: mc, posts_kept: pc_ } }; }
      } else {
        const g = T.community_groups.find(x => x.id === b.p_group_id), c = T.profiles.find(x => x.id === b.p_user_id && x.role === 'client'), has = T.group_members.some(m => m.group_id === b.p_group_id && m.user_id === b.p_user_id);
        if (!['add', 'remove'].includes(b.p_action)) out = E('22023', 'invalid_action'); else if (!g) out = E('P0002', 'group_not_found'); else if (!c) out = E('P0002', 'member_not_found');
        else if (b.p_action === 'add') { if (c.account_status !== 'active' || c.community_status !== 'active') out = E('P0001', 'member_not_eligible'); else if (has) out = E('P0001', 'already_member'); else { T.group_members.push({ group_id: g.id, user_id: c.id, joined_at: now(), added_by: me.id }); mlog('member_added', 'group', g.id, c.id, g.name, null, null, { member: c.full_name || c.email }, null); out = { ok: { ok: true } }; } }
        else if (!has) out = E('P0001', 'not_member'); else { T.group_members = T.group_members.filter(m => !(m.group_id === g.id && m.user_id === c.id)); mlog('member_removed', 'group', g.id, c.id, g.name, null, null, { member: c.full_name || c.email }, null); out = { ok: { ok: true } }; }
      }
      return out.err ? fail(...out.err) : send(res, 200, out.ok);
    }
    const P6RPC = ['admin_complaint_mark_read', 'admin_complaint_reply', 'admin_complaint_status', 'admin_complaint_priority', 'admin_complaint_note', 'admin_send_announcement', 'admin_cancel_announcement'].find(n => p === '/rest/v1/rpc/' + n);
    if (P6RPC) {
      if (nop6) return send(res, 404, { code: 'PGRST202', message: 'Could not find the function public.' + P6RPC });
      const b = await body(req); log.rpc.push({ fn: P6RPC, ...b, by: live.email });
      const fail = (code, msg) => send(res, 400, { code, message: msg }), E = (code, msg) => ({ err: [code, msg] }), now = () => new Date().toISOString();
      if (!me.admin) return fail('42501', 'not_admin');
      const n = (b.p_note || '').trim() || null; if (n && n.length > 1000) return fail('22023', 'note_too_long');
      const aud = (action, type, id, label, details, note) => T.admin_audit_log.push({ id: randomUUID(), admin_id: me.id, admin_email: live.email, action, target_type: type, target_id: id, target_label: label, details, note, created_at: now() });
      const chist = (cid, event, details, note) => T.support_history.push({ id: randomUUID(), complaint_id: cid, event, actor_id: me.id, actor_email: live.email, actor_kind: 'admin', details, note, created_at: now() });
      const lbl = (c) => c.subject.slice(0, 60) + ' (' + (pr(c.user_id)?.full_name || pr(c.user_id)?.email || 'unknown user') + ')';
      const notify = (c, kind, title, message) => T.user_notifications.push({ id: randomUUID(), user_id: c.user_id, kind, title, message, announcement_id: null, complaint_id: c.id, deliver_at: now(), delivered_at: null, read_at: null, created_at: now() });
      const cx = P6RPC.startsWith('admin_complaint') ? T.support_complaints.find(x => x.id === b.p_id) : null;
      let out;
      if (P6RPC.startsWith('admin_complaint') && !cx) out = E('P0002', 'complaint_not_found');
      else if (P6RPC === 'admin_complaint_mark_read') { cx.admin_unread = false; out = { ok: null }; }
      else if (P6RPC === 'admin_complaint_reply') {
        const bd = (b.p_body || '').trim();
        if (!bd) out = E('22023', 'body_required'); else if (bd.length > 4000) out = E('22023', 'body_too_long'); else if (cx.status === 'closed') out = E('P0001', 'complaint_closed');
        else { T.support_replies.push({ id: randomUUID(), complaint_id: cx.id, author_id: me.id, author_kind: 'admin', author_email: live.email, body: bd, is_note: false, created_at: now() }); const moved = cx.status === 'open'; if (moved) cx.status = 'in_progress'; cx.admin_unread = false;
          chist(cx.id, 'reply', { status_moved: moved }, bd.slice(0, 200)); if (moved) chist(cx.id, 'status_changed', { from: 'open', to: 'in_progress', automatic: true }, null);
          notify(cx, 'complaint_reply', 'New reply to your request', `Support replied to "${cx.subject}": ${bd.slice(0, 300)}`); aud('complaint_reply', 'complaint', cx.id, lbl(cx), { status_moved: moved }, bd.slice(0, 200)); out = { ok: { status: cx.status } }; }
      } else if (P6RPC === 'admin_complaint_status') {
        const st = b.p_status;
        if (!['open', 'in_progress', 'resolved', 'closed'].includes(st)) out = E('22023', 'invalid_action'); else if (cx.status === 'closed' || cx.status === st) out = E('P0001', 'invalid_transition:' + cx.status);
        else if (st === 'open' && cx.status !== 'resolved') out = E('P0001', 'invalid_transition:' + cx.status); else if (['resolved', 'closed'].includes(st) && !n) out = E('22023', 'note_required');
        else { const from = cx.status; cx.status = st; cx.admin_unread = false; if (st === 'resolved') cx.resolved_at = now(); if (['open', 'in_progress'].includes(st)) cx.resolved_at = null; if (st === 'closed') cx.closed_at = now(); if (['resolved', 'closed'].includes(st)) cx.resolution_note = n;
          chist(cx.id, 'status_changed', { from, to: st }, n); const msg = { in_progress: 'is being looked at', resolved: 'was marked as resolved', closed: 'was closed', open: 'was re-opened' }[st];
          notify(cx, 'complaint_status', 'Your request ' + msg, `"${cx.subject}" ${msg}.${n ? ' ' + n : ''}`); aud('complaint_' + st, 'complaint', cx.id, lbl(cx), { from, to: st }, n); out = { ok: { status: st } }; }
      } else if (P6RPC === 'admin_complaint_priority') {
        if (!['low', 'normal', 'high', 'urgent'].includes(b.p_priority)) out = E('22023', 'invalid_action'); else if (cx.status === 'closed' || cx.priority === b.p_priority) out = E('P0001', 'invalid_transition:' + cx.status);
        else { const from = cx.priority; cx.priority = b.p_priority; cx.admin_unread = false; chist(cx.id, 'priority_changed', { from, to: b.p_priority }, n); aud('complaint_priority', 'complaint', cx.id, lbl(cx), { from, to: b.p_priority }, n); out = { ok: { priority: b.p_priority } }; }
      } else if (P6RPC === 'admin_complaint_note') {
        if (!n) out = E('22023', 'note_required'); else { T.support_replies.push({ id: randomUUID(), complaint_id: cx.id, author_id: me.id, author_kind: 'admin', author_email: live.email, body: n, is_note: true, created_at: now() }); chist(cx.id, 'note', null, n.slice(0, 200)); aud('complaint_note', 'complaint', cx.id, lbl(cx), null, n.slice(0, 200)); out = { ok: { ok: true } }; }
      } else if (P6RPC === 'admin_send_announcement') {
        const t = (b.p_title || '').trim(), m = (b.p_message || '').trim(); let when = b.p_scheduled_for ? new Date(b.p_scheduled_for) : null; if (when && when <= new Date(Date.now() + 60000)) when = null;
        if (t.length < 2 || t.length > 120) out = E('22023', 'title_invalid'); else if (m.length < 1 || m.length > 2000) out = E('22023', 'message_invalid');
        else if (!['announcement', 'important', 'update'].includes(b.p_kind) || !['all_clients', 'all_trainers', 'selected'].includes(b.p_audience)) out = E('22023', 'invalid_action');
        else if (when && when > new Date(Date.now() + 366 * 864e5)) out = E('22023', 'schedule_invalid');
        else {
          let ids; const act = (x) => x.account_status === 'active';
          if (b.p_audience === 'all_clients') ids = T.profiles.filter(x => x.role === 'client' && act(x)).map(x => x.id); else if (b.p_audience === 'all_trainers') ids = T.profiles.filter(x => x.role === 'trainer' && act(x)).map(x => x.id);
          else { ids = [...new Set(b.p_user_ids || [])]; if (!ids.length) out = E('22023', 'no_recipients'); else if (ids.length > 200) out = E('22023', 'too_many_recipients'); else if (ids.some(i => !T.profiles.some(x => x.id === i && act(x)))) out = E('22023', 'recipient_invalid'); }
          if (!out) { if (!ids.length) out = E('22023', 'no_recipients'); else { const id = randomUUID();
            T.announcements.push({ id, title: t, message: m, kind: b.p_kind, audience: b.p_audience, status: 'active', scheduled_for: when ? when.toISOString() : null, recipient_count: ids.length, created_by: me.id, created_by_email: live.email, created_at: now(), cancelled_at: null, cancel_note: null });
            for (const u of ids) T.user_notifications.push({ id: randomUUID(), user_id: u, kind: b.p_kind, title: t, message: m, announcement_id: id, complaint_id: null, deliver_at: when ? when.toISOString() : now(), delivered_at: null, read_at: null, created_at: now() });
            aud(when ? 'announcement_scheduled' : 'announcement_sent', 'announcement', id, t.slice(0, 80), { audience: b.p_audience, kind: b.p_kind, recipients: ids.length, scheduled_for: when ? when.toISOString() : null }, null); out = { ok: { id, recipients: ids.length, scheduled: !!when } }; } }
        }
      } else {
        const a = T.announcements.find(x => x.id === b.p_id);
        if (!a) out = E('P0002', 'announcement_not_found'); else if (a.status === 'cancelled' || !a.scheduled_for || new Date(a.scheduled_for) <= new Date()) out = E('P0001', 'not_cancellable');
        else { const k = T.user_notifications.filter(x => x.announcement_id === a.id).length; T.user_notifications = T.user_notifications.filter(x => x.announcement_id !== a.id); Object.assign(a, { status: 'cancelled', cancelled_at: now(), cancel_note: n }); aud('announcement_cancelled', 'announcement', a.id, a.title.slice(0, 80), { recipients_removed: k }, n); out = { ok: { cancelled: true, recipients_removed: k } }; }
      }
      return out.err ? fail(...out.err) : out.ok === null ? (res.writeHead(204), res.end()) : send(res, 200, out.ok);
    }

    // ---- Phase 7 (analytics, reports, activity log) ----
    const P7RPC = ['admin_log_session', 'admin_log_report_export', 'admin_analytics_summary', 'admin_activity_series', 'admin_community_profile'].find(n => p === '/rest/v1/rpc/' + n);
    if (P7RPC) {
      if (nop7) return send(res, 404, { code: 'PGRST202', message: 'Could not find the function public.' + P7RPC });
      const b = await body(req); log.rpc.push({ fn: P7RPC, ...b, by: live.email }); const fail = (code, msg) => send(res, 400, { code, message: msg });
      if (!me.admin) return fail('42501', 'not_admin');
      const aud = (action, type, id, label, details) => T.admin_audit_log.push({ id: randomUUID(), admin_id: me.id, admin_email: live.email, admin_name: null, action, target_type: type, target_id: id, target_label: label, details, note: null, created_at: new Date().toISOString() });
      if (P7RPC === 'admin_log_session') { if (!['login', 'logout'].includes(b.p_event)) return fail('22023', 'invalid_action'); aud('admin_' + b.p_event, 'session', me.id, live.email, null); res.writeHead(204); return res.end(); }
      if (P7RPC === 'admin_log_report_export') { if (!['daily', 'weekly', 'monthly'].includes(b.p_period) || !b.p_from || !b.p_to) return fail('22023', 'invalid_action'); aud('report_exported', 'report', null, `${b.p_period} report ${b.p_from} to ${b.p_to}`, { period: b.p_period, from: b.p_from, to: b.p_to, rows: b.p_rows }); res.writeHead(204); return res.end(); }
      if (P7RPC === 'admin_analytics_summary') return send(res, 200, summary7());
      const D = (x) => /^\d{4}-\d{2}-\d{2}$/.test(x || '') ? x : null, day = (x) => new Date(x + 'T00:00:00Z'), iso = (d) => d.toISOString().slice(0, 10);
      const from = D(b.p_from), to = D(b.p_to); if (!from || !to || from > to) return fail('22023', 'invalid_range'); if ((day(to) - day(from)) / 864e5 > 3700) return fail('22023', 'range_too_large');
      const lo = day(from).getTime(), hi = day(to).getTime() + 864e5, within = (ts) => { const t = new Date(ts).getTime(); return t >= lo && t < hi; };
      if (P7RPC === 'admin_community_profile') {
        const ev = [...T.posts.filter(x => pr(x.author_id)?.role === 'client'), ...T.post_comments.filter(x => pr(x.author_id)?.role === 'client')].filter(x => within(x.created_at)), out = [];
        for (let h = 0; h < 24; h++) out.push({ kind: 'hour', slot: h, n: ev.filter(x => new Date(x.created_at).getUTCHours() === h).length });
        for (let d = 0; d < 7; d++) out.push({ kind: 'dow', slot: d, n: ev.filter(x => new Date(x.created_at).getUTCDay() === d).length });
        return send(res, 200, out);
      }
      if (!['day', 'week', 'month'].includes(b.p_bucket)) return fail('22023', 'invalid_action');
      const key = (ts) => { const d = new Date(ts), u = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())); if (b.p_bucket === 'week') u.setUTCDate(u.getUTCDate() - ((u.getUTCDay() + 6) % 7)); if (b.p_bucket === 'month') u.setUTCDate(1); return iso(u); };
      const keys = []; { let c = new Date(day(key(day(from)))); while (c <= day(to)) { keys.push(iso(c)); if (b.p_bucket === 'day') c.setUTCDate(c.getUTCDate() + 1); else if (b.p_bucket === 'week') c.setUTCDate(c.getUTCDate() + 7); else c.setUTCMonth(c.getUTCMonth() + 1); } }
      if (keys.length > 400) return fail('22023', 'range_too_large');
      const cli = (id) => pr(id)?.role === 'client', mod = T.moderation_log || [];
      const src = { trainer_registrations: T.trainer_profiles, trainer_approvals: T.trainer_verification_events.filter(x => x.action === 'approve'), trainer_rejections: T.trainer_verification_events.filter(x => x.action === 'reject'),
        client_registrations: T.profiles.filter(x => x.role === 'client'), posts: T.posts.filter(x => cli(x.author_id)), comments: T.post_comments.filter(x => cli(x.author_id)),
        likes: T.post_likes.filter(l => cli(T.posts.find(x => x.id === l.post_id)?.author_id)), reports: T.reports.filter(r => ['post', 'comment', 'user'].includes(r.target_type)),
        content_removed: mod.filter(x => ['post_removed', 'comment_removed'].includes(x.action)), complaints: T.support_complaints, complaints_resolved: T.support_history.filter(x => x.event === 'status_changed' && x.details?.to === 'resolved'),
        admin_actions: activity7().filter(x => x.category !== 'session') };
      return send(res, 200, keys.map(k => ({ bucket: k, ...Object.fromEntries(Object.entries(src).map(([m, rows]) => [m, rows.filter(x => within(x.created_at) && key(x.created_at) === k).length])) })));
    }
    const so = p.match(/^\/storage\/v1\/object\/authenticated\/(?:trainer-certificates|community-media)\/(.+)$/);
    if (so) { const path = decodeURIComponent(so[1]); log.storageFetches.push({ path, by: live.email }); const o = OBJ[path] || OBJ_EXTRA[path]; if (!me.admin || !o) return send(res, 400, { error: 'not_found', message: 'Object not found' }); res.writeHead(200, { 'Content-Type': o[1], 'Content-Length': o[0].length }); return res.end(o[0]); }
    const m = p.match(/^\/rest\/v1\/(\w+)$/); if (!m) return send(res, 404, {});
    const name = m[1];
    if (missing.includes(name) || !(name in T || name in VIEWS) || (nop3 && P3.includes(name)) || (nop4 && P4.includes(name)) || (nop5 && P5.includes(name)) || (nop6 && P6.includes(name)) || (nop7 && P7.includes(name))) return send(res, 404, { code: 'PGRST205', message: `Could not find the table 'public.${name}' in the schema cache` });
    if (!me.admin) return send(res, 200, [], { 'Content-Range': '*/0' });   // RLS: non-admins see nothing
    let rows = name in VIEWS ? VIEWS[name]() : [...T[name]];
    for (const [k, v] of u.searchParams) {
      if (['select', 'order'].includes(k)) continue;
      if (k === 'or') { const conds = v.replace(/^\(|\)$/g, '').split(',').map(c => { const [col, op, ...r] = c.split('.'); return { col, op, val: r.join('.') }; }); rows = rows.filter(r => conds.some(c => match(r[c.col], c.op, c.val))); continue; }
      const [op, ...r] = v.split('.'); rows = rows.filter(x => match(x[k], op, r.join('.')));
    }
    const [oc, od] = (u.searchParams.get('order') || 'created_at.desc').split('.'); const key = [oc, 'created_at', 'started_at', 'uploaded_at'].find(k => rows[0] && k in rows[0]) || oc;
    rows.sort((a, b) => (od === 'asc' ? 1 : -1) * String(a[key] ?? '').localeCompare(String(b[key] ?? '')));
    const [from, to] = (req.headers.range || '0-999').split('-').map(Number), total = rows.length;
    const sel = topSplit(u.searchParams.get('select') || '*'); const emb = sel.find(s => s.startsWith('profiles('));
    let out = rows.slice(from, to + 1).map(r => {
      let o = sel.includes('*') ? { ...r } : Object.fromEntries(sel.filter(c => !c.includes('(') && c in r).map(c => [c, r[c]]));
      if (emb) { const pr = T.profiles.find(x => x.id === (r.user_id || r.author_id)); const cols = emb.slice(9, -1).split(','); o.profiles = pr ? Object.fromEntries(cols.map(c => [c, pr[c]])) : null; }
      return o; });
    send(res, 200, out, { 'Content-Range': `${total ? from : '*'}-${Math.min(to, total - 1)}/${total}` });
  });
  return new Promise(r => srv.listen(port, () => r({ srv, log, T, OBJ, close: () => srv.close() })));
}
