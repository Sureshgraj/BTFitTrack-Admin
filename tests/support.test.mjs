// Phase 6 complaints + notifications tests (server side) against the mock Supabase.  Run: npm run test:support
import { boot, ok, summary } from './helpers.mjs';
import { IDS, CIDS } from './mock-supabase.mjs';
const json = (r) => r.json();
let s = await boot(54431, 5231); let C = await s.asAdmin();
const G = (p) => s.req(p, C), P = (p, body) => s.post(p, C, body);
const F = '/api/support/complaints', A = '/api/notifications/announcements';

console.log('Not signed in / not an admin');
for (const [m, p] of [['GET', '/api/support/overview'], ['GET', F], ['GET', `${F}/${CIDS.q1}`], ['GET', A], ['GET', `${A}/${CIDS.a1}`], ['GET', '/api/notifications/recipients'],
  ['POST', `${F}/${CIDS.q1}/reply`], ['POST', `${F}/${CIDS.q1}/status`], ['POST', `${F}/${CIDS.q1}/priority`], ['POST', `${F}/${CIDS.q1}/note`], ['POST', `${F}/${CIDS.q1}/read`], ['POST', A], ['POST', `${A}/${CIDS.a2}/cancel`]]) {
  const r = await s.req(p, { method: m, body: m === 'POST' ? '{"note":"x"}' : undefined }); ok(r.status === 401, `${m} ${p.slice(5, 45)} → 401`);
}
ok((await s.login('client@example.test')).status === 401 && (await s.login('vera@example.test')).status === 401, 'clients and trainers cannot sign in to the admin site');

console.log('Dashboard numbers come from the data');
let o = await json(await G('/api/support/overview'));
ok(o.stats.total.value === 6 && o.stats.pending.value === 4 && o.stats.resolved.value === 1 && o.stats.closed.value === 1 && o.stats.unread.value === 2, 'total 6, pending 4, resolved 1, closed 1, unread 2');
ok(o.stats.urgent.value === 1 && o.stats.awaiting.value === 3 && o.stats.open.value === 3 && o.stats.in_progress.value === 1, 'urgent / awaiting reply / open / in progress counts');
ok(o.latest.rows.length === 6 && o.latest.rows[0].subject === 'My trainer never replies', 'latest complaints newest first');
ok((await json(await G('/api/overview'))).stats.complaints.value === 2, 'main dashboard overview carries the unread-complaints count');

console.log('Complaint list: name, role, category, description, date, status + filters');
let l = await json(await G(F));
ok(l.total === 6 && l.size === 20 && l.counts.all === 6 && l.counts.open === 3 && l.counts.in_progress === 1 && l.counts.resolved === 1 && l.counts.closed === 1, 'all 6 with tab counts');
const q2 = l.rows.find(x => x.id === CIDS.q2);
ok(q2.user_name === 'Vera Verified' && q2.user_role === 'trainer' && q2.category === 'technical' && q2.description.includes('PDF') && q2.created_at && q2.status === 'in_progress' && q2.priority === 'high', 'row has user name, role, category, description, date, status, priority');
ok(!JSON.stringify(l).includes('Internal:'), 'internal notes are never part of the list');
const cnt = async (qs) => (await json(await G(F + '?' + qs))).total;
ok(await cnt('role=trainer') === 2 && await cnt('role=client') === 4, 'filter by role');
ok(await cnt('category=trainer') === 1 && await cnt('category=account') === 1 && await cnt('category=other') === 1, 'filter by category');
ok(await cnt('priority=urgent') === 1 && await cnt('priority=low') === 2, 'filter by priority');
ok(await cnt('status=open') === 3 && await cnt('status=closed') === 1, 'filter by status');
ok(await cnt('unread=1') === 2, 'filter unread');
ok(await cnt('role=client&status=open') === 2 && await cnt('role=trainer&priority=high&category=technical') === 1, 'filters combine');
ok(await cnt('q=crashes') === 1 && await cnt('q=vera') === 2, 'search subject / user');
ok(await cnt('q=nomatchxyz') === 0, 'no match → 0 (empty state)');
ok((await json(await G(F + '?role=client'))).counts.all === 4, 'tab counts respect the other filters');
ok(await cnt('role=admin') === 6 && await cnt('status=evil') === 6 && (await G(F + '?q=%27%29%3Bdrop%20table')).status === 200 && await cnt("q=%27%29%3Bdrop") === 0, 'unknown filter values are ignored; injection characters are stripped (harmless, no error)');

console.log('Complaint detail: conversation, notes, history');
let d = await json(await G(`${F}/${CIDS.q2}`));
ok(d.complaint.subject.includes('certificate') && d.complaint.user_email === 'vera@example.test', 'detail');
ok(d.replies.rows.length === 4 && d.replies.rows.filter(x => x.is_note).length === 1 && d.replies.rows[0].created_at < d.replies.rows[3].created_at, 'replies + internal note, oldest first');
ok(d.history.rows.length === 5 && d.history.rows[0].event === 'created', 'history, oldest first');
ok((await G(`${F}/${IDS.c1}`)).status === 404, 'unknown complaint → 404');
ok((await G(`${F}/not-a-uuid`)).status === 400, 'bad id → 400');

console.log('Reading marks a complaint as read');
ok((await P(`${F}/${CIDS.q1}/read`, {})).status === 200 && (await json(await G('/api/support/overview'))).stats.unread.value === 1, 'unread 2 → 1');

console.log('Reply');
let r = await P(`${F}/${CIDS.q5}/reply`, { body: '   ' }); ok(r.status === 400, 'empty reply refused');
r = await P(`${F}/${CIDS.q5}/reply`, { body: 'x'.repeat(4001) }); ok(r.status === 400, 'over-long reply refused');
r = await P(`${F}/${CIDS.q5}/reply`, { body: 42 }); ok(r.status === 400, 'non-string reply refused');
r = await P(`${F}/${CIDS.q5}/reply`, { body: 'We are contacting your trainer today.' }); let j = await json(r);
ok(r.status === 200 && j.status === 'in_progress', 'reply stored and open → in progress');
d = await json(await G(`${F}/${CIDS.q5}`));
ok(d.replies.rows.length === 1 && d.replies.rows[0].author_kind === 'admin' && d.replies.rows[0].author_email === 'admin@example.test' && !d.replies.rows[0].is_note, 'reply recorded with the admin');
ok(d.history.rows.some(x => x.event === 'reply') && d.history.rows.some(x => x.event === 'status_changed' && x.details.automatic), 'history shows the reply and the automatic status change');
ok(s.mock.T.user_notifications.some(n => n.user_id === IDS.c4 && n.kind === 'complaint_reply' && n.complaint_id === CIDS.q5), 'the user gets a notification about the reply');
ok((await P(`${F}/${CIDS.q4}/reply`, { body: 'hello' })).status === 409, 'cannot reply to a closed request');

console.log('Priority');
r = await P(`${F}/${CIDS.q1}/priority`, { priority: 'critical' }); ok(r.status === 400, 'unknown priority refused');
r = await P(`${F}/${CIDS.q1}/priority`, { priority: 'normal' }); ok(r.status === 409, 'same priority refused');
r = await P(`${F}/${CIDS.q1}/priority`, { priority: 'high', note: 'Blocks account recovery' }); ok(r.status === 200, 'priority set');
ok((await json(await G(`${F}/${CIDS.q1}`))).complaint.priority === 'high', 'priority saved');
ok((await P(`${F}/${CIDS.q4}/priority`, { priority: 'high' })).status === 409, 'closed requests cannot change priority');
ok((await P(`${F}/${CIDS.q1}/priority`, { priority: 'low', note: 'x'.repeat(1001) })).status === 400, 'note over 1000 chars refused');

console.log('Admin notes (internal, never shown to users)');
ok((await P(`${F}/${CIDS.q1}/note`, { note: '  ' })).status === 400 && (await P(`${F}/${CIDS.q1}/note`, {})).status === 400, 'empty note refused');
ok((await P(`${F}/${CIDS.q1}/note`, { note: 'Checked auth logs, user used a +alias.' })).status === 200, 'note saved');
d = await json(await G(`${F}/${CIDS.q1}`));
ok(d.replies.rows.some(x => x.is_note && x.body.includes('auth logs')), 'note appears in the admin conversation as an internal note');
ok(!s.mock.T.user_notifications.some(n => (n.message || '').includes('auth logs')), 'a note creates no user notification');

console.log('Status workflow');
r = await P(`${F}/${CIDS.q1}/status`, { status: 'done' }); ok(r.status === 400, 'unknown status refused');
r = await P(`${F}/${CIDS.q1}/status`, { status: 'open' }); ok(r.status === 409, 'Open → Open refused');
r = await P(`${F}/${CIDS.q1}/status`, { status: 'resolved' }); ok(r.status === 400, 'resolving needs a note');
r = await P(`${F}/${CIDS.q1}/status`, { status: 'in_progress' }); ok(r.status === 200, 'Open → In Progress (no note needed)');
r = await P(`${F}/${CIDS.q1}/status`, { status: 'open' }); ok(r.status === 409, 'In Progress → Open refused (only a resolved request can be re-opened)');
r = await P(`${F}/${CIDS.q1}/status`, { status: 'resolved', note: 'Email change explained to the user' }); ok(r.status === 200, 'In Progress → Resolved with a note');
d = await json(await G(`${F}/${CIDS.q1}`));
ok(d.complaint.status === 'resolved' && d.complaint.resolution_note === 'Email change explained to the user' && d.complaint.resolved_at, 'resolved + note + timestamp stored');
ok(s.mock.T.user_notifications.some(n => n.user_id === IDS.c1 && n.kind === 'complaint_status' && n.message.includes('resolved')), 'the user is notified of the status change');
r = await P(`${F}/${CIDS.q1}/status`, { status: 'open', note: 'User wrote back' }); ok(r.status === 200, 'Resolved → Open (re-open)');
r = await P(`${F}/${CIDS.q1}/status`, { status: 'closed', note: 'Duplicate' }); ok(r.status === 200, 'Open → Closed');
ok((await P(`${F}/${CIDS.q1}/status`, { status: 'in_progress' })).status === 409, 'Closed is final');
ok((await P(`${F}/${CIDS.q1}/note`, { note: 'Late note' })).status === 200, 'admins may still add internal notes to a closed request');
d = await json(await G(`${F}/${CIDS.q1}`)); const ev = d.history.rows.map(x => x.event);
ok(ev.includes('priority_changed') && ev.includes('note') && ev.filter(e => e === 'status_changed').length === 4, 'history lists priority, note and every status change');
ok(d.history.rows.every(x => x.actor_email), 'every history entry names who did it');
ok((await P(`${F}/${CIDS.q2}/status`, { status: 'resolved', note: 'ok' })).status === 200 && (await P(`${F}/${IDS.c1}/status`, { status: 'closed', note: 'x' })).status === 404, 'unknown complaint id → 404');
ok((await s.req(`${F}/${CIDS.q1}/status`, { method: 'POST', ...C, headers: { ...C.headers, 'Content-Type': 'text/plain' }, body: '{}' })).status === 415, 'JSON content-type required');
ok((await s.post(`${F}/${CIDS.q1}/status`, C, { status: 'closed' }, { Origin: 'http://evil.example' })).status === 403, 'cross-site POST refused');

console.log('Announcements: validation');
const body = { title: 'Gym closed Monday', message: 'The gym is closed for maintenance.', kind: 'important', audience: 'all_clients' };
for (const [label, patch, code] of [['no title', { title: ' ' }, 400], ['title too long', { title: 'x'.repeat(121) }, 400], ['no message', { message: '' }, 400], ['message too long', { message: 'x'.repeat(2001) }, 400], ['bad type', { kind: 'spam' }, 400], ['bad audience', { audience: 'everyone' }, 400],
  ['selected with nobody', { audience: 'selected', user_ids: [] }, 400], ['selected with junk ids', { audience: 'selected', user_ids: ['nope'] }, 400], ['selected unknown user', { audience: 'selected', user_ids: [IDS.admin.replace('a0', 'b9')] }, 400],
  ['selected non-active user', { audience: 'selected', user_ids: [IDS.c3] }, 400], ['bad date', { scheduled_for: 'not a date' }, 400], ['date too far', { scheduled_for: new Date(Date.now() + 800 * 864e5).toISOString() }, 400], ['too many recipients', { audience: 'selected', user_ids: Array.from({ length: 201 }, (_, i) => `f1000000-0000-0000-0000-${String(i).padStart(12, '0')}`) }, 400]]) {
  r = await P(A, { ...body, ...patch }); ok(r.status === code, `${label} → ${code}`);
}
ok((await json(await G(A))).total === 2, 'refused requests created nothing');

console.log('Announcements: send to all clients / all trainers / selected');
r = await P(A, body); j = await json(r); ok(r.status === 200 && j.recipients === s.mock.T.profiles.filter(x => x.role === 'client' && x.account_status === 'active').length && j.scheduled === false, `sent to all active clients (${j.recipients})`);
ok(!s.mock.T.user_notifications.some(n => n.announcement_id === j.id && n.user_id === IDS.c3), 'suspended client skipped');
const a3 = j.id;
r = await P(A, { title: 'Trainer update', message: 'New payout schedule', kind: 'update', audience: 'all_trainers' }); j = await json(r);
ok(r.status === 200 && j.recipients === s.mock.T.profiles.filter(x => x.role === 'trainer' && x.account_status === 'active').length, 'sent to all active trainers');
r = await P(A, { title: 'Hello you two', message: 'Only for you', kind: 'announcement', audience: 'selected', user_ids: [IDS.c1, IDS.c2, IDS.c1.toUpperCase()] }); j = await json(r);
ok(r.status === 200 && j.recipients === 2, 'selected users (duplicates collapsed)');
const a5 = j.id;
r = await P(A, { title: 'Tomorrow', message: 'Scheduled one', kind: 'announcement', audience: 'all_trainers', scheduled_for: new Date(Date.now() + 864e5).toISOString() }); j = await json(r);
ok(r.status === 200 && j.scheduled === true, 'scheduled for later'); const a6 = j.id;
let al = await json(await G(A));
ok(al.total === 6 && al.counts.sent === 4 && al.counts.scheduled === 2 && al.counts.cancelled === 0, 'list + tab counts');
ok(al.rows.find(x => x.id === a6).state === 'scheduled' && al.rows.find(x => x.id === a3).state === 'sent', 'state per announcement');
ok((await json(await G(A + '?state=scheduled'))).rows.length === 2, 'filter by state');
let ad = await json(await G(`${A}/${CIDS.a1}`));
ok(ad.announcement.sent_count === 3 && ad.announcement.delivered_count === 2 && ad.announcement.read_count === 1, 'sent / delivered / read tracking');
ok(ad.recipients.rows.length === 3 && ad.recipients.rows.find(x => x.user_id === IDS.c1).profiles.full_name === 'Test Client One' && ad.recipients.rows.find(x => x.user_id === IDS.c1).read_at, 'recipient list with per-user delivered / read');
ok((await G(`${A}/${IDS.c1}`)).status === 404, 'unknown announcement → 404');

console.log('Cancel scheduled announcements');
ok((await P(`${A}/${a3}/cancel`, {})).status === 409, 'a sent announcement cannot be cancelled');
r = await P(`${A}/${a6}/cancel`, { note: 'Wrong date' }); ok(r.status === 200, 'scheduled one cancelled');
ok((await P(`${A}/${a6}/cancel`, {})).status === 409, 'cannot cancel twice');
ok((await json(await G(`${A}/${a6}`))).announcement.state === 'cancelled' && !s.mock.T.user_notifications.some(n => n.announcement_id === a6), 'cancelled + pending deliveries removed');
ok((await P(`${A}/${IDS.c1}/cancel`, {})).status === 404, 'unknown announcement cancel → 404');

console.log('Recipient picker');
let rc = await json(await G('/api/notifications/recipients'));
ok(rc.rows.length > 0 && rc.rows.every(x => x.role === 'client' || x.role === 'trainer'), 'lists clients and trainers');
ok(!rc.rows.some(x => x.id === IDS.c3), 'suspended client accounts are not offered');
ok((await json(await G('/api/notifications/recipients?role=trainer'))).rows.every(x => x.role === 'trainer') && (await json(await G('/api/notifications/recipients?q=vera'))).rows.length === 1, 'filter by role and search');

console.log('Audit log of admin actions');
let au = await json(await G('/api/audit?type=complaint')); ok(au.rows.length >= 8 && au.rows.every(x => x.target_type === 'complaint' && x.admin_email === 'admin@example.test'), 'complaint actions audited with the admin');
ok(au.rows.some(x => x.action === 'complaint_reply') && au.rows.some(x => x.action === 'complaint_priority') && au.rows.some(x => x.action === 'complaint_resolved') && au.rows.some(x => x.action === 'complaint_closed') && au.rows.some(x => x.action === 'complaint_note'), 'reply, priority, status and notes are all logged');
au = await json(await G('/api/audit?type=announcement')); ok(au.rows.map(x => x.action).sort().join() === 'announcement_cancelled,announcement_scheduled,announcement_sent,announcement_sent,announcement_sent', 'sends, schedules and cancels are audited');
ok((await json(await G('/api/audit'))).rows.length > 8, 'they also show in the combined audit log');
ok(s.mock.log.rpc.filter(x => x.fn === 'admin_send_announcement').every(x => x.by === 'admin@example.test'), 'every write ran with the admin\'s own session');
ok((await json(await G('/api/list/notifications'))).rows != null, 'existing admin alerts list still works');
s.done();

console.log('Database changes not installed');
s = await boot(54432, 5232, { nophase6: true }); C = await s.asAdmin();
r = await s.req('/api/support/overview', C); j = await json(r); ok(r.status === 200 && j.stats.total.value === null && j.stats.total.error === 'missing', 'overview → "missing" (not zero)');
r = await s.req(F, C); j = await json(r); ok(r.status === 200 && j.rows === null && j.error === 'missing', 'list → missing');
r = await s.req(`${F}/${CIDS.q1}`, C); ok(r.status === 501 && /phase6_support\.sql/.test((await json(r)).error), 'detail → 501 pointing at the SQL file');
r = await s.post(`${F}/${CIDS.q1}/reply`, C, { body: 'hi' }); ok(r.status === 501, 'reply → 501');
r = await s.post(A, C, body); ok(r.status === 501, 'send → 501');
ok((await s.req('/api/overview', C)).status === 200, 'the rest of the site keeps working');
s.done();

console.log('Empty database');
s = await boot(54433, 5233, { empty: true }); C = await s.asAdmin();
o = await json(await s.req('/api/support/overview', C)); ok(o.stats.total.value === 0 && o.stats.unread.value === 0 && o.latest.rows.length === 0, 'zero complaints → zeros, no invented rows');
l = await json(await s.req(F, C)); ok(l.rows.length === 0 && l.total === 0, 'empty complaint list');
al = await json(await s.req(A, C)); ok(al.rows.length === 0 && al.counts.all === 0, 'empty announcement list');
s.done();
summary();
