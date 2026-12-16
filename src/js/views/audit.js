// Admin activity log: every admin sign-in / sign-out, trainer decision, account change, assignment, community moderation, notification, complaint action and report export.
// Read-only: the log is append-only in the database and this page has no way to change it.
import { badge, ago, esc, icon } from '../ui.js';
import { api } from '../api.js';
import { query } from '../router.js';
import { empty, failed } from './states.js';
export const AUDIT_LABEL = { client_activate: 'Client activated', client_suspend: 'Client suspended', client_deactivate: 'Client deactivated', link_assign: 'Trainer assigned', link_reassign: 'Trainer reassigned', link_unlink: 'Trainer unlinked', link_end_on_deactivate: 'Trainer link ended (account deactivated)',
  trainer_approve: 'Trainer approved', trainer_reject: 'Trainer rejected', trainer_request_resubmission: 'Resubmission requested', trainer_suspend: 'Trainer suspended', trainer_reactivate: 'Trainer reactivated', trainer_activate: 'Trainer activated', complaint_reply: 'Complaint reply sent', complaint_in_progress: 'Complaint in progress', complaint_resolved: 'Complaint resolved', complaint_closed: 'Complaint closed', complaint_open: 'Complaint re-opened', complaint_priority: 'Complaint priority changed', complaint_note: 'Complaint note added',
  announcement_sent: 'Announcement sent', announcement_scheduled: 'Announcement scheduled', announcement_cancelled: 'Announcement cancelled',
  admin_login: 'Signed in', admin_logout: 'Signed out', report_exported: 'Report exported to CSV',
  post_removed: 'Post removed', post_restored: 'Post restored', comment_removed: 'Comment removed', comment_restored: 'Comment restored', user_warned: 'Member warned', user_suspended: 'Member suspended from community', user_blocked: 'Member blocked from community', user_reactivated: 'Member community access restored',
  report_reviewing: 'Community report under review', report_dismissed: 'Community report dismissed', report_resolved: 'Community report actioned', group_created: 'Group created', group_edited: 'Group edited', group_deleted: 'Group deleted', member_added: 'Added to group', member_removed: 'Removed from group' };
export const auditKind = (a) => /suspend|reject|deactivate|unlink|cancelled|closed|removed$|blocked|deleted|logout/.test(a) && !/^member_/.test(a) ? 'bad' : /approve|activate|assign|reactivate|resolved|sent|restored|created|added|login/.test(a) ? 'good' : /warned|scheduled/.test(a) ? 'warn' : 'info';
export const dt = (d) => d ? new Date(d).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '—';
const TABS = [['all', 'All'], ['session', 'Sign-ins'], ['trainer', 'Trainers'], ['client', 'Clients'], ['community', 'Community'], ['notification', 'Notifications'], ['complaint', 'Complaints'], ['report', 'Reports']];
const LINK = { trainer: (r) => `trainers/${r.target_id}`, client: (r) => `clients/${r.target_id}`, link: (r) => `clients/${r.target_id}`, complaint: (r) => `support/${r.target_id}`, announcement: (r) => `notifications/${r.target_id}`,
  post: (r) => `community/posts/${r.target_id}`, user: (r) => `community/members/${r.target_id}`, report: (r) => `community/reports/${r.target_id}` };
const KIND = { session: 'Sign-in', trainer: 'Trainer', client: 'Client', link: 'Assignment', complaint: 'Complaint', announcement: 'Announcement', post: 'Post', comment: 'Comment', user: 'Member', report: 'Report', group: 'Group' };
const target = (r) => { const l = r.target_id && LINK[r.target_type]?.(r), name = r.target_label || (r.target_type === 'session' ? '' : 'Unknown record');
  return `${KIND[r.target_type] ? `<small class="muted">${KIND[r.target_type]}</small><br>` : ''}${l ? `<a href="#${esc(l)}" style="display:inline">${esc(name)}</a>` : esc(name)}${r.details?.to_trainer_name ? `<br><small class="muted">→ ${esc(r.details.to_trainer_name)}</small>` : ''}`; };
const ymd = () => new Date().toISOString().slice(0, 10);

export default async function (el) {
  const q0 = query(), st = { category: TABS.some(t => t[0] === q0.get('category')) ? q0.get('category') : 'all', admin: q0.get('admin') || '', q: q0.get('q') || '', from: q0.get('from') || '', to: q0.get('to') || '', page: Math.max(1, +q0.get('page') || 1) };
  el.innerHTML = `<div class="page-head"><div><h1>Admin activity log</h1><p>Who did what and when. Entries cannot be edited or deleted. Times are shown in your local time.</p></div></div>
    <div class="card"><div class="toolbar"><div class="tabs" id="tabs"></div></div>
    <div class="toolbar"><label class="search">${icon('search')}<input id="aq" value="${esc(st.q)}" placeholder="Search action, record or note" aria-label="Search the activity log" maxlength="50"></label>
      <select class="inp" id="aa" aria-label="Filter by admin"><option value="">All admins</option></select>
      <label class="dt"><span>From</span><input type="date" id="af" value="${esc(st.from)}" max="${ymd()}"></label><label class="dt"><span>To</span><input type="date" id="at" value="${esc(st.to)}" max="${ymd()}"></label>
      <button class="btn sm" id="aclear">Clear</button><span class="muted rnote" id="anote" role="alert"></span></div><div id="ab"></div></div>`;
  const $ = (s) => el.querySelector(s); let seq = 0;
  api('/api/activity/admins').then(o => { $('#aa').insertAdjacentHTML('beforeend', (o.rows || []).map(a => `<option value="${esc(a.id)}">${esc(a.name)}</option>`).join('')); $('#aa').value = st.admin; }).catch(() => {});
  const params = () => new URLSearchParams({ category: st.category === 'all' ? '' : st.category, admin: st.admin, q: st.q, from: st.from, to: st.to, page: st.page });
  async function load() {
    const my = ++seq, box = $('#ab'); if (!box) return; history.replaceState(null, '', '#audit?' + new URLSearchParams([...params()].filter(([k, v]) => v && !(k === 'page' && v == 1))));
    box.innerHTML = '<div class="empty muted" aria-busy="true">Loading…</div>';
    let d; try { d = await api('/api/activity?' + params()); } catch (e) { if (my === seq) box.innerHTML = `<div class="notice bad" role="alert" style="margin:16px">${esc(e.message)}</div>`; return; }
    if (my !== seq || !el.isConnected) return;
    $('#tabs').innerHTML = TABS.map(([k, l]) => `<button data-t="${k}" class="${st.category === k ? 'on' : ''}">${l}${d.counts?.[k] != null ? ` (${d.counts[k]})` : ''}</button>`).join('');
    if (d.rows == null) { box.innerHTML = failed(d.error === 'missing' ? 'analytics' : d.error); return; }
    if (!d.rows.length) { const f = st.q || st.admin || st.from || st.to || st.category !== 'all'; box.innerHTML = empty(f ? 'No activity matches these filters' : 'No admin activity yet', f ? 'Try clearing the filters.' : 'Sign-ins, approvals, moderation and other admin actions will be recorded here.'); return; }
    const pages = Math.max(1, Math.ceil(d.total / d.size));
    box.innerHTML = `<div class="table-wrap"><table><thead><tr><th>When</th><th>Admin</th><th>Action</th><th>Affected record</th><th>Note</th></tr></thead><tbody>${d.rows.map(r => `<tr>
      <td class="nowrap"><span title="${esc(r.created_at)}">${esc(dt(r.created_at))}</span><br><small class="muted">${ago(r.created_at)}</small></td>
      <td>${esc(r.admin_name || r.admin_email || 'Unknown admin')}${r.admin_email && r.admin_name !== r.admin_email ? `<br><small class="muted">${esc(r.admin_email)}</small>` : ''}</td>
      <td>${badge(AUDIT_LABEL[r.action] || String(r.action).replace(/_/g, ' '), auditKind(r.action))}</td><td style="max-width:300px;white-space:normal">${target(r)}</td>
      <td style="max-width:300px;white-space:normal">${esc(r.note || '')}${r.action === 'report_exported' && r.details ? `<small class="muted">${esc(r.details.period)} · ${esc(r.details.from)} to ${esc(r.details.to)} · ${esc(r.details.rows)} rows</small>` : ''}</td></tr>`).join('')}</tbody></table></div>
      <div class="pager"><span>Showing ${(d.page - 1) * d.size + 1}–${(d.page - 1) * d.size + d.rows.length} of ${d.total}</span><span style="display:flex;gap:6px"><button class="btn sm" data-pg="${d.page - 1}" ${d.page <= 1 ? 'disabled' : ''}>Newer</button><button class="btn sm" data-pg="${d.page + 1}" ${d.page >= pages ? 'disabled' : ''}>Older</button></span></div>`;
  }
  const re = () => { st.page = 1; load(); };
  el.onclick = (e) => { const t = e.target.closest('[data-t]'), p = e.target.closest('[data-pg]'); if (t) { st.category = t.dataset.t; re(); } else if (p && !p.disabled) { st.page = +p.dataset.pg; load(); } };
  $('#aa').onchange = (e) => { st.admin = e.target.value; re(); };
  const dates = () => { const f = $('#af').value, t = $('#at').value, n = $('#anote'); if (f && t && f > t) { n.textContent = 'The start date must be on or before the end date.'; return; } n.textContent = ''; st.from = f; st.to = t; re(); };
  $('#af').onchange = dates; $('#at').onchange = dates;
  $('#aclear').onclick = () => { Object.assign(st, { category: 'all', admin: '', q: '', from: '', to: '', page: 1 }); $('#aq').value = ''; $('#aa').value = ''; $('#af').value = ''; $('#at').value = ''; $('#anote').textContent = ''; load(); };
  let timer; $('#aq').addEventListener('input', (e) => { clearTimeout(timer); timer = setTimeout(() => { st.q = e.target.value.trim(); re(); }, 300); });
  await load();
}
