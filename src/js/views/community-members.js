// Community > Members: list, profile, warn / suspend / block / reactivate, reported-user history.
import { badge, ago, esc, person, avatar } from '../ui.js';
import { api, getMe } from '../api.js';
import { empty, failed } from './states.js';
import { dt } from './audit.js';
import { dialog } from './clients.js';
import { listPage, head, back, who, snip, dday, MEMBER_KIND, POST_KIND, REPORT_KIND, TYPE_LABEL, timeline, loadingCard, setupHint } from './community-kit.js';

const TABS = [['all', 'All'], ['active', 'Active'], ['suspended', 'Suspended'], ['blocked', 'Blocked'], ['reported', 'Reported']];
const ACT = { warn: ['Warn member', 'Sends no message by itself. It records an official warning in the moderation history.', true, false, 'Warning recorded', 'Warn'], suspend: ['Suspend community access', 'The member cannot post, comment, like or join groups until reactivated. Their FitTrack account is not affected.', true, true, 'Member suspended', 'Suspend'],
  block: ['Block from community', 'Blocks the member from the community. Use for serious or repeated violations. You can reactivate later.', true, true, 'Member blocked', 'Block'], reactivate: ['Reactivate community access', 'The member can use the community again.', false, false, 'Member reactivated', 'Reactivate'] };
const AVAIL = { active: ['warn', 'suspend', 'block'], suspended: ['warn', 'reactivate', 'block'], blocked: ['reactivate'] };
export default function (el, id) { return id ? detail(el, id) : list(el); }

function list(el) {
  return listPage(el, { area: 'members', title: 'Members', sub: 'Clients who can use the community. Trainers are not community members.', tabs: TABS, search: 'Search name or email', noMatch: 'No members match these filters',
    none: ['No community members yet', 'Clients appear here once they register.'],
    table: (d) => `<table><thead><tr><th>Member</th><th>Registered</th><th>Community access</th><th>Activity</th><th>Reports</th><th></th></tr></thead><tbody>${d.rows.map(m => `<tr>
      <td><a href="#community/members/${esc(m.id)}">${person(who(m.full_name, m.email), m.email || '')}</a></td><td><span title="${esc(dt(m.created_at))}">${dday(m.created_at)}</span></td>
      <td>${badge(m.community_status, MEMBER_KIND[m.community_status])}${m.account_status !== 'active' ? `<br><small class="muted">account ${esc(m.account_status)}</small>` : ''}</td>
      <td><small>${m.post_count} post${m.post_count === 1 ? '' : 's'}<br>${m.comment_count} comment${m.comment_count === 1 ? '' : 's'}</small></td>
      <td>${m.report_count ? `${badge(`${m.report_count} total`, m.open_report_count ? 'warn' : '')}${m.open_report_count ? `<br><small class="muted">${m.open_report_count} open</small>` : ''}` : '<span class="muted">None</span>'}${m.warning_count ? `<br><small class="muted">${m.warning_count} warning${m.warning_count > 1 ? 's' : ''}</small>` : ''}</td>
      <td class="act"><a class="btn sm" href="#community/members/${esc(m.id)}">View</a></td></tr>`).join('')}</tbody></table>` });
}

async function detail(el, id) {
  el.innerHTML = head('members', 'Member', back('members', 'All members')) + loadingCard();
  let d, me; try { [d, me] = await Promise.all([api(`/api/community/members/${encodeURIComponent(id)}`), getMe()]); } catch (e) { el.innerHTML = head('members', 'Member', back('members', 'All members')) + setupHint(e); return; }
  const m = d.member, own = me.id === m.id, acts = own ? [] : AVAIL[m.community_status] || [];
  const posts = d.posts.rows || [], reps = d.reports, groups = d.groups.rows || [];
  el.innerHTML = head('members', who(m.full_name, m.email), `${esc(m.email || '')} · ${back('members', 'All members')}`, badge(m.community_status, MEMBER_KIND[m.community_status])) + `
    ${own ? '<div class="card" style="margin-bottom:16px"><b>This is your own account.</b> <span class="muted">Another admin must manage it.</span></div>' : ''}
    ${acts.length ? `<div class="card" style="margin-bottom:16px"><div class="card-head"><h2>Community access</h2></div><div class="quick">${acts.map(a => `<button class="btn ${a === 'reactivate' ? 'primary' : a === 'warn' ? '' : 'danger'}" data-a="${a}">${ACT[a][5]}${a === 'warn' ? '' : a === 'reactivate' ? ' access' : ''}</button>`).join('')}</div></div>` : ''}
    <div class="grid g2"><section class="card"><div class="card-head"><h2>Profile</h2></div><dl class="dl"><dt>Name</dt><dd>${m.full_name ? esc(m.full_name) : '<span class="muted">Not provided</span>'}</dd><dt>Email</dt><dd>${esc(m.email || '')}</dd><dt>Registered</dt><dd>${esc(dt(m.created_at))}</dd>
        <dt>Account</dt><dd>${esc(m.account_status)} <a href="#clients/${esc(m.id)}" style="display:inline">(client profile)</a></dd><dt>Posts</dt><dd>${m.post_count}</dd><dt>Comments</dt><dd>${m.comment_count}</dd><dt>Warnings</dt><dd>${m.warning_count}</dd></dl>
        <div class="card-head"><h2>Groups</h2></div>${groups.length ? `<div class="list">${groups.map(g => `<a class="row" href="#community/groups/${esc(g.group_id)}"><b style="font-weight:500">${esc(g.name || 'Group')}</b><small class="muted r">joined ${dday(g.joined_at)}</small></a>`).join('')}</div>` : empty('Not in any group')}</section>
      <section class="card"><div class="card-head"><h2>Reported user history</h2><span class="muted r">${reps.rows?.length || 0} report${reps.rows?.length === 1 ? '' : 's'}</span></div>${reports(reps)}</section></div>
    <section class="card" style="margin-top:16px"><div class="card-head"><h2>Recent posts</h2></div>${posts.length ? `<div class="list">${posts.map(p => `<a class="row" href="#community/posts/${esc(p.id)}"><div style="min-width:0"><span>${esc(snip(p.content, 110))}</span><br><small class="muted">${ago(p.created_at)} · ${p.like_count} likes · ${p.comment_count} comments</small></div><span class="r">${badge(p.status, POST_KIND[p.status])}</span></a>`).join('')}</div>` : empty('No posts')}</section>
    <section class="card" style="margin-top:16px"><div class="card-head"><h2>Moderation history</h2></div>${timeline(d.history)}</section>`;
  el.onclick = (e) => { const b = e.target.closest('[data-a]'); if (!b) return; const a = b.dataset.a, [t, help, need, danger, ok, verb] = ACT[a];
    dialog({ title: `${t}: ${who(m.full_name, m.email)}`, help, noteLabel: `Moderation note ${need ? '(required)' : '(optional)'}`, needNote: need, confirm: verb, danger, path: `/api/community/members/${encodeURIComponent(id)}/action`, build: () => ({ action: a }), done: () => detail(el, id), ok }); };
}
const reports = (r) => r.rows == null ? failed(r.error) : !r.rows.length ? empty('No reports against this member', 'Reports about this member or their content will be listed here.') : `<div class="list">${r.rows.map(x => `<a class="row" href="#community/reports/${esc(x.id)}"><div style="min-width:0"><b style="font-weight:500">${esc(TYPE_LABEL[x.target_type] || x.target_type)} · ${esc(x.reason || 'No reason given')}</b><br><small class="muted">by ${esc(who(x.reporter_name, x.reporter_email))} · ${ago(x.created_at)}${x.moderation_note ? ' · ' + esc(snip(x.moderation_note, 60)) : ''}</small></div><span class="r">${badge(x.status, REPORT_KIND[x.status])}</span></a>`).join('')}</div>`;
