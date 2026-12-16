// Trainer management: list (tabs, search), profile, verification actions, certificate preview.
import { person, badge, ago, esc, modal, toast, icon, avatar } from '../ui.js';
import { api, getMe } from '../api.js';
import { param, query } from '../router.js';
import { empty, failed } from './states.js';

const LABEL = { pending: 'Pending', resubmission_requested: 'Resubmission requested', verified: 'Verified', rejected: 'Rejected', suspended: 'Suspended' };
const KIND = { pending: 'warn', resubmission_requested: 'info', verified: 'good', rejected: 'bad', suspended: 'bad' };
const ACTION_LABEL = { approve: 'Approved', reject: 'Rejected', request_resubmission: 'Resubmission requested', suspend: 'Suspended', reactivate: 'Reactivated', activate: 'Activated' };
const TABS = [['pending', 'Pending'], ['verified', 'Verified'], ['rejected', 'Rejected'], ['suspended', 'Suspended'], ['all', 'All']];
const nm = (p) => p?.full_name || p?.email || 'Unnamed trainer';
const st = (t) => badge(LABEL[t.status] || t.status || '—', KIND[t.status] || '');
const acct = (t) => t.status === 'verified' ? badge(t.is_active ? 'Active' : 'Not activated', t.is_active ? 'good' : '') : '';
const dt = (d) => d ? new Date(d).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '—';
const dday = (d) => d ? new Date(d).toLocaleDateString(undefined, { dateStyle: 'medium' }) : '—';

export default function (el) { return param() ? detail(el, param()) : list(el); }

// ---------------- list ----------------
async function list(el) {
  const q0 = query(); let state = { status: TABS.some(t => t[0] === q0.get('status')) ? q0.get('status') : 'pending', q: q0.get('q') || '', page: Math.max(1, +q0.get('page') || 1) };
  el.innerHTML = `<div class="page-head"><div><h1>Trainers</h1><p>Review applications and manage trainer accounts.</p></div></div>
    <div class="card"><div class="toolbar"><div class="tabs" id="tabs" role="tablist"></div>
    <label class="search">${icon('search')}<input id="tq" value="${esc(state.q)}" placeholder="Search name, email, speciality, city" aria-label="Search trainers" maxlength="50"></label></div><div id="tbody"></div></div>`;
  const hash = () => `#trainers?status=${state.status}${state.q ? '&q=' + encodeURIComponent(state.q) : ''}${state.page > 1 ? '&page=' + state.page : ''}`;
  let seq = 0;
  async function load() {
    const my = ++seq, box = el.querySelector('#tbody'); history.replaceState(null, '', hash());
    box.innerHTML = '<div class="empty muted" aria-busy="true">Loading…</div>';
    let d; try { d = await api(`/api/trainers?status=${state.status}&page=${state.page}&q=${encodeURIComponent(state.q)}`); } catch (e) { if (my === seq) box.innerHTML = failed('error'); return; }
    if (my !== seq || !el.isConnected) return;
    el.querySelector('#tabs').innerHTML = TABS.map(([k, l]) => `<button data-t="${k}" class="${state.status === k ? 'on' : ''}" role="tab" aria-selected="${state.status === k}">${l}${d.counts?.[k] != null ? ` (${d.counts[k]})` : ''}</button>`).join('');
    if (d.rows == null) { box.innerHTML = failed(d.error); return; }
    if (!d.rows.length) { box.innerHTML = empty(state.q ? 'No trainers match your search' : state.status === 'all' ? 'No trainers yet' : `No ${LABEL[state.status]?.toLowerCase() || state.status} trainers`, state.q ? 'Try a different search.' : 'Trainer registrations will appear here.'); return; }
    const pages = Math.max(1, Math.ceil(d.total / d.size));
    box.innerHTML = `<div class="table-wrap"><table><thead><tr><th>Trainer</th><th>Specialization</th><th>Registered</th><th>Status</th><th>Clients</th><th></th></tr></thead><tbody>${d.rows.map(t => `<tr>
      <td><a href="#trainers/${esc(t.user_id)}">${person(nm(t.profiles), t.profiles?.email || '')}</a></td><td>${esc(t.speciality || '—')}${t.city ? `<br><small class="muted">${esc(t.city)}</small>` : ''}</td>
      <td><span title="${esc(dt(t.created_at))}">${dday(t.created_at)}</span><br><small class="muted">${ago(t.created_at)}</small></td><td>${st(t)} ${acct(t)}</td><td>${t.client_count == null ? '<span class="muted">—</span>' : t.status === 'verified' || t.client_count ? t.client_count : '<span class="muted">—</span>'}</td>
      <td class="act"><a class="btn sm ${t.status === 'pending' ? 'primary' : ''}" href="#trainers/${esc(t.user_id)}">${t.status === 'pending' ? 'Review' : 'View'}</a></td></tr>`).join('')}</tbody></table></div>
      <div class="pager"><span>Showing ${(d.page - 1) * d.size + 1}–${(d.page - 1) * d.size + d.rows.length} of ${d.total}</span><span style="display:flex;gap:6px"><button class="btn sm" data-pg="${d.page - 1}" ${d.page <= 1 ? 'disabled' : ''}>Prev</button><button class="btn sm" data-pg="${d.page + 1}" ${d.page >= pages ? 'disabled' : ''}>Next</button></span></div>`;
  }
  el.onclick = (e) => { const t = e.target.closest('[data-t]'), p = e.target.closest('[data-pg]'); if (t) { state.status = t.dataset.t; state.page = 1; load(); } else if (p && !p.disabled) { state.page = +p.dataset.pg; load(); } };
  let timer; el.querySelector('#tq').addEventListener('input', (e) => { clearTimeout(timer); timer = setTimeout(() => { state.q = e.target.value.trim(); state.page = 1; load(); }, 300); });
  load();
}

// ---------------- profile ----------------
async function detail(el, id) {
  el.innerHTML = `<div class="page-head"><div><a href="#trainers" class="muted">← All trainers</a><h1 style="margin-top:6px">Trainer profile</h1></div></div><div class="empty muted" aria-busy="true">Loading…</div>`;
  let d, me; try { [d, me] = await Promise.all([api(`/api/trainers/${encodeURIComponent(id)}`), getMe()]); } catch (e) { el.querySelector('.empty').outerHTML = `<div class="card">${failed('error')}<p class="muted" style="text-align:center">${esc(e.message)}</p></div>`; return; }
  const t = d.trainer, p = t.profiles || {}, own = me.id === t.user_id, last = d.events.rows?.[0];
  const btns = own ? '' : {
    pending: ['approve', 'request_resubmission', 'reject'], resubmission_requested: ['approve', 'reject'], rejected: ['approve'],
    verified: [...(t.is_active ? [] : ['activate']), 'suspend'], suspended: ['reactivate'] }[t.status]?.map(a => `<button class="btn ${a === 'approve' || a === 'activate' || a === 'reactivate' ? 'primary' : a === 'reject' || a === 'suspend' ? 'danger' : ''}" data-a="${a}">${{ approve: t.status === 'rejected' ? 'Approve (reconsider)' : 'Approve', reject: 'Reject', request_resubmission: 'Request resubmission', suspend: 'Suspend', reactivate: 'Reactivate', activate: 'Activate account' }[a]}</button>`).join('') || '';
  const row = (k, v) => `<dt>${k}</dt><dd>${v == null || v === '' ? '<span class="muted">Not provided</span>' : esc(v)}</dd>`;
  el.innerHTML = `<div class="page-head"><div><a href="#trainers" class="muted">← All trainers</a>
      <div class="person" style="margin-top:10px;gap:14px">${avatar(nm(p))}<div><h1>${esc(nm(p))}</h1><p>${esc(p.email || '')}</p></div></div></div>
      <div class="actions" style="align-items:center">${st(t)} ${acct(t)}</div></div>
    ${own ? `<div class="card" style="margin-bottom:16px"><b>This is your own trainer profile.</b> <span class="muted">Another admin must review it.</span></div>` : ''}
    ${btns ? `<div class="card" style="margin-bottom:16px"><div class="card-head"><h2>Verification</h2></div><div class="quick">${btns}</div>${t.review_note ? `<p class="muted" style="margin-top:12px">Latest note: ${esc(t.review_note)}</p>` : ''}</div>` : ''}
    <div class="grid g2">
      <section class="card"><div class="card-head"><h2>Personal details</h2></div><dl class="dl">${row('Name', p.full_name)}${row('Email', p.email)}${row('Phone', t.phone)}${row('City', t.city)}${row('Registered', dt(t.created_at))}</dl></section>
      <section class="card"><div class="card-head"><h2>Professional details</h2></div><dl class="dl">${row('Specialization', t.speciality)}${row('Certification', t.certification)}${row('Experience', t.experience_years != null ? t.experience_years + ' years' : null)}</dl>
        <b style="font-weight:500">About</b><p style="white-space:pre-wrap;margin-top:4px" class="${t.bio ? '' : 'muted'}">${esc(t.bio || 'Not provided')}</p></section>
    </div>
    <section class="card" style="margin-top:16px"><div class="card-head"><h2>Linked clients</h2><span class="muted r">${(d.clients?.rows || []).filter(l => !l.ended_at).length} active</span></div>${linked(d.clients, t)}</section>
    <section class="card" style="margin-top:16px"><div class="card-head"><h2>Certificates</h2><span class="muted r">${d.certificates.rows?.length || 0} on file</span></div><div id="certs">${certs(d.certificates)}</div></section>
    <div class="grid g2" style="margin-top:16px">
      <section class="card"><div class="card-head"><h2>Verification decisions</h2></div>${timeline(d.events)}</section>
      <section class="card"><div class="card-head"><h2>Admin records</h2></div><dl class="dl">${row('Current status', LABEL[t.status] || t.status)}${row('Account', t.status === 'verified' ? (t.is_active ? 'Active' : 'Not activated') : t.status === 'suspended' ? 'Suspended' : 'Not active')}${row('Verified on', t.verified_at ? dt(t.verified_at) : null)}${row('Last reviewed by', last?.admin_email)}${row('Last reviewed', t.reviewed_at ? dt(t.reviewed_at) : null)}${row('Decisions recorded', String(d.events.rows?.length || 0))}</dl></section>
    </div>`;
  el.onclick = (e) => { const a = e.target.closest('[data-a]'); if (a) return act(a.dataset.a, t, nm(p), () => detail(el, id)); const c = e.target.closest('[data-prev]'); if (c) preview(el, c.dataset.prev, c.dataset.mime, c.dataset.name); };
}
function linked(c, t) {
  if (!c || c.rows == null) return failed(c?.error || 'missing');
  const cur = c.rows.filter(l => !l.ended_at), past = c.rows.filter(l => l.ended_at);
  if (!c.rows.length) return empty('No clients linked', 'Assign clients from a client profile.');
  const ok = t.status === 'verified' && t.is_active;
  const END = { reassigned: 'Reassigned', unlinked: 'Unlinked', client_deactivated: 'Account deactivated' };
  const who = (l) => `<a class="row" href="#clients/${esc(l.client_id)}">${person(nm(l.client), l.client?.email || '')}<span class="r">${l.client ? badge(l.client.account_status, { active: 'good', suspended: 'warn', deactivated: 'bad' }[l.client.account_status] || '') : ''}</span></a>`;
  return `${!ok && cur.length ? `<p style="color:var(--warn);margin:0 0 10px">This trainer is ${esc((LABEL[t.status] || t.status).toLowerCase())}${t.status === 'verified' ? ' and not activated' : ''}, so these clients cannot work with them. Reassign them from each client profile.</p>` : ''}
    ${cur.length ? `<div class="list">${cur.map(who).join('')}</div>` : '<p class="muted">No active clients.</p>'}
    ${past.length ? `<details style="margin-top:12px"><summary class="muted" style="cursor:pointer">Past clients (${past.length})</summary><div class="list">${past.map(l => `<div>${who(l)}<small class="muted" style="display:block;margin:-6px 0 8px">${dday(l.started_at)} to ${dday(l.ended_at)} · ${esc(END[l.ended_reason] || '')}</small></div>`).join('')}</div></details>` : ''}`;
}
function certs(c) {
  if (c.rows == null) return failed(c.error);
  if (!c.rows.length) return empty('No certificate uploaded', 'The trainer has not uploaded a certificate yet.');
  return `<div class="list">${c.rows.map((x, i) => `<div class="row" style="flex-wrap:wrap"><div style="min-width:0;flex:1"><b style="font-weight:500">${esc(x.title || x.file_name || 'Certificate')}</b> ${i === 0 ? badge('Latest', 'info') : badge('Earlier', '')}<br><small class="muted">${esc(x.issuer || 'Issuer not given')} · uploaded ${dt(x.uploaded_at)}${x.size_bytes ? ' · ' + Math.round(x.size_bytes / 1024) + ' KB' : ''}</small></div>
    <div class="r" style="display:flex;gap:6px"><button class="btn sm" data-prev="${esc(x.id)}" data-mime="${esc(x.mime_type || '')}" data-name="${esc(x.file_name || '')}">Preview</button><a class="btn sm" href="/api/certificates/${esc(x.id)}?download=1">Download</a></div><div class="prev" id="pv-${esc(x.id)}" style="flex-basis:100%"></div></div>`).join('')}</div>`;
}
function preview(el, id, mime, name) {
  const box = el.querySelector('#pv-' + CSS.escape(id)); if (!box) return;
  if (box.innerHTML) { box.innerHTML = ''; return; }
  const src = `/api/certificates/${encodeURIComponent(id)}`, isPdf = mime === 'application/pdf' || /\.pdf$/i.test(name), isImg = /^image\/(png|jpeg|webp)$/.test(mime) || /\.(png|jpe?g|webp)$/i.test(name);
  box.innerHTML = `<div class="preview-box">${isImg ? `<img src="${src}" alt="Certificate preview" loading="lazy">` : isPdf ? `<iframe src="${src}" title="Certificate PDF preview"></iframe>` : '<p class="muted">Preview is not available for this file type. Use Download.</p>'}
    <p class="muted" style="margin:8px 0 0;font-size:12px">Private file, shown only to signed-in admins. <a href="${src}" target="_blank" rel="noopener">Open in new tab</a></p></div>`;
}
function timeline(ev) {
  if (ev.rows == null) return failed(ev.error);
  if (!ev.rows.length) return empty('No decisions yet', 'Approvals, rejections and suspensions will be recorded here.');
  return `<ol class="timeline">${ev.rows.map(x => `<li><div><b style="font-weight:500">${esc(ACTION_LABEL[x.action] || x.action)}</b> <small class="muted">${esc(LABEL[x.from_status] || x.from_status || '')} → ${esc(LABEL[x.to_status] || x.to_status || '')}</small></div>
    <small class="muted">${esc(x.admin_email || 'Unknown admin')} · ${dt(x.created_at)}</small>${x.note ? `<p class="tl-note">${esc(x.note)}</p>` : ''}</li>`).join('')}</ol>`;
}

// ---------------- actions ----------------
const COPY = {
  approve: { title: 'Approve trainer', note: 'optional', btn: 'Approve', help: 'Confirms their certificate and credentials are valid.' },
  reject: { title: 'Reject application', note: 'required', btn: 'Reject', danger: true, help: 'Explain why. This is stored in the audit trail.' },
  request_resubmission: { title: 'Request resubmission', note: 'required', btn: 'Request resubmission', help: 'Say what the trainer needs to fix or upload again.' },
  suspend: { title: 'Suspend account', note: 'required', btn: 'Suspend', danger: true, help: 'The trainer loses active status until reactivated.' },
  reactivate: { title: 'Reactivate account', note: 'optional', btn: 'Reactivate', help: 'Restores the trainer as verified and active.' },
  activate: { title: 'Activate account', note: 'optional', btn: 'Activate', help: 'Lets this verified trainer start working with clients.' } };
function act(action, t, name, done) {
  const c = COPY[action], need = c.note === 'required';
  modal({ title: `${c.title}: ${name}`, confirm: c.btn, danger: !!c.danger,
    body: `<p class="muted" style="margin-bottom:12px">${c.help}</p>
      <label class="field"><span>Admin note ${need ? '(required)' : '(optional)'}</span><textarea id="an" maxlength="1000" placeholder="Write a note for the record"></textarea></label>
      ${action === 'approve' ? `<label style="display:flex;gap:8px;align-items:center;margin-bottom:6px"><input type="checkbox" id="ac" checked style="width:auto;height:auto"> Activate the account now</label>` : ''}
      <div class="err" id="merr" role="alert" style="color:var(--bad);min-height:18px"></div>`,
    onConfirm: (m) => {
      const note = m.querySelector('#an').value.trim(), err = m.querySelector('#merr'), ok = m.querySelector('[data-ok]'); err.textContent = '';
      if (need && !note) { err.textContent = 'A note is required for this action.'; return false; }
      ok.disabled = true; ok.textContent = 'Saving…';
      api(`/api/trainers/${encodeURIComponent(t.user_id)}/action`, { method: 'POST', body: JSON.stringify({ action, note: note || null, activate: action === 'approve' ? m.querySelector('#ac').checked : false }) })
        .then(() => { document.getElementById('modal-root').innerHTML = ''; toast(`${c.btn}: done`); done(); })
        .catch((e) => { err.textContent = e.message; ok.disabled = false; ok.textContent = c.btn; });
      return false;
    } });
}
