// Phase 5 community management tests (server side) against the mock Supabase.  Run: npm run test:community
import { boot, ok, summary } from './helpers.mjs';
import { IDS, CIDS } from './mock-supabase.mjs';
const json = (r) => r.json();
const B = '/api/community';
let s = await boot(54421, 5221); let C = await s.asAdmin();
const P = (p, body, extra) => s.post(B + p, C, body, extra);

console.log('Not signed in / not an admin');
for (const [m, p] of [['GET', '/overview'], ['GET', '/posts'], [`GET`, `/posts/${CIDS.p1}`], ['GET', '/members'], ['GET', '/reports'], ['GET', '/groups'], ['GET', '/history'], ['GET', `/images/${CIDS.img1}`],
  ['POST', `/posts/${CIDS.p1}/remove`], ['POST', `/members/${IDS.c1}/action`], ['POST', `/reports/${CIDS.r1}/resolve`], ['POST', '/groups/new'], ['POST', `/groups/${CIDS.g1}/delete`], ['POST', `/groups/${CIDS.g1}/members`]]) {
  const r = await s.req(B + p, { method: m, body: m === 'POST' ? '{"note":"x"}' : undefined }); ok(r.status === 401, `${m} ${p.slice(0, 34)} → 401`);
}
const cl = await s.login('client@example.test'); ok(cl.status === 401, 'a normal (non-admin) account cannot sign in to the admin site');
const tr = await s.login('vera@example.test'); ok(tr.status === 401, 'a trainer account cannot sign in to the admin site');

console.log('Community dashboard');
let d = await json(await s.req(B + '/overview', C));
ok(d.stats.members.value === 5 && d.stats.active.value === 3, 'members: all clients, and those with active community access');
ok(d.stats.posts.value === 4 && d.stats.removed.value === 1, 'posts counted from client posts only (the trainer post is excluded)');
ok(d.stats.comments.value === 3 && d.stats.groups.value === 2, 'comments and groups counted');
ok(d.stats.openReports.value === 4, 'reported content = open (pending + reviewing) reports on posts, comments, users');
ok(d.recent.posts.rows.length === 5 && d.recent.reports.rows.length === 4 && d.recent.moderation.rows.length === 4 && d.recent.members.rows.length === 5, 'recent activity feeds');
ok(!JSON.stringify(d).includes('A trainer post'), 'trainer content never appears in Community');

console.log('Posts: list, search, filters');
d = await json(await s.req(B + '/posts', C));
ok(d.rows.length === 5 && d.counts.all === 5 && d.counts.published === 3 && d.counts.flagged === 1 && d.counts.removed === 1 && d.counts.reported === 1, 'tabs carry real counts');
const p1 = d.rows.find(x => x.id === CIDS.p1); ok(p1.like_count === 2 && p1.comment_count === 2 && p1.image_count === 1 && p1.group_name === 'Morning Runners' && p1.author_email, 'likes / comments / images / group / author');
d = await json(await s.req(B + '/posts?status=removed', C)); ok(d.rows.length === 1 && d.rows[0].id === CIDS.p4, 'filter: removed');
d = await json(await s.req(B + '/posts?status=reported', C)); ok(d.rows.length === 1 && d.rows[0].id === CIDS.p2 && d.rows[0].open_reports === 2, 'filter: reported');
d = await json(await s.req(B + '/posts?q=streak', C)); ok(d.rows.length === 1 && d.rows[0].id === CIDS.p1, 'search captions');
d = await json(await s.req(B + '/posts?q=one%40example', C)); ok(d.rows.length >= 1 && d.rows.every(x => x.author_email === 'one@example.test'), 'search by author email');
d = await json(await s.req(B + `/posts?group=${CIDS.g1}`, C)); ok(d.rows.length === 2, 'filter by group');
d = await json(await s.req(B + '/posts?group=none', C)); ok(d.rows.length === 3, 'filter: no group');
let r = await s.req(B + '/posts?q=' + encodeURIComponent('x),or=(status.eq.published'), C); ok(r.status === 200 && (await json(r)).rows.length === 0, 'filter injection in search neutralised');
r = await s.req(B + '/posts?group=' + encodeURIComponent('x&status=eq.published'), C); ok(r.status === 200 && (await json(r)).rows.length === 5, 'bad group filter ignored');

console.log('Post detail');
d = await json(await s.req(B + `/posts/${CIDS.p1}`, C));
ok(d.post.content.includes('streak') && d.images.rows.length === 1 && d.comments.rows.length === 2 && d.likes.rows.length === 2, 'caption, image, comments, likes');
ok(d.likes.rows.every(l => l.user?.email), 'likes show who liked');
d = await json(await s.req(B + `/posts/${CIDS.p2}`, C)); ok(d.reports.rows.length === 2 && d.reports.rows[0].reporter_email, 'reports on the post with reporter details');
d = await json(await s.req(B + `/posts/${CIDS.p4}`, C)); ok(d.post.status === 'removed' && d.post.removal_note === 'Harassment' && d.history.rows.some(h => h.action === 'post_removed' && h.admin_email), 'removed post shows who/why');
ok((await s.req(B + '/posts/nope', C)).status === 400, 'bad id → 400'); ok((await s.req(B + `/posts/${CIDS.p6}`, C)).status === 404, 'a trainer post is not a community post → 404');
r = await s.req(B + `/images/${CIDS.img1}`, C); ok(r.status === 200 && r.headers.get('content-type') === 'image/png' && /nosniff/.test(r.headers.get('x-content-type-options')) && /sandbox/.test(r.headers.get('content-security-policy')), 'image streamed through the server, locked down');
ok((await s.req(B + `/images/${CIDS.r1}`, C)).status === 404, 'unknown image → 404');

console.log('Removing content (soft delete only)');
ok((await P(`/posts/${CIDS.p2}/remove`, {}, { 'Content-Type': 'text/plain' })).status === 415, 'non-JSON rejected');
r = await s.req(B + `/posts/${CIDS.p2}/remove`, { method: 'POST', ...C, headers: { ...C.headers, Origin: 'https://evil.example' }, body: '{"note":"x"}' }); ok(r.status === 403, 'cross-origin rejected');
r = await P(`/posts/${CIDS.p2}/remove`, {}); ok(r.status === 400 && /note is required/.test((await json(r)).error), 'removal needs a moderation note');
ok((await P(`/posts/${CIDS.p2}/remove`, { note: 'x'.repeat(1001) })).status === 400, 'over-long note → 400');
r = await P(`/posts/${CIDS.p2}/remove`, { note: 'Spam / scam' }); d = await json(r); ok(r.status === 200 && d.status === 'removed' && d.reports_resolved === 2, 'remove post, open reports resolved with it');
r = await P(`/posts/${CIDS.p2}/remove`, { note: 'again' }); ok(r.status === 409, 'remove twice → 409');
d = await json(await s.req(B + `/posts/${CIDS.p2}`, C)); ok(d.post.status === 'removed' && d.post.content.includes('pills') && d.post.removed_by_email === 'admin@example.test', 'content is KEPT (soft delete) with the admin recorded');
ok((await s.req(B + `/posts/${CIDS.p2}`, { method: 'DELETE', ...C })).status === 405, 'there is no hard-delete endpoint for content');
r = await P(`/posts/${CIDS.p2}/restore`, { note: 'Removed by mistake' }); d = await json(r); ok(r.status === 200 && d.status === 'published', 'restore returns the previous status');
r = await P(`/posts/${CIDS.p2}/restore`, {}); ok(r.status === 409, 'restore a visible post → 409');
r = await P(`/comments/${CIDS.k2}/remove`, { note: 'Rude' }); ok(r.status === 200, 'remove a comment');
d = await json(await s.req(B + `/posts/${CIDS.p1}`, C)); ok(d.comments.rows.find(c => c.id === CIDS.k2).status === 'removed', 'removed comment is flagged in the thread');
ok((await P(`/posts/${CIDS.p6}/remove`, { note: 'x' })).status === 404, 'trainer content cannot be moderated here → 404');

console.log('Members');
d = await json(await s.req(B + '/members', C));
ok(d.rows.length === 5 && d.counts.all === 5 && d.counts.active === 3 && d.counts.suspended === 1 && d.counts.blocked === 1, 'member tabs with real counts');
ok(d.rows.every(m => m.email && m.created_at && m.community_status), 'member rows carry profile fields');
d = await json(await s.req(B + '/members?status=blocked', C)); ok(d.rows.length === 1 && d.rows[0].id === IDS.c4 && d.rows[0].warning_count === 1, 'filter blocked + warning count');
d = await json(await s.req(B + '/members?status=reported', C)); ok(d.rows.length === 1 && d.rows[0].id === IDS.c4, 'filter: has open reports (resolved ones no longer count)');
d = await json(await s.req(B + '/members?q=cora', C)); ok(d.rows.length === 1 && d.rows[0].id === IDS.c3, 'search members');
d = await json(await s.req(B + `/members/${IDS.c4}`, C));
ok(d.member.community_status === 'blocked' && d.reports.rows.length === 2 && d.history.rows.length === 3 && d.posts.rows.length >= 1, 'profile: status, REPORTED USER HISTORY, moderation history, posts');
ok(d.history.rows.every(h => h.admin_email), 'every history row shows the admin');
d = await json(await s.req(B + `/members/${IDS.c1}`, C)); ok(d.groups.rows.length === 1 && d.groups.rows[0].name === 'Morning Runners', 'group memberships');
ok(!JSON.stringify(d).match(/workout|measure|weight/i), 'no private fitness data in member profiles');
ok((await s.req(B + `/members/${IDS.verified}`, C)).status === 404, 'a trainer is not a community member → 404');
const MA = (id, body) => P(`/members/${id}/action`, body);
ok((await MA(IDS.c2, { action: 'delete' })).status === 400, 'unknown action → 400');
r = await MA(IDS.c2, { action: 'warn' }); ok(r.status === 400, 'warning needs a note');
r = await MA(IDS.admin, { action: 'suspend', note: 'x' }); ok(r.status === 403, 'admin cannot act on their own account');
r = await MA(IDS.c2, { action: 'warn', note: 'Please keep it civil' }); ok(r.status === 200, 'warn (status unchanged)');
r = await MA(IDS.c2, { action: 'suspend', note: 'Repeated spam' }); d = await json(r); ok(r.status === 200 && d.community_status === 'suspended', 'suspend community access');
r = await MA(IDS.c2, { action: 'suspend', note: 'again' }); ok(r.status === 409, 'suspend twice → 409');
r = await MA(IDS.c2, { action: 'block', note: 'Escalating' }); d = await json(r); ok(r.status === 200 && d.community_status === 'blocked', 'block');
r = await MA(IDS.c2, { action: 'reactivate' }); d = await json(r); ok(r.status === 200 && d.community_status === 'active', 'reactivate (note optional)');
r = await MA(IDS.c2, { action: 'reactivate' }); ok(r.status === 409, 'reactivate an active member → 409');
d = await json(await s.req(B + `/members/${IDS.c2}`, C)); ok(d.history.rows.map(h => h.action).filter(a => a.startsWith('user_')).join() === 'user_reactivated,user_blocked,user_suspended,user_warned', 'warnings, suspensions, block, reactivation all recorded in order');
d = await json(await s.req(`/api/clients/${IDS.c2}`, C)); ok(d.client.account_status === 'active', 'community status is separate from the Phase 4 account status');

s.done(); s = await boot(54424, 5224); C = await s.asAdmin();   // fresh data for the report / group / history sections
console.log('Reports');
d = await json(await s.req(B + '/reports', C));
ok(d.rows.length === 6 && d.counts.all === 6 && d.counts.pending === 3 && d.counts.reviewing === 1, 'report tabs: real counts, trainer-target report excluded');
const r1 = d.rows.find(x => x.id === CIDS.r1); ok(r1.reason === 'Spam link' && r1.reporter_email === 'one@example.test' && r1.target_type === 'post' && r1.target_content.includes('pills') && r1.target_user_email, 'reason, reporter details, reported content, reported user');
d = await json(await s.req(B + '/reports?type=comment', C)); ok(d.rows.length === 1 && d.rows[0].target_type === 'comment', 'filter by type: comment');
d = await json(await s.req(B + '/reports?type=user&status=pending', C)); ok(d.rows.length === 1 && d.rows[0].id === CIDS.r5, 'type + status combine (user reports)');
d = await json(await s.req(B + `/reports/${CIDS.r1}`, C)); ok(d.report.details === 'Selling pills in the feed' && d.others.rows.length >= 0 && Array.isArray(d.history.rows), 'report detail with reporter note + other reports on same target');
const RS = (id, body) => P(`/reports/${id}/resolve`, body);
ok((await RS(CIDS.r4, { decision: 'nuke' })).status === 400, 'unknown decision → 400');
r = await RS(CIDS.r4, { decision: 'remove_content' }); ok(r.status === 400, 'taking action needs a moderation note');
r = await RS(CIDS.r4, { decision: 'review' }); d = await json(r); ok(r.status === 200 && d.status === 'reviewing', 'mark as reviewing');
r = await RS(CIDS.r4, { decision: 'review' }); ok(r.status === 409, 'review twice → 409');
r = await RS(CIDS.r4, { decision: 'dismiss', note: 'Not abusive in context' }); d = await json(r); ok(r.status === 200 && d.status === 'dismissed', 'dismiss with a note');
r = await RS(CIDS.r4, { decision: 'dismiss' }); ok(r.status === 409, 'closed report cannot be changed → 409');
r = await RS(CIDS.r5, { decision: 'remove_content', note: 'x' }); ok(r.status === 409, 'remove_content does not apply to a user report → 409');
r = await RS(CIDS.r5, { decision: 'warn_user', note: 'Final warning' }); ok(r.status === 200, 'take action: warn the reported user');
d = await json(await s.req(B + `/members/${IDS.c4}`, C)); ok(d.history.rows[0].action === 'user_warned' && d.history.rows[0].note === 'Final warning', 'action recorded against the reported user, with the note');
r = await RS(CIDS.r3, { decision: 'suspend_user', note: 'Scam posts' }); ok(r.status === 200, 'take action: suspend the reported user');
d = await json(await s.req(B + `/members/${IDS.c2}`, C)); ok(d.member.community_status === 'suspended', 'reported user is now suspended');
d = await json(await s.req(B + `/reports/${CIDS.r3}`, C)); ok(d.report.status === 'resolved' && d.report.action_taken === 'suspend_user' && d.report.moderation_note === 'Scam posts' && d.report.reviewed_by_email === 'admin@example.test', 'report closed with action, note, reviewer');
r = await RS(CIDS.r1, { decision: 'remove_content', note: 'Spam' }); d = await json(r); ok(r.status === 200, 'take action: remove the reported post');
d = await json(await s.req(B + `/posts/${CIDS.p2}`, C)); ok(d.post.status === 'removed' && d.reports.rows.every(x => x.status !== 'pending'), 'post removed (kept, not deleted) and its reports closed');

console.log('Groups');
d = await json(await s.req(B + '/groups', C)); ok(d.rows.length === 2 && d.rows.find(g => g.id === CIDS.g1).member_count === 2 && d.rows.find(g => g.id === CIDS.g1).post_count === 2, 'groups with member/post counts');
const G = (id, body) => P(`/groups/${id}`, body);
r = await G('new', { name: 'x' }); ok(r.status === 400, 'name too short → 400');
r = await G('new', { name: 'y'.repeat(61) }); ok(r.status === 400, 'name too long → 400');
r = await G('new', { name: 'z', description: 'd'.repeat(501) }); ok(r.status === 400, 'description too long → 400');
r = await G('new', { name: 'morning runners' }); ok(r.status === 409, 'duplicate name (case-insensitive) → 409');
r = await G('new', { name: 'Strength Club', description: 'Lifting tips' }); d = await json(r); ok(r.status === 200 && d.id, 'create a group'); const gid = d.id;
r = await G(gid, { name: 'Strength & Conditioning', description: 'Lifting tips' }); ok(r.status === 200, 'edit a group');
ok((await G(CIDS.p1, { name: 'Nope' })).status === 404, 'edit unknown group → 404');
d = await json(await s.req(B + `/groups/${gid}`, C)); ok(d.group.name === 'Strength & Conditioning' && d.members.rows.length === 0, 'group detail');
d = await json(await s.req(B + `/groups/${gid}/candidates`, C)); ok(d.rows.length === 2 && d.rows.every(c => c.community_status === 'active' && c.account_status === 'active'), 'candidates = active clients with community access only');
d = await json(await s.req(B + `/groups/${gid}/candidates?q=one`, C)); ok(d.rows.length === 1, 'search candidates');
const GM = (id, uid, action) => P(`/groups/${id}/members`, { user_id: uid, action });
r = await GM(gid, IDS.c1, 'add'); ok(r.status === 200, 'add member');
r = await GM(gid, IDS.c1, 'add'); ok(r.status === 409, 'already a member → 409');
r = await GM(gid, IDS.c4, 'add'); ok(r.status === 409, 'blocked member cannot be added → 409');
r = await GM(gid, IDS.verified, 'add'); ok(r.status === 404, 'a trainer cannot join a group → 404');
ok((await GM(gid, 'nope', 'add')).status === 400 && (await GM(gid, IDS.c1, 'kick')).status === 400, 'bad member / action → 400');
d = await json(await s.req(B + `/groups/${gid}`, C)); ok(d.members.rows.length === 1 && d.members.rows[0].member.email, 'membership listed with profile');
r = await GM(gid, IDS.c1, 'remove'); ok(r.status === 200, 'remove member');
r = await GM(gid, IDS.c1, 'remove'); ok(r.status === 409, 'not a member → 409');
r = await P(`/groups/${CIDS.g1}/delete`, {}); ok(r.status === 400, 'deleting a group needs a note');
r = await P(`/groups/${CIDS.g1}/delete`, { note: 'Merged into another group' }); d = await json(r); ok(r.status === 200 && d.members_removed === 2 && d.posts_kept === 2, 'delete group: memberships go, posts are kept');
d = await json(await s.req(B + `/posts/${CIDS.p1}`, C)); ok(d.post.status === 'published' && d.post.group_id === null, 'posts survive group deletion');

console.log('Moderation history');
d = await json(await s.req(B + '/history', C));
ok(d.rows.length > 10 && d.rows.every(h => h.admin_email && h.created_at && h.action), 'every entry has action, timestamp and admin');
for (const a of ['post_removed', 'user_warned', 'user_suspended', 'user_blocked', 'report_dismissed', 'report_resolved', 'group_created', 'group_deleted', 'member_added']) ok(d.rows.some(h => h.action === a), `history records ${a}`);
ok(d.rows[0].created_at >= d.rows[d.rows.length - 1].created_at, 'newest first');
d = await json(await s.req(B + '/history?type=content', C)); ok(d.rows.length > 0 && d.rows.every(h => /^(post|comment)_/.test(h.action)), 'filter: removed content');
d = await json(await s.req(B + '/history?type=users', C)); ok(d.rows.length > 0 && d.rows.every(h => /^user_/.test(h.action)), 'filter: warnings, suspensions, blocks');
d = await json(await s.req(B + '/history?type=reports', C)); ok(d.rows.length > 0 && d.rows.every(h => /^report_/.test(h.action)), 'filter: report decisions');
d = await json(await s.req(B + '/history?type=groups', C)); ok(d.rows.length > 0 && d.rows.every(h => /^(group|member)_/.test(h.action)), 'filter: group changes');
const ms = JSON.stringify(s.mock.log?.rpc || []); ok(!/service_role/.test(ms), 'no service-role key used by the server');
ok((await s.req(B + '/nothing', C)).status === 404, 'unknown community path → 404');
s.done();

console.log('Phase 5 SQL not installed yet');
s = await boot(54422, 5222, { nophase5: true }); const C2 = await s.asAdmin();
r = await s.post(B + `/posts/${CIDS.p1}/remove`, C2, { note: 'x' }); ok(r.status === 501 && /phase5_community\.sql/.test((await json(r)).error), 'write → 501 pointing at the SQL file');
r = await s.req(B + `/posts/${CIDS.p1}`, C2); ok(r.status === 501, 'detail → 501 with a clear message, no crash');
d = await json(await s.req(B + '/posts', C2)); ok(d.rows === null && d.error === 'missing', 'list reports "missing", UI shows setup hint');
ok((await s.req('/api/clients', C2)).status === 200 && (await s.req('/api/trainers', C2)).status === 200, 'Phases 3–4 keep working');
s.done();

console.log('Empty community');
s = await boot(54423, 5223, { empty: true }); const C3 = await s.asAdmin();
d = await json(await s.req(B + '/overview', C3)); ok(d.stats.posts.value === 0 && d.stats.comments.value === 0 && d.stats.groups.value === 0 && d.stats.openReports.value === 0, 'zero counts, nothing invented');
d = await json(await s.req(B + '/posts', C3)); ok(d.rows.length === 0 && d.counts.all === 0, 'no posts → empty list');
d = await json(await s.req(B + '/history', C3)); ok(d.rows.length === 0, 'no moderation history yet');
s.done(); summary();
