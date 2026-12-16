// Notifications: announcements to all clients / all trainers / selected users (now or scheduled), delivery tracking, and the existing admin alerts.
import { icon, esc, badge, ago, person, toast } from '../ui.js';
import { api } from '../api.js';
import { param, query } from '../router.js';
import { empty, failed } from './states.js';
import { dt } from './audit.js';
import { dialog } from './clients.js';
import { lists } from './lists.js';
import { A_KIND, A_AUD, A_STATE, A_STATE_KIND, ROLE, opts, nav, setup } from './support-kit.js';

const TABS = [['announcements', 'Announcements'], ['new', 'New announcement'], ['alerts', 'Admin alerts']];
const SFILTER = [['all', 'All'], ['sent', 'Sent'], ['scheduled', 'Scheduled'], ['cancelled', 'Cancelled']];
const head = (tab, t, sub) => `${nav('notifications')}<div class="page-head"><div><h1>${t}</h1><p>${sub}</p></div></div><div class="tabs" style="margin-bottom:14px">${TABS.map(([k, l]) => `<a href="#notifications${k === 'announcements' ? '' : '/' + k}"><button class="${tab === k ? 'on' : ''}" tabindex="-1">${l}</button></a>`).join('')}</div>`;
const pct = (n, of) => of ? Math.round(100 * n / of) + '%' : '—';

export default function (el) {
  const p = param();
  if (p === 'new') return compose(el);
  if (p === 'alerts') return alerts(el);
  return p ? detail(el, p) : list(el);
}
function alerts(el) {
  const holder = document.createElement('div'); el.innerHTML = head('alerts', 'Notifications', 'Alerts for admins, such as new reports and sign-ups.'); el.append(holder);
  return lists.render('notifications')(holder).then(() => holder.querySelector('.page-head')?.remove());
}

async function list(el) {
  const q0 = query(); let st = { state: SFILTER.some(t => t[0] === q0.get('state')) ? q0.get('state') : 'all', page: Math.max(1, +q0.get('page') || 1) };
  el.innerHTML = head('announcements', 'Notifications', 'Announcements and important updates sent to clients and trainers.') + `<div class="card"><div class="toolbar"><div class="tabs" id="tabs"></div><a class="btn primary r" href="#notifications/new">${icon('plus')}New announcement</a></div><div id="cb"></div></div>`;
  const box = () => el.querySelector('#cb'); let seq = 0;
  async function load() {
    const my = ++seq; box().innerHTML = '<div class="empty muted" aria-busy="true">Loading…</div>';
    history.replaceState(null, '', ('#notifications?' + new URLSearchParams(Object.entries({ state: st.state === 'all' ? '' : st.state, page: st.page > 1 ? st.page : '' }).filter(([, v]) => v))).replace(/\?$/, ''));
    let d; try { d = await api(`/api/notifications/announcements?state=${st.state === 'all' ? '' : st.state}&page=${st.page}`); } catch (e) { if (my === seq) box().innerHTML = setup(e); return; }
    if (my !== seq || !el.isConnected) return;
    el.querySelector('#tabs').innerHTML = SFILTER.map(([k, l]) => `<button data-t="${k}" class="${st.state === k ? 'on' : ''}">${l}${d.counts?.[k] != null ? ` (${d.counts[k]})` : ''}</button>`).join('');
    if (d.rows == null) { box().innerHTML = failed(d.error === 'missing' ? 'support' : d.error); return; }
    if (!d.rows.length) { box().innerHTML = st.state !== 'all' ? empty('Nothing here', 'Try another filter.') : empty('No announcements yet', 'Send your first announcement to clients, trainers or selected users.'); return; }
    const pages = Math.max(1, Math.ceil(d.total / d.size));
    box().innerHTML = `<div class="table-wrap"><table><thead><tr><th>Announcement</th><th>Type</th><th>Recipients</th><th>Status</th><th>Delivered</th><th>Read</th><th>Date</th><th></th></tr></thead><tbody>${d.rows.map(a => `<tr>
      <td style="max-width:300px;white-space:normal"><b style="font-weight:500">${esc(a.title)}</b><br><small class="muted">${esc(String(a.message).slice(0, 90))}${String(a.message).length > 90 ? '…' : ''}</small></td>
      <td>${badge(A_KIND[a.kind] || a.kind, a.kind === 'important' ? 'warn' : 'info')}</td><td>${esc(A_AUD[a.audience] || a.audience)}<br><small class="muted">${a.recipient_count} user${a.recipient_count === 1 ? '' : 's'}</small></td>
      <td>${badge(A_STATE[a.state] || a.state, A_STATE_KIND[a.state])}</td><td>${a.state === 'sent' ? `${a.delivered_count}/${a.sent_count}` : '—'}</td><td>${a.state === 'sent' ? `${a.read_count}/${a.sent_count} <small class="muted">${pct(a.read_count, a.sent_count)}</small>` : '—'}</td>
      <td>${a.state === 'scheduled' ? `<small>Sends ${esc(dt(a.scheduled_for))}</small>` : `<span title="${esc(dt(a.created_at))}">${ago(a.created_at)}</span>`}</td><td class="act"><a class="btn sm" href="#notifications/${esc(a.id)}">View</a></td></tr>`).join('')}</tbody></table></div>
      <div class="pager"><span>Showing ${(d.page - 1) * d.size + 1}–${(d.page - 1) * d.size + d.rows.length} of ${d.total}</span><span style="display:flex;gap:6px"><button class="btn sm" data-pg="${d.page - 1}" ${d.page <= 1 ? 'disabled' : ''}>Prev</button><button class="btn sm" data-pg="${d.page + 1}" ${d.page >= pages ? 'disabled' : ''}>Next</button></span></div>`;
  }
  el.onclick = (e) => { const t = e.target.closest('[data-t]'), p = e.target.closest('[data-pg]'); if (t) { st.state = t.dataset.t; st.page = 1; load(); } else if (p && !p.disabled) { st.page = +p.dataset.pg; load(); } };
  load();
}

async function detail(el, id) {
  const back = '<a href="#notifications" class="muted">← All announcements</a>';
  el.innerHTML = head('announcements', 'Announcement', back) + '<div class="card"><div class="empty muted" aria-busy="true">Loading…</div></div>';
  let d; try { d = await api(`/api/notifications/announcements/${encodeURIComponent(id)}`); } catch (e) { el.innerHTML = head('announcements', 'Announcement', back) + (e.status === 404 ? `<div class="card">${empty('Announcement not found')}</div>` : setup(e)); return; }
  const a = d.announcement, sent = a.state === 'sent', rec = d.recipients?.rows;
  el.innerHTML = head('announcements', esc(a.title), back) + `<div class="grid g2"><section class="card"><div class="card-head"><h2>Message</h2>${badge(A_STATE[a.state] || a.state, A_STATE_KIND[a.state])}</div>
      <p style="white-space:pre-wrap;overflow-wrap:anywhere;margin:0 0 12px">${esc(a.message)}</p>
      <dl class="dl"><dt>Type</dt><dd>${esc(A_KIND[a.kind] || a.kind)}</dd><dt>Sent to</dt><dd>${esc(A_AUD[a.audience] || a.audience)} (${a.recipient_count})</dd><dt>${a.state === 'scheduled' ? 'Sends at' : 'Date'}</dt><dd>${esc(dt(a.scheduled_for || a.created_at))}</dd><dt>Created by</dt><dd>${esc(a.created_by_email || 'Unknown admin')}<br><small class="muted">${esc(dt(a.created_at))}</small></dd></dl>
      ${a.state === 'cancelled' ? `<div class="notice">Cancelled by ${esc(a.cancelled_by_email || 'an admin')} on ${esc(dt(a.cancelled_at))}${a.cancel_note ? `<br>${esc(a.cancel_note)}` : ''}</div>` : ''}
      ${a.state === 'scheduled' ? `<div class="quick" style="margin-top:12px"><button class="btn danger" id="cancel">Cancel scheduled send</button></div>` : ''}</section>
    <section class="card"><div class="card-head"><h2>Delivery</h2></div>${sent ? `<div class="grid g3 kpis" style="margin:0"><div class="card kpi"><div class="top"><span>Sent</span></div><b>${a.sent_count}</b></div><div class="card kpi"><div class="top"><span>Delivered</span></div><b>${a.delivered_count}</b></div><div class="card kpi"><div class="top"><span>Read</span></div><b>${a.read_count}</b></div></div>
      <p class="muted" style="margin:12px 0 0;font-size:13px">Delivered means the user's app has received it; read means they opened it. ${pct(a.read_count, a.sent_count)} read so far.</p>` : empty(a.state === 'scheduled' ? 'Not sent yet' : 'Never sent', a.state === 'scheduled' ? 'Delivery numbers appear after the send time.' : 'This announcement was cancelled before it was sent.')}</section></div>
    <section class="card" style="margin-top:16px"><div class="card-head"><h2>Recipients</h2><span class="muted r">${rec ? rec.length : 0}</span></div>${rec == null ? failed(d.recipients?.error) : !rec.length ? empty('No recipients', 'Pending deliveries were removed when this was cancelled.') :
      `<div class="table-wrap"><table><thead><tr><th>User</th><th>Role</th><th>Delivery</th><th>Read</th></tr></thead><tbody>${rec.map(r => `<tr><td>${person(r.profiles?.full_name || r.profiles?.email || 'Unknown user', r.profiles?.email || '')}</td><td>${badge(ROLE[r.profiles?.role] || '—', 'info')}</td>
      <td>${r.delivered_at ? badge('Delivered', 'good') + `<br><small class="muted">${esc(dt(r.delivered_at))}</small>` : new Date(r.deliver_at) > new Date() ? badge('Scheduled', 'info') + `<br><small class="muted">${esc(dt(r.deliver_at))}</small>` : badge('Sent', 'warn') + '<br><small class="muted">Not yet received</small>'}</td>
      <td>${r.read_at ? badge('Read', 'good') + `<br><small class="muted">${esc(dt(r.read_at))}</small>` : '<span class="muted">Unread</span>'}</td></tr>`).join('')}</tbody></table></div>`}</section>`;
  el.querySelector('#cancel')?.addEventListener('click', () => dialog({ title: 'Cancel scheduled announcement', help: 'No one will receive it. The announcement stays in the list as cancelled.', noteLabel: 'Reason (optional)', needNote: false, confirm: 'Cancel send', danger: true, path: `/api/notifications/announcements/${encodeURIComponent(id)}/cancel`, done: () => detail(el, id), ok: 'Announcement cancelled' }));
}

function compose(el) {
  const sel = new Map(); const localMin = () => { const d = new Date(Date.now() + 5 * 6e4); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
  el.innerHTML = head('new', 'New announcement', 'Write a message and choose who receives it.') + `<form class="card" id="f" novalidate style="max-width:760px">
    <label class="field"><span>Type</span><select id="kind">${opts(A_KIND)}</select></label>
    <label class="field"><span>Title</span><input id="title" maxlength="120" placeholder="e.g. New workout tracker is live" autocomplete="off"></label>
    <label class="field"><span>Message</span><textarea id="msg" maxlength="2000" rows="5" placeholder="Write the message users will see"></textarea><small class="muted" id="cnt">0 / 2000</small></label>
    <label class="field"><span>Recipients</span><select id="aud">${opts(A_AUD)}</select></label>
    <div id="pick" hidden><label class="field"><span>Find users</span><div class="row-inline"><select class="inp" id="prole" aria-label="Role filter">${opts(ROLE, 'Clients and trainers')}</select><input id="pq" maxlength="50" placeholder="Search name or email" autocomplete="off" aria-label="Search users"></div></label>
      <div id="res" class="picklist"></div><p class="muted" style="margin:8px 0 4px">Selected (<span id="sn">0</span>)</p><div id="chips" class="chips"></div></div>
    <label class="field"><span>When</span><select id="when"><option value="now">Send now</option><option value="later">Schedule for later</option></select></label>
    <label class="field" id="whenbox" hidden><span>Send at (your local time)</span><input type="datetime-local" id="at" min="${localMin()}"></label>
    <div class="err" id="err" role="alert" style="color:var(--bad);min-height:20px;font-size:14px"></div>
    <div class="quick"><button class="btn primary" id="go" type="submit">${icon('bell')}Send announcement</button><a class="btn" href="#notifications">Cancel</a></div></form>`;
  const $ = (s) => el.querySelector(s);
  $('#msg').oninput = () => { $('#cnt').textContent = `${$('#msg').value.length} / 2000`; };
  $('#aud').onchange = () => { $('#pick').hidden = $('#aud').value !== 'selected'; if (!$('#pick').hidden) search(); };
  $('#when').onchange = () => { $('#whenbox').hidden = $('#when').value !== 'later'; $('#go').lastChild.textContent = $('#when').value === 'later' ? 'Schedule announcement' : 'Send announcement'; };
  const chips = () => { $('#sn').textContent = sel.size; $('#chips').innerHTML = [...sel.values()].map(u => `<span class="chip">${esc(u.full_name || u.email)} <button type="button" data-rm="${esc(u.id)}" aria-label="Remove ${esc(u.full_name || u.email)}">×</button></span>`).join('') || '<span class="muted">No one selected yet.</span>'; };
  let seq = 0, timer;
  async function search() {
    const my = ++seq, r = $('#res'); r.innerHTML = '<span class="muted">Searching…</span>';
    try { const d = await api(`/api/notifications/recipients?role=${$('#prole').value}&q=${encodeURIComponent($('#pq').value.trim())}`); if (my !== seq) return;
      r.innerHTML = !d.rows?.length ? '<span class="muted">No matching users.</span>' : d.rows.map(u => `<button type="button" class="pick" data-add="${esc(u.id)}" data-n="${esc(u.full_name || u.email)}" data-e="${esc(u.email || '')}" ${sel.has(u.id) ? 'disabled' : ''}>${person(u.full_name || u.email, `${u.email || ''} · ${ROLE[u.role] || u.role}`)}</button>`).join('');
    } catch (e) { if (my === seq) r.innerHTML = `<span style="color:var(--bad)">${esc(e.message)}</span>`; }
  }
  $('#pq').oninput = () => { clearTimeout(timer); timer = setTimeout(search, 250); }; $('#prole').onchange = search; chips();
  el.onclick = (e) => { const a = e.target.closest('[data-add]'), rm = e.target.closest('[data-rm]');
    if (a && !a.disabled) { sel.set(a.dataset.add, { id: a.dataset.add, full_name: a.dataset.n, email: a.dataset.e }); a.disabled = true; chips(); } else if (rm) { sel.delete(rm.dataset.rm); chips(); search(); } };
  $('#f').onsubmit = (e) => { e.preventDefault();
    const err = $('#err'), title = $('#title').value.trim(), message = $('#msg').value.trim(), audience = $('#aud').value, later = $('#when').value === 'later'; err.textContent = '';
    if (title.length < 2) return void (err.textContent = 'Enter a title (at least 2 characters).'); if (!message) return void (err.textContent = 'Write a message.');
    if (audience === 'selected' && !sel.size) return void (err.textContent = 'Select at least one recipient.');
    let when = null; if (later) { const v = $('#at').value, d = new Date(v); if (!v || isNaN(d) || d <= new Date(Date.now() + 60000)) return void (err.textContent = 'Choose a send time at least a few minutes from now.'); when = d.toISOString(); }
    const who = audience === 'selected' ? `${sel.size} selected user${sel.size === 1 ? '' : 's'}` : A_AUD[audience].toLowerCase();
    import('../ui.js').then(({ modal }) => modal({ title: later ? 'Schedule announcement?' : 'Send announcement?', body: `<p class="muted">“${esc(title)}” will go to <b>${esc(who)}</b>${later ? ` on ${esc(dt(when))}` : ' right away'}. ${later ? 'You can cancel it until it is sent.' : 'This cannot be undone.'}</p><div class="err" id="merr" role="alert" style="color:var(--bad);font-size:14px"></div>`, confirm: later ? 'Schedule' : 'Send',
      onConfirm: (m) => { const b = m.querySelector('[data-ok]'); b.disabled = true; b.textContent = 'Sending…';
        api('/api/notifications/announcements', { method: 'POST', body: JSON.stringify({ title, message, kind: $('#kind').value, audience, user_ids: audience === 'selected' ? [...sel.keys()] : undefined, scheduled_for: when }) })
          .then(r => { document.getElementById('modal-root').innerHTML = ''; toast(later ? 'Announcement scheduled' : `Sent to ${r.recipients ?? ''} users`.replace('  ', ' ')); location.hash = '#notifications/' + (r.id || ''); })
          .catch(x => { m.querySelector('#merr').textContent = x.message; b.disabled = false; b.textContent = later ? 'Schedule' : 'Send'; }); return false; } })); };
}
