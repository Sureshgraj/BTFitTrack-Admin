// Complaints (support requests): dashboard, filterable list, detail with conversation, priority, status, notes and history.
import { icon, esc, badge, ago, fmt, person, toast } from '../ui.js';
import { api } from '../api.js';
import { param, query } from '../router.js';
import { empty, failed } from './states.js';
import { dt } from './audit.js';
import { dialog } from './clients.js';
import { CATEGORY, STATUS, ROLE, PRIORITY, HIST, statusBadge, priorityBadge, opts, nav, setup } from './support-kit.js';

const TABS = [['all', 'All'], ['open', 'Open'], ['in_progress', 'In Progress'], ['resolved', 'Resolved'], ['closed', 'Closed']];
const snip = (s, n = 110) => { s = String(s ?? ''); return s.length > n ? s.slice(0, n) + '…' : s; };
const nm = (r) => r.user_name || r.user_email || 'Unknown user';
const dday = (d) => d ? new Date(d).toLocaleDateString(undefined, { dateStyle: 'medium' }) : '—';
const head = (t, sub, actions = '') => `${nav('support')}<div class="page-head"><div><h1>${t}</h1><p>${sub}</p></div>${actions ? `<div class="actions">${actions}</div>` : ''}</div>`;

export default function (el) { return param() ? detail(el, param()) : list(el); }

const KPI = [['total', 'Total complaints', 'flag', ''], ['pending', 'Pending issues', 'bell', 'status=open'], ['resolved', 'Resolved', 'check', 'status=resolved'], ['unread', 'Unread', 'eye', 'unread=1']];
const kpi = ([k, l, ic, q], s) => { const v = s?.[k]; return `<a class="card kpi kpi-link" href="#support${q ? '?' + q : ''}"><div class="top"><span>${l}</span><span class="ic">${icon(ic)}</span></div><b>${v?.value == null ? '—' : fmt(v.value)}</b>${v?.value == null ? `<span class="kpi-note">${v?.error === 'missing' ? 'Not set up' : 'Unavailable'}</span>` : ''}</a>`; };

async function list(el) {
  const q0 = query(), pick = (k, map) => (q0.get(k) in map ? q0.get(k) : '');
  const st = { status: TABS.some(t => t[0] === q0.get('status')) ? q0.get('status') : 'all', role: pick('role', ROLE), category: pick('category', CATEGORY), priority: pick('priority', PRIORITY), unread: q0.get('unread') === '1' ? '1' : '', q: q0.get('q') || '', page: Math.max(1, +q0.get('page') || 1) };
  el.innerHTML = head('Complaints', 'Support requests submitted by clients and trainers.') + `<div class="grid g4 kpis" id="kpis">${KPI.map(k => kpi(k, null)).join('')}</div>
    <div class="card" style="margin-top:16px"><div class="toolbar"><div class="tabs" id="tabs"></div></div>
    <div class="toolbar"><label class="search">${icon('search')}<input id="cq" value="${esc(st.q)}" placeholder="Search subject, name or email" aria-label="Search complaints" maxlength="50"></label>
      <select class="inp" id="fr" aria-label="Filter by role">${opts(ROLE, 'All roles')}</select><select class="inp" id="fc" aria-label="Filter by category">${opts(CATEGORY, 'All categories')}</select>
      <select class="inp" id="fp" aria-label="Filter by priority">${opts(PRIORITY, 'All priorities')}</select>
      <label class="check"><input type="checkbox" id="fu" ${st.unread ? 'checked' : ''}> Unread only</label></div><div id="cb"></div></div>`;
  const $ = (s) => el.querySelector(s); $('#fr').value = st.role; $('#fc').value = st.category; $('#fp').value = st.priority;
  api('/api/support/overview').then(o => { $('#kpis').innerHTML = KPI.map(k => kpi(k, o.stats)).join(''); }).catch(e => { $('#kpis').innerHTML = `<div class="card" style="grid-column:1/-1">${failed(e.status === 501 ? 'support' : 'error')}</div>`; });
  const params = () => new URLSearchParams({ status: st.status === 'all' ? '' : st.status, role: st.role, category: st.category, priority: st.priority, unread: st.unread, q: st.q, page: st.page });
  let seq = 0;
  async function load() {
    const my = ++seq, box = $('#cb'); if (!box) return;
    history.replaceState(null, '', ('#support?' + new URLSearchParams([...params()].filter(([k, v]) => v && !(k === 'page' && v == 1)))).replace(/\?$/, ''));
    box.innerHTML = '<div class="empty muted" aria-busy="true">Loading…</div>';
    let d; try { d = await api('/api/support/complaints?' + params()); } catch (e) { if (my === seq) box.innerHTML = setup(e); return; }
    if (my !== seq || !el.isConnected) return;
    $('#tabs').innerHTML = TABS.map(([k, l]) => `<button data-t="${k}" class="${st.status === k ? 'on' : ''}">${l}${d.counts?.[k] != null ? ` (${d.counts[k]})` : ''}</button>`).join('');
    if (d.rows == null) { box.innerHTML = failed(d.error === 'missing' ? 'support' : d.error); return; }
    if (!d.rows.length) { const f = st.q || st.role || st.category || st.priority || st.unread || st.status !== 'all'; box.innerHTML = empty(f ? 'No complaints match these filters' : 'No complaints yet', f ? 'Try clearing the search or filters.' : 'When a client or trainer submits a support request it will appear here.'); return; }
    const pages = Math.max(1, Math.ceil(d.total / d.size));
    box.innerHTML = `<div class="table-wrap"><table><thead><tr><th>User</th><th>Role</th><th>Category</th><th>Complaint</th><th>Priority</th><th>Status</th><th>Date</th><th></th></tr></thead><tbody>${d.rows.map(r => `<tr class="${r.admin_unread ? 'unread' : ''}">
      <td>${person(nm(r), r.user_email || '')}</td><td>${badge(ROLE[r.user_role] || r.user_role || '—', 'info')}</td><td>${esc(CATEGORY[r.category] || r.category)}</td>
      <td style="max-width:320px;white-space:normal"><b style="font-weight:${r.admin_unread ? 600 : 500}">${esc(snip(r.subject, 70))}</b>${r.admin_unread ? ` ${badge('New', 'info')}` : ''}<br><small class="muted">${esc(snip(r.description))}</small></td>
      <td>${priorityBadge(r.priority)}</td><td>${statusBadge(r.status)}${r.awaiting_admin && ['open', 'in_progress'].includes(r.status) ? '<br><small class="muted">Awaiting reply</small>' : ''}</td>
      <td><span title="${esc(dt(r.created_at))}">${dday(r.created_at)}</span><br><small class="muted">${ago(r.created_at)}</small></td>
      <td class="act"><a class="btn sm ${['open', 'in_progress'].includes(r.status) ? 'primary' : ''}" href="#support/${esc(r.id)}">${['open', 'in_progress'].includes(r.status) ? 'Review' : 'View'}</a></td></tr>`).join('')}</tbody></table></div>
      <div class="pager"><span>Showing ${(d.page - 1) * d.size + 1}–${(d.page - 1) * d.size + d.rows.length} of ${d.total}</span><span style="display:flex;gap:6px"><button class="btn sm" data-pg="${d.page - 1}" ${d.page <= 1 ? 'disabled' : ''}>Prev</button><button class="btn sm" data-pg="${d.page + 1}" ${d.page >= pages ? 'disabled' : ''}>Next</button></span></div>`;
  }
  const re = () => { st.page = 1; load(); };
  el.onclick = (e) => { const t = e.target.closest('[data-t]'), p = e.target.closest('[data-pg]'); if (t) { st.status = t.dataset.t; re(); } else if (p && !p.disabled) { st.page = +p.dataset.pg; load(); } };
  $('#fr').onchange = (e) => { st.role = e.target.value; re(); }; $('#fc').onchange = (e) => { st.category = e.target.value; re(); }; $('#fp').onchange = (e) => { st.priority = e.target.value; re(); };
  $('#fu').onchange = (e) => { st.unread = e.target.checked ? '1' : ''; re(); };
  let timer; $('#cq').addEventListener('input', (e) => { clearTimeout(timer); timer = setTimeout(() => { st.q = e.target.value.trim(); re(); }, 300); });
  load();
}

const bubble = (r) => r.is_note
  ? `<div class="msg note"><div class="meta">${badge('Internal note', 'warn')} <small class="muted">${esc(r.author_email || 'Admin')} · ${dt(r.created_at)}</small></div><p>${esc(r.body)}</p></div>`
  : `<div class="msg ${r.author_kind === 'admin' ? 'admin' : 'user'}"><div class="meta"><b>${r.author_kind === 'admin' ? 'Support' : 'User'}</b> <small class="muted">${esc(r.author_email || '')} · ${dt(r.created_at)}</small></div><p>${esc(r.body)}</p></div>`;
const histRow = (h) => `<li><div>${badge(HIST[h.event] || h.event, h.event === 'status_changed' ? 'info' : '')}${h.event === 'status_changed' && h.details ? ` <small>${esc(STATUS[h.details.from] || h.details.from)} → <b>${esc(STATUS[h.details.to] || h.details.to)}</b>${h.details.automatic ? ' (on first reply)' : ''}</small>` : ''}${h.event === 'priority_changed' && h.details ? ` <small>${esc(PRIORITY[h.details.from] || h.details.from)} → <b>${esc(PRIORITY[h.details.to] || h.details.to)}</b></small>` : ''}</div>
  <small class="muted">${esc(h.actor_email || 'Unknown')}${h.actor_kind === 'user' ? ' (user)' : ''} · ${dt(h.created_at)}</small>${h.note ? `<p style="margin:4px 0 0">${esc(h.note)}</p>` : ''}</li>`;
const NEXT = { open: [['in_progress', 'Mark In Progress'], ['resolved', 'Resolve'], ['closed', 'Close']], in_progress: [['resolved', 'Resolve'], ['closed', 'Close']], resolved: [['open', 'Re-open'], ['closed', 'Close']], closed: [] };
const SDLG = { in_progress: ['Mark as In Progress', 'Shows the user that you are working on it. They are notified.', false, false, 'Marked as in progress'], resolved: ['Resolve complaint', 'Marks the issue as fixed. The user is notified and sees your note.', true, false, 'Complaint resolved'],
  closed: ['Close complaint', 'Closes the request for good. No more replies can be added. The user is notified.', true, true, 'Complaint closed'], open: ['Re-open complaint', 'Moves the request back to Open. The user is notified.', false, false, 'Complaint re-opened'] };

async function detail(el, id) {
  const back = '<a href="#support" class="muted">← All complaints</a>';
  el.innerHTML = head('Complaint', back) + '<div class="card"><div class="empty muted" aria-busy="true">Loading…</div></div>';
  let d; try { d = await api(`/api/support/complaints/${encodeURIComponent(id)}`); } catch (e) { el.innerHTML = head('Complaint', back) + (e.status === 404 ? `<div class="card">${empty('Complaint not found', 'It may have been removed.')}</div>` : setup(e)); return; }
  const c = d.complaint, closed = c.status === 'closed', msgs = d.replies?.rows;
  if (c.admin_unread) api(`/api/support/complaints/${encodeURIComponent(id)}/read`, { method: 'POST', body: '{}' }).catch(() => {});
  el.innerHTML = head(esc(snip(c.subject, 90)), back, `${priorityBadge(c.priority)} ${statusBadge(c.status)}`) + `
    <div class="grid g2"><section class="card"><div class="card-head"><h2>Request</h2></div>
      <dl class="dl"><dt>User</dt><dd>${esc(nm(c))}<br><small class="muted">${esc(c.user_email || '')}</small></dd><dt>Role</dt><dd>${badge(ROLE[c.user_role] || c.user_role || '—', 'info')}</dd>
        <dt>Category</dt><dd>${esc(CATEGORY[c.category] || c.category)}</dd><dt>Submitted</dt><dd>${esc(dt(c.created_at))}</dd><dt>Description</dt><dd style="white-space:pre-wrap">${esc(c.description)}</dd></dl>
      ${c.resolution_note && ['resolved', 'closed'].includes(c.status) ? `<div class="notice"><b>${c.status === 'closed' ? 'Closing' : 'Resolution'} note</b><br>${esc(c.resolution_note)}</div>` : ''}</section>
    <section class="card"><div class="card-head"><h2>Manage</h2></div>
      <label class="field"><span>Priority</span><select class="inp" id="pri" style="width:100%" ${closed ? 'disabled' : ''}>${opts(PRIORITY)}</select></label>
      <p class="muted" style="margin:0 0 8px">Status</p><div class="quick" id="sact">${closed ? '<span class="muted">This complaint is closed. It can no longer be changed.</span>' : NEXT[c.status].map(([k, l]) => `<button class="btn ${k === 'closed' ? 'danger' : k === 'resolved' ? 'primary' : ''}" data-s="${k}">${l}</button>`).join('')}</div></section></div>
    <section class="card" style="margin-top:16px"><div class="card-head"><h2>Conversation</h2><span class="muted r">${msgs ? msgs.filter(m => !m.is_note).length : 0} messages</span></div>
      <div class="thread" id="thread">${msgs == null ? failed(d.replies?.error) : msgs.length ? msgs.map(bubble).join('') : empty('No replies yet', 'Write the first reply below. The user is notified when you send it.')}</div>
      ${closed ? '' : `<label class="field" style="margin-top:14px"><span>Reply to ${esc(nm(c))}</span><textarea id="rb" maxlength="4000" placeholder="Write a reply the user will see"></textarea></label><div class="err" id="rerr" role="alert" style="color:var(--bad);min-height:18px;font-size:13px"></div>
      <div class="quick"><button class="btn primary" id="rsend">${icon('chat')}Send reply</button><button class="btn" id="nadd">Add internal note</button></div>
      <p class="muted" style="margin:8px 0 0;font-size:13px">Replies are stored with the conversation and sent to the user as a notification. Internal notes are never shown to the user.</p>`}</section>
    <section class="card" style="margin-top:16px"><div class="card-head"><h2>History</h2></div>${d.history?.rows == null ? failed(d.history?.error) : d.history.rows.length ? `<ol class="timeline">${d.history.rows.map(histRow).join('')}</ol>` : empty('No history yet')}</section>`;
  const pri = el.querySelector('#pri'); if (pri) { pri.value = c.priority; pri.onchange = () => {
    const to = pri.value, back_ = c.priority; pri.value = back_;
    dialog({ title: `Set priority to ${PRIORITY[to]}`, help: 'The change is recorded in the complaint history and the audit log.', noteLabel: 'Reason (optional)', needNote: false, confirm: 'Set priority', path: `/api/support/complaints/${encodeURIComponent(id)}/priority`, build: () => ({ priority: to }), done: () => detail(el, id), ok: 'Priority updated' }); }; }
  el.onclick = async (e) => {
    const s = e.target.closest('[data-s]'); if (s) { const k = s.dataset.s, [t, help, need, danger, ok] = SDLG[k];
      return dialog({ title: t, help, noteLabel: `Note for the user and the record ${need ? '(required)' : '(optional)'}`, needNote: need, confirm: t.split(' ')[0], danger, path: `/api/support/complaints/${encodeURIComponent(id)}/status`, build: () => ({ status: k }), done: () => detail(el, id), ok }); }
    if (e.target.closest('#nadd')) return dialog({ title: 'Add internal note', help: 'Only admins can see internal notes. They are kept in the complaint history.', noteLabel: 'Note (required)', needNote: true, confirm: 'Add note', path: `/api/support/complaints/${encodeURIComponent(id)}/note`, done: () => detail(el, id), ok: 'Note added' });
    const sb = e.target.closest('#rsend'); if (sb) { const ta = el.querySelector('#rb'), err = el.querySelector('#rerr'), body = ta.value.trim(); err.textContent = ''; if (!body) { err.textContent = 'Write a reply first.'; return; }
      sb.disabled = true; try { await api(`/api/support/complaints/${encodeURIComponent(id)}/reply`, { method: 'POST', body: JSON.stringify({ body }) }); toast('Reply sent'); detail(el, id); } catch (x) { err.textContent = x.message; sb.disabled = false; } }
  };
}
