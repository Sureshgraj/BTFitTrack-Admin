// Analytics: Overview, Trainers, Clients, Community. Every number and chart point comes from the database functions in phase7_analytics.sql.
import { esc, fmt } from '../ui.js';
import { api } from '../api.js';
import { seg } from '../router.js';
import { failed } from './states.js';
import { barChart, legend } from '../charts.js';
import reports from './reports.js';
import { head, rangeBar, rangeState, wireRange, keepRange, needSql, kpi, chartCard, hbars, stacked, sumOf, PAL, val } from './analytics-kit.js';

const PAGES = { '': overview, trainers, clients, community };
export default function (el) { const a = seg(1) || ''; return a === 'reports' ? reports(el) : (PAGES[a] || overview)(el, a); }

const SUB = { '': ['Analytics', 'Live totals and activity across FitTrack. All figures are counted from your Supabase data (UTC days).'], trainers: ['Trainer analytics', 'Registrations, approvals, workload and status of trainers.'],
  clients: ['Client analytics', 'Registrations, growth and account status of clients.'], community: ['Community analytics', 'Posts, comments, likes, activity patterns and moderation.'] };
// Shared page skeleton: header, range bar, then `render(summary, series, profile)` into #body once the data is in.
async function page(el, area, { profile = false, render }) {
  const st = rangeState(), [t, s] = SUB[area];
  el.innerHTML = head(area, t, s) + rangeBar(st) + '<div id="body"><div class="empty muted" aria-busy="true">Loading…</div></div>';
  let seq = 0;
  async function load() {
    const my = ++seq, body = el.querySelector('#body'); if (!body) return; keepRange(st); body.innerHTML = '<div class="empty muted" aria-busy="true">Loading…</div>';
    const q = `from=${st.from}&to=${st.to}&bucket=${st.bucket}`, settle = (p) => p.then(v => [v, null], e => [null, e]);
    const [[sum, e1], [ser, e2], [prof, e3]] = await Promise.all([settle(api('/api/analytics/summary')), settle(api(`/api/analytics/series?${q}`)), profile ? settle(api(`/api/analytics/profile?from=${st.from}&to=${st.to}`)) : Promise.resolve([null, null])]);
    if (my !== seq || !el.isConnected) return;
    if (e1?.status === 501 || e2?.status === 501) { body.innerHTML = needSql({ status: 501 }); return; }
    const note = e2 ? `<div class="notice bad" role="alert">${esc(e2.message)}</div>` : '';
    body.innerHTML = note + render(sum, ser?.rows ?? null, prof?.rows ?? null, st, { sumErr: e1, profErr: e3 });
  }
  wireRange(el, st, load); await load();
}

const SECTION = (title, inner, extra = '', style = '') => `<section class="card" style="${style}"><div class="card-head"><h2>${title}</h2>${extra}</div>${inner}</section>`;
const NA = (e) => (e ? failed('error') : '');

function overview(el) {
  return page(el, '', { render: (s, rows, _p, st, er) => {
    if (!s) return NA(er.sumErr);
    const T = s.trainers, C = s.clients, M = s.community, P = s.complaints, done = P.resolved + P.closed;
    return `<div class="grid g4 kpis">${[kpi('Total trainers', 'trainer', T.total, 'trainers'), kpi('Verified trainers', 'check', T.verified, 'trainers?status=verified'), kpi('Pending applications', 'bell', T.pending, 'trainers?status=pending'), kpi('Total clients', 'users', C.total, 'clients'),
      kpi('Active clients', 'users', C.active, 'clients?status=active'), kpi('Community members', 'chat', M.members, 'community/members'), kpi('Posts', 'chat', M.posts, 'community/posts'), kpi('Reports', 'flag', M.reports, 'community/reports'), kpi('Support complaints', 'flag', P.total, 'support')].join('')}
      <section class="card kpi"><div class="top"><span>Resolution status</span></div><b>${P.total ? Math.round(100 * done / P.total) + '%' : '—'}</b><span class="kpi-note">${P.total ? `${done} of ${P.total} resolved or closed` : 'No complaints yet'}</span></section></div>
      <div class="grid g2 charts" style="margin-top:16px">${chartCard('New trainers, clients and posts', `per ${st.bucket}`, rows, st.bucket, [['trainer_registrations', 'New trainers'], ['client_registrations', 'New clients'], ['posts', 'Posts'], ['comments', 'Comments']])}
        ${chartCard('Support and admin activity', `per ${st.bucket}`, rows, st.bucket, [['complaints', 'Complaints received'], ['complaints_resolved', 'Complaints resolved'], ['admin_actions', 'Admin actions']])}</div>
      <div class="grid g2" style="margin-top:16px">${SECTION('Complaint resolution status', stacked([{ label: 'Open', value: P.open, color: '#d97706' }, { label: 'In progress', value: P.in_progress, color: '#2563eb' }, { label: 'Resolved', value: P.resolved, color: '#16a34a' }, { label: 'Closed', value: P.closed, color: '#94a3b8' }])
        + `<p class="muted" style="margin:12px 0 0">${P.avg_resolution_hours == null ? 'No resolved complaints yet, so there is no average resolution time.' : `Average time to resolve: <b>${fmt(P.avg_resolution_hours)} hours</b>.`} ${P.unread ? `${P.unread} unread.` : ''}</p>`, '<a class="btn sm r" href="#support">Open complaints</a>')}
        ${SECTION('Community reports', stacked([{ label: 'Pending', value: M.reports_pending, color: '#d97706' }, { label: 'Reviewing', value: M.reports_reviewing, color: '#2563eb' }, { label: 'Actioned', value: M.reports_resolved, color: '#16a34a' }, { label: 'Dismissed', value: M.reports_dismissed, color: '#94a3b8' }]), '<a class="btn sm r" href="#community/reports">Open reports</a>')}</div>`;
  } });
}

function trainers(el) {
  return page(el, 'trainers', { render: (s, rows, _p, st, er) => {
    if (!s) return NA(er.sumErr);
    const T = s.trainers, top = T.top_by_clients || [];
    return `<div class="grid g4 kpis">${[kpi('Total trainers', 'trainer', T.total, 'trainers'), kpi('Verified', 'check', T.verified, 'trainers?status=verified'), kpi('Pending applications', 'bell', T.pending, 'trainers?status=pending', T.resubmission ? `+${T.resubmission} resubmission requested` : ''),
      kpi('Active trainers', 'check', T.active, 'trainers', 'verified and switched on'), kpi('Suspended', 'ban', T.suspended, 'trainers?status=suspended'), kpi('Rejected', 'x', T.rejected, 'trainers?status=rejected'), kpi('With clients', 'users', T.with_clients, ''), kpi('Verified, no clients yet', 'users', T.verified_without_clients, '')].join('')}</div>
      <div class="grid g2 charts" style="margin-top:16px">${chartCard('Registrations and decisions', `per ${st.bucket}`, rows, st.bucket, [['trainer_registrations', 'Registrations', PAL[1]], ['trainer_approvals', 'Approvals', PAL[2]], ['trainer_rejections', 'Rejections', PAL[0]]], 'bar')}
        ${SECTION('Trainers by status', hbars([{ label: 'Verified', value: T.verified, color: '#16a34a', href: 'trainers?status=verified' }, { label: 'Pending', value: T.pending, color: '#d97706', href: 'trainers?status=pending' }, { label: 'Resubmission requested', value: T.resubmission, color: '#2563eb' }, { label: 'Rejected', value: T.rejected, color: '#ef4444', href: 'trainers?status=rejected' }, { label: 'Suspended', value: T.suspended, color: '#94a3b8', href: 'trainers?status=suspended' }]))}</div>
      ${SECTION('Clients assigned per trainer', top.length ? hbars(top.map(x => ({ label: x.name, value: x.clients, href: `trainers/${x.id}`, color: x.status === 'verified' ? PAL[0] : '#94a3b8' }))) + '<p class="muted" style="margin:12px 0 0;font-size:13px">Current assignments only. Grey bars are trainers who are not verified.</p>' : '<div class="empty"><b style="display:block;color:var(--text);font-weight:500">No trainers yet</b><span>Trainer profiles will appear here.</span></div>', '', 'margin-top:16px')}`;
  } });
}

function clients(el) {
  return page(el, 'clients', { render: (s, rows, _p, st, er) => {
    if (!s) return NA(er.sumErr);
    const C = s.clients, inactive = C.suspended + C.deactivated; let run = 0;
    const cum = rows ? rows.map(r => ({ ...r, cumulative: (run += r.client_registrations) })) : null;
    return `<div class="grid g4 kpis">${[kpi('Total clients', 'users', C.total, 'clients'), kpi('Active accounts', 'check', C.active, 'clients?status=active'), kpi('Inactive accounts', 'ban', inactive, 'clients', `${C.suspended} suspended, ${C.deactivated} deactivated`), kpi('New in last 7 days', 'plus', C.new_7d, ''),
      kpi('New in last 30 days', 'plus', C.new_30d, ''), kpi('With a trainer', 'trainer', C.assigned, 'clients'), kpi('Without a trainer', 'users', C.total - C.assigned, 'clients?trainer=unassigned')].join('')}</div>
      <div class="grid g2 charts" style="margin-top:16px">${chartCard('New registrations', `per ${st.bucket}`, rows, st.bucket, [['client_registrations', 'New clients', PAL[1]]], 'bar')}
        ${chartCard('Growth in this period', 'running total of new clients since the start date', cum, st.bucket, [['cumulative', 'New clients (running total)', PAL[2]]])}</div>
      <div class="grid g2" style="margin-top:16px">${SECTION('Account status', stacked([{ label: 'Active', value: C.active, color: '#16a34a' }, { label: 'Suspended', value: C.suspended, color: '#d97706' }, { label: 'Deactivated', value: C.deactivated, color: '#94a3b8' }]))}
        ${SECTION('Trainer assignment', stacked([{ label: 'With a trainer', value: C.assigned, color: PAL[0] }, { label: 'No trainer', value: C.total - C.assigned, color: '#94a3b8' }]))}</div>`;
  } });
}

const H = (h) => String(h).padStart(2, '0') + ':00', DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
function slotChart(items, labels, color) {
  return barChart(labels, [{ name: 'Posts and comments', data: items, color }]);
}
function community(el) {
  return page(el, 'community', { profile: true, render: (s, rows, prof, st, er) => {
    if (!s) return NA(er.sumErr);
    const M = s.community, hours = prof?.filter(x => x.kind === 'hour').sort((a, b) => a.slot - b.slot), dows = prof?.filter(x => x.kind === 'dow').sort((a, b) => a.slot - b.slot), top = (a) => a && a.reduce((m, x) => (x.n > m.n ? x : m), { n: 0 });
    const th = hours && top(hours), td = dows && top(dows), none = !hours || !hours.some(x => x.n);
    return `<div class="grid g4 kpis">${[kpi('Community members', 'users', M.members, 'community/members', M.members_restricted ? `${M.members_restricted} restricted` : ''), kpi('Total posts', 'chat', M.posts, 'community/posts'), kpi('Comments', 'chat', M.comments, 'community/posts'), kpi('Likes', 'check', M.likes, ''),
      kpi('Reports', 'flag', M.reports, 'community/reports', `${M.reports_pending} pending`), kpi('Removed content', 'ban', M.posts_removed + M.comments_removed, 'community/posts?status=removed', `${M.posts_removed} posts, ${M.comments_removed} comments`)].join('')}</div>
      <div class="grid g2 charts" style="margin-top:16px">${chartCard('Posts, comments and likes', `per ${st.bucket}`, rows, st.bucket, [['posts', 'Posts', PAL[0]], ['comments', 'Comments', PAL[1]], ['likes', 'Likes', PAL[2]]])}
        ${chartCard('Reports and removed content', `per ${st.bucket}`, rows, st.bucket, [['reports', 'Reports filed', PAL[3]], ['content_removed', 'Content removed', '#ef4444']], 'bar')}</div>
      <div class="grid g2 charts" style="margin-top:16px">${SECTION('Most active hours', none ? '<div class="empty"><b style="display:block;color:var(--text);font-weight:500">No posts or comments in this period</b></div>' : slotChart(hours.map(x => x.n), hours.map(x => String(x.slot)), PAL[0]) + `<p class="muted" style="margin:10px 0 0">Busiest hour: <b>${H(th.slot)} UTC</b> (${fmt(th.n)} posts and comments). Hours are UTC.</p>`)}
        ${SECTION('Most active days', none ? '<div class="empty"><b style="display:block;color:var(--text);font-weight:500">No posts or comments in this period</b></div>' : slotChart(dows.map(x => x.n), dows.map(x => DOW[x.slot]), PAL[1]) + `<p class="muted" style="margin:10px 0 0">Busiest day: <b>${DOW[td.slot]}</b> (${fmt(td.n)} posts and comments).</p>`)}</div>
      <div class="grid g2" style="margin-top:16px">${SECTION('Report outcomes', stacked([{ label: 'Pending', value: M.reports_pending, color: '#d97706' }, { label: 'Reviewing', value: M.reports_reviewing, color: '#2563eb' }, { label: 'Actioned', value: M.reports_resolved, color: '#16a34a' }, { label: 'Dismissed', value: M.reports_dismissed, color: '#94a3b8' }]), '<a class="btn sm r" href="#community/reports">Open reports</a>')}
        ${SECTION('Post status', stacked([{ label: 'Published', value: M.posts_published, color: '#16a34a' }, { label: 'Flagged', value: M.posts_flagged, color: '#d97706' }, { label: 'Removed', value: M.posts_removed, color: '#ef4444' }]), '<a class="btn sm r" href="#community/posts">Open posts</a>')}</div>`;
  } });
}
