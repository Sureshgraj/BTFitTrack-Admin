// Community module entry: overview dashboard + routing to posts / members / reports / groups / history.
import { icon, fmt, esc, person, ago, badge } from '../ui.js';
import { api } from '../api.js';
import { current, seg } from '../router.js';
import { empty, failed } from './states.js';
import { head, who, snip, POST_KIND, MEMBER_KIND, TYPE_LABEL, HIST_LABEL, histKind, loadingCard, setupHint } from './community-kit.js';
import posts from './community-posts.js';
import members from './community-members.js';
import reports from './community-reports.js';
import groups from './community-groups.js';
import history from './community-history.js';

const KPIS = [['members', 'Total members', 'users', 'community/members'], ['posts', 'Posts', 'chat', 'community/posts'], ['comments', 'Comments', 'chat', 'community/posts'], ['openReports', 'Reported content', 'flag', 'community/reports?status=pending'],
  ['removed', 'Removed posts', 'ban', 'community/posts?status=removed'], ['groups', 'Groups', 'users', 'community/groups']];
const kpi = ([k, label, ic, href], s) => { const v = s[k]; return `<a class="card kpi kpi-link" href="#${href}"><div class="top"><span>${label}</span><span class="ic">${icon(ic)}</span></div><b>${v?.value == null ? '—' : fmt(v.value)}</b>${v?.value == null ? `<span class="kpi-note">${v?.error === 'missing' ? 'Not set up' : 'Unavailable'}</span>` : ''}</a>`; };
const feed = (title, link, block, render, none) => `<section class="card"><div class="card-head"><h2>${title}</h2><a class="r btn sm" href="#${link}">View all</a></div>${block.rows == null ? failed(block.error === 'missing' ? 'setup' : block.error) : block.rows.length ? `<div class="list">${block.rows.map(render).join('')}</div>` : empty(...none)}</section>`;

export default function (el) {
  const cur = current(), area = cur === 'reports' ? 'reports' : seg(1), id = cur === 'reports' ? seg(1) : seg(2);
  const view = { posts, members, reports, groups, history }[area];
  return view ? view(el, id) : overview(el);
}
async function overview(el) {
  el.innerHTML = head('', 'Community', 'Moderate the client community: posts, members, reports and groups.') + loadingCard();
  let o; try { o = await api('/api/community/overview'); } catch (e) { el.innerHTML = head('', 'Community', 'Moderate the client community.') + setupHint(e); return; }
  const s = o.stats, r = o.recent, open = s.openReports.value;
  el.innerHTML = head('', 'Community', 'Moderate the client community: posts, members, reports and groups.') + `
    <div class="grid g3 kpis">${KPIS.map(k => kpi(k, s)).join('')}</div>
    <section class="card" style="margin-top:16px"><div class="card-head"><h2>Quick actions</h2></div><div class="quick">
      <a class="btn primary" href="#community/reports">${icon('flag')}Review reports${open ? `<span class="pill">${open}</span>` : ''}</a><a class="btn" href="#community/posts">${icon('chat')}Browse posts</a>
      <a class="btn" href="#community/members">${icon('users')}Manage members</a><a class="btn" href="#community/groups">${icon('plus')}Manage groups</a></div></section>
    <h2 style="margin:22px 0 12px">Recent activity</h2>
    <div class="grid g2 feeds">
      ${feed('Latest posts', 'community/posts', r.posts, p => `<a class="row" href="#community/posts/${esc(p.id)}"><div style="min-width:0"><b style="font-weight:500">${esc(who(p.author_name, p.author_email))}</b><br><small class="muted">${esc(snip(p.content, 70))}</small></div><span class="r">${badge(p.status, POST_KIND[p.status])}<br><small class="muted">${ago(p.created_at)}</small></span></a>`, ['No posts yet', 'Client posts will show up here.'])}
      ${feed('Open reports', 'community/reports?status=pending', r.reports, x => `<a class="row" href="#community/reports/${esc(x.id)}"><div style="min-width:0"><b style="font-weight:500">${esc(TYPE_LABEL[x.target_type] || 'Report')} · ${esc(snip(x.reason || 'No reason', 50))}</b><br><small class="muted">by ${esc(who(x.reporter_name, x.reporter_email))}</small></div><small class="muted r">${ago(x.created_at)}</small></a>`, ['No open reports', 'Nothing is waiting for review.'])}
      ${feed('New members', 'community/members', r.members, m => `<a class="row" href="#community/members/${esc(m.id)}">${person(who(m.full_name, m.email), m.email || '')}<span class="r">${badge(m.community_status, MEMBER_KIND[m.community_status])}</span></a>`, ['No members yet', 'Clients appear here once they register.'])}
      ${feed('Recent moderation', 'community/history', r.moderation, h => `<div class="row"><div style="min-width:0">${badge(HIST_LABEL[h.action] || h.action, histKind(h.action))}<br><small class="muted">${esc(h.admin_email || 'Unknown admin')}${h.target_label ? ' · ' + esc(snip(h.target_label, 30)) : ''}</small></div><small class="muted r">${ago(h.created_at)}</small></div>`, ['No moderation actions yet', 'Admin actions will be listed here.'])}
    </div>`;
}
