import { icon, fmt, esc, person, ago, badge } from '../ui.js';
import { overview } from '../api.js';
import { empty, failed } from './states.js';
const KPIS = [['trainers', 'Total trainers', 'trainer', 'trainers'], ['verified', 'Verified trainers', 'check', 'trainers?status=verified'], ['pending', 'Pending applications', 'bell', 'trainers?status=pending'],
  ['clients', 'Total clients', 'users', 'clients'], ['posts', 'Community posts', 'chat', 'community'], ['reports', 'Pending reports', 'flag', 'reports?status=pending']];
const kpi = ([k, label, ic, href], s) => { const v = s[k]; return `<a class="card kpi kpi-link" href="#${href}"><div class="top"><span>${label}</span><span class="ic">${icon(ic)}</span></div>
  <b>${v?.value == null ? '—' : fmt(v.value)}</b>${v?.value == null ? `<span class="kpi-note">${v?.error === 'missing' ? 'Table not set up' : 'Unavailable'}</span>` : ''}</a>`; };
const name = (p) => p?.full_name || p?.email || 'Unnamed user';
const feed = (title, link, block, render, emptyMsg, emptyHint) => `<section class="card"><div class="card-head"><h2>${title}</h2><a class="r btn sm" href="#${link}">View all</a></div>
  ${block.rows == null ? failed(block.error) : block.rows.length ? `<div class="list">${block.rows.map(render).join('')}</div>` : empty(emptyMsg, emptyHint)}</section>`;
export default async function (el) {
  el.innerHTML = `<div class="page-head"><div><h1>Dashboard</h1><p>Live overview of FitTrack.</p></div></div><div class="empty muted" aria-busy="true">Loading…</div>`;
  let o; try { o = await overview(true); } catch (e) { el.innerHTML += ''; el.querySelector('.empty').outerHTML = failed('error'); return; }
  const { stats: s, activity: a } = o, p = s.pending.value, r = s.reports.value;
  el.innerHTML = `<div class="page-head"><div><h1>Dashboard</h1><p>Live overview of FitTrack.</p></div></div>
  <div class="grid g3 kpis">${KPIS.map(k => kpi(k, s)).join('')}</div>
  <section class="card" style="margin-top:16px"><div class="card-head"><h2>Quick actions</h2></div><div class="quick">
    <a class="btn primary" href="#trainers?status=pending">${icon('check')}Verify trainers${p ? `<span class="pill">${p}</span>` : ''}</a>
    <a class="btn" href="#reports?status=pending">${icon('flag')}Review reports${r ? `<span class="pill">${r}</span>` : ''}</a>
    <a class="btn" href="#clients">${icon('users')}Manage users</a></div></section>
  <h2 style="margin:22px 0 12px">Recent activity</h2>
  <div class="grid g3 feeds">
  ${feed('Latest registrations', 'clients', a.registrations, u => `<div class="row">${person(name(u), u.role || 'user')}<small class="muted r">${ago(u.created_at)}</small></div>`, 'No registrations yet', 'New sign-ups will appear here.')}
  ${feed('Trainer applications', 'trainers?status=pending', a.applications, t => `<a class="row" href="#trainers/${esc(t.user_id)}">${person(name(t.profiles), [t.speciality, t.city].filter(Boolean).join(' · ') || 'Trainer')}<small class="muted r">${ago(t.created_at)}</small></a>`, 'No pending applications', 'New trainer applications will appear here.')}
  ${feed('Community reports', 'reports?status=pending', a.reports, x => `<div class="row"><div style="min-width:0"><b style="font-weight:500">${esc(x.target_type || 'Report')}</b><br><small class="muted">${esc((x.reason || 'No reason given').slice(0, 70))}</small></div><small class="muted r">${ago(x.created_at)}</small></div>`, 'No pending reports', 'Reports from the community will appear here.')}
  </div>`;
}
