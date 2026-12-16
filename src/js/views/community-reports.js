// Community > Reports: review queue, report detail, review / dismiss / take action with moderation notes.
import { badge, ago, esc } from '../ui.js';
import { api } from '../api.js';
import { empty, failed } from './states.js';
import { dt } from './audit.js';
import { dialog } from './clients.js';
import { listPage, head, back, who, snip, REPORT_KIND, POST_KIND, MEMBER_KIND, TYPE_LABEL, DECISION, timeline, loadingCard, setupHint } from './community-kit.js';

const TABS = [['all', 'All'], ['pending', 'Pending'], ['reviewing', 'Reviewing'], ['resolved', 'Actioned'], ['dismissed', 'Dismissed']];
const TYPES = [['', 'All types'], ['post', 'Posts'], ['comment', 'Comments'], ['user', 'Users']];
export default function (el, id) { return id ? detail(el, id) : list(el); }

function list(el) {
  return listPage(el, { area: 'reports', title: 'Reports', sub: 'Reports raised by community members on posts, comments and other members.', tabs: TABS, select: { key: 'type', label: 'Report type', options: TYPES }, noMatch: 'No reports match these filters',
    none: ['No community reports', 'When a member reports a post, comment or another member it will show up here.'],
    table: (d) => `<table><thead><tr><th>Type</th><th>Reported</th><th>Reason</th><th>Reported by</th><th>Status</th><th>When</th><th></th></tr></thead><tbody>${d.rows.map(r => `<tr>
      <td>${badge(TYPE_LABEL[r.target_type] || r.target_type, 'info')}</td>
      <td style="max-width:280px;white-space:normal">${r.target_type === 'user' ? esc(who(r.target_user_name, r.target_user_email)) : r.target_content ? esc(snip(r.target_content, 90)) : '<span class="muted">Content no longer available</span>'}${r.target_type !== 'user' && r.target_user_name ? `<br><small class="muted">by ${esc(who(r.target_user_name, r.target_user_email))}</small>` : ''}</td>
      <td style="max-width:220px;white-space:normal">${esc(r.reason || '—')}</td><td><small>${esc(who(r.reporter_name, r.reporter_email))}</small></td>
      <td>${badge(r.status === 'resolved' ? 'actioned' : r.status, REPORT_KIND[r.status])}${r.action_taken ? `<br><small class="muted">${esc(DECISION[r.action_taken] || r.action_taken)}</small>` : ''}</td>
      <td><small class="muted">${ago(r.created_at)}</small></td><td class="act"><a class="btn sm ${r.status === 'pending' ? 'primary' : ''}" href="#community/reports/${esc(r.id)}">${r.status === 'pending' || r.status === 'reviewing' ? 'Review' : 'View'}</a></td></tr>`).join('')}</tbody></table>` });
}

async function detail(el, id) {
  el.innerHTML = head('reports', 'Report', back('reports', 'All reports')) + loadingCard();
  let d; try { d = await api(`/api/community/reports/${encodeURIComponent(id)}`); } catch (e) { el.innerHTML = head('reports', 'Report', back('reports', 'All reports')) + setupHint(e); return; }
  const r = d.report, open = r.status === 'pending' || r.status === 'reviewing', isContent = r.target_type === 'post' || r.target_type === 'comment', contentGone = isContent && r.target_content_status === 'removed';
  const link = r.target_type === 'post' ? `#community/posts/${esc(r.target_id)}` : '';
  const opts = [];
  if (r.status === 'pending') opts.push(['review', 'Mark as reviewing', '', false]);
  if (open) { opts.push(['dismiss', 'Dismiss report', '', false]);
    if (isContent && !contentGone) opts.push(['remove_content', `Remove ${r.target_type}`, 'danger', true]);
    if (r.target_user_id) opts.push(['warn_user', 'Warn user', '', true], ['suspend_user', 'Suspend user', 'danger', true], ['block_user', 'Block user', 'danger', true]); }
  el.innerHTML = head('reports', `${TYPE_LABEL[r.target_type] || 'Content'} report`, back('reports', 'All reports'), badge(r.status === 'resolved' ? 'actioned' : r.status, REPORT_KIND[r.status])) + `
    <div class="grid g2"><section class="card"><div class="card-head"><h2>Report</h2></div><dl class="dl"><dt>Reason</dt><dd><b>${esc(r.reason || 'No reason given')}</b></dd><dt>Details</dt><dd>${r.details ? esc(r.details) : '<span class="muted">None provided</span>'}</dd>
        <dt>Reported by</dt><dd>${esc(who(r.reporter_name, r.reporter_email))}${r.reporter_email && r.reporter_name ? `<br><small class="muted">${esc(r.reporter_email)}</small>` : ''}${r.reporter_id ? ` <a href="#community/members/${esc(r.reporter_id)}" style="display:inline">(profile)</a>` : ''}</dd><dt>Reported</dt><dd>${esc(dt(r.created_at))}</dd></dl>
        ${r.status === 'pending' || r.status === 'reviewing' ? '' : `<div class="notice"><b>${esc(DECISION[r.action_taken] || (r.status === 'dismissed' ? 'Dismissed' : 'Closed'))}</b> by ${esc(r.reviewed_by_email || 'an admin')} on ${esc(dt(r.reviewed_at))}${r.moderation_note ? `<br>${esc(r.moderation_note)}` : ''}</div>`}
        ${r.status === 'reviewing' ? `<div class="notice">Under review by ${esc(r.reviewed_by_email || 'an admin')} since ${esc(dt(r.reviewed_at))}.</div>` : ''}</section>
      <section class="card"><div class="card-head"><h2>Reported ${r.target_type === 'user' ? 'member' : 'content'}</h2>${r.target_content_status ? badge(r.target_content_status, POST_KIND[r.target_content_status]) : ''}</div>
        ${isContent ? `<p style="white-space:pre-wrap;overflow-wrap:anywhere;margin:0 0 12px">${r.target_content ? esc(r.target_content) : '<span class="muted">This content no longer exists.</span>'}</p>` : ''}
        ${r.target_user_id ? `<p style="margin:0"><span class="muted">${isContent ? 'Written by' : 'Member'}:</span> <a href="#community/members/${esc(r.target_user_id)}" style="display:inline"><b>${esc(who(r.target_user_name, r.target_user_email))}</b></a> ${r.target_user_status ? badge(r.target_user_status, MEMBER_KIND[r.target_user_status]) : ''}</p>` : '<p class="muted">The reported member is no longer available.</p>'}
        ${link ? `<p style="margin:12px 0 0"><a class="btn sm" href="${link}">Open the post</a></p>` : ''}</section></div>
    ${open ? `<section class="card" style="margin-top:16px"><div class="card-head"><h2>Decision</h2></div><p class="muted" style="margin:0 0 12px">Add a moderation note, then choose what happens. Actions that affect content or a member require a note. Nothing is permanently deleted.</p>
      <div class="quick">${opts.map(([k, l, cls]) => `<button class="btn ${cls}" data-d="${k}">${l}</button>`).join('')}</div></section>` : ''}
    <section class="card" style="margin-top:16px"><div class="card-head"><h2>Other reports on this ${r.target_type === 'user' ? 'member' : 'item'}</h2><span class="muted r">${d.others.rows?.length || 0}</span></div>${others(d.others)}</section>
    <section class="card" style="margin-top:16px"><div class="card-head"><h2>Moderation history</h2></div>${timeline(d.history)}</section>`;
  const TXT = { review: ['Mark as reviewing', 'Lets other admins know this report is being looked at.', false, false, 'Marked as reviewing'], dismiss: ['Dismiss report', 'Closes the report with no action on the content or member.', false, false, 'Report dismissed'],
    remove_content: [`Remove ${r.target_type}`, 'Hides the content from the community (it is kept, not deleted) and closes every open report on it.', true, true, 'Content removed'], warn_user: ['Warn user', 'Records an official warning for the member and closes this report.', true, false, 'User warned'],
    suspend_user: ['Suspend user', 'Suspends community access for the member and closes this report.', true, true, 'User suspended'], block_user: ['Block user', 'Blocks the member from the community and closes this report.', true, true, 'User blocked'] };
  el.onclick = (e) => { const b = e.target.closest('[data-d]'); if (!b) return; const k = b.dataset.d, [t, help, need, danger, ok] = TXT[k];
    dialog({ title: t, help, noteLabel: `Moderation note ${need ? '(required)' : '(optional)'}`, needNote: need, confirm: k === 'review' ? 'Mark as reviewing' : t.split(' ')[0], danger, path: `/api/community/reports/${encodeURIComponent(id)}/resolve`, build: () => ({ decision: k }), done: () => detail(el, id), ok }); };
}
const others = (o) => o.rows == null ? failed(o.error) : !o.rows.length ? empty('No other reports', 'This is the only report so far.') : `<div class="list">${o.rows.map(x => `<a class="row" href="#community/reports/${esc(x.id)}"><div style="min-width:0"><b style="font-weight:500">${esc(x.reason || 'No reason given')}</b><br><small class="muted">by ${esc(who(x.reporter_name, x.reporter_email))} · ${ago(x.created_at)}</small></div><span class="r">${badge(x.status === 'resolved' ? 'actioned' : x.status, REPORT_KIND[x.status])}</span></a>`).join('')}</div>`;
