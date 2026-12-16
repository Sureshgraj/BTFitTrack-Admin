// Client management: list (search, filters), profile, account actions, trainer assignment + history.
import { person, badge, ago, esc, modal, toast, icon, avatar } from '../ui.js';
import { api, getMe } from '../api.js';
import { param, query } from '../router.js';
import { empty, failed } from './states.js';
import { AUDIT_LABEL, auditKind, dt } from './audit.js';

const KIND = { active: 'good', suspended: 'warn', deactivated: 'bad' };
const TABS = [['all', 'All'], ['active', 'Active'], ['suspended', 'Suspended'], ['deactivated', 'Deactivated']];
const nm = (p) => p?.full_name || p?.email || 'Unnamed';
const dday = (d) => d ? new Date(d).toLocaleDateString(undefined, { dateStyle: 'medium' }) : '—';
const END = { reassigned: 'Reassigned', unlinked: 'Unlinked', client_deactivated: 'Account deactivated' };
const T_LABEL = { verified: 'Verified', pending: 'Pending', rejected: 'Rejected', suspended: 'Suspended', resubmission_requested: 'Resubmission requested' };

export default function (el) { return param() ? detail(el, param()) : list(el); }

async function list(el) {
  const q0 = query(); let st = { status: TABS.some(t => t[0] === q0.get('status')) ? q0.get('status') : 'all', trainer: q0.get('trainer') || '', q: q0.get('q') || '', page: Math.max(1, +q0.get('page') || 1) };
  el.innerHTML = `<div class="page-head"><div><h1>Clients</h1><p>Registered clients, their accounts and assigned trainers.</p></div></div>
    <div class="card"><div class="toolbar"><div class="tabs" id="tabs"></div>
      <label class="search">${icon('search')}<input id="cq" value="${esc(st.q)}" placeholder="Search name or email" aria-label="Search clients" maxlength="50"></label>
      <select class="inp" id="ct" aria-label="Assigned trainer"><option value="">All trainers</option><option value="unassigned">Unassigned</option></select></div><div id="cb"></div></div>`;
  const sel = el.querySelector('#ct');
  api('/api/trainer-options').then(o => { (o.rows || []).forEach(t => sel.insertAdjacentHTML('beforeend', `<option value="${esc(t.user_id)}">${esc(nm(t))}</option>`)); sel.value = st.trainer; }).catch(() => {});
  const hash = () => `#clients?${new URLSearchParams(Object.entries({ status: st.status === 'all' ? '' : st.status, trainer: st.trainer, q: st.q, page: st.page > 1 ? st.page : '' }).filter(([, v]) => v)).toString()}`;
  let seq = 0;
  async function load() {
    const my = ++seq, box = el.querySelector('#cb'); history.replaceState(null, '', hash()); box.innerHTML = '<div class="empty muted" aria-busy="true">Loading…</div>';
    let d; try { d = await api(`/api/clients?${new URLSearchParams({ status: st.status === 'all' ? '' : st.status, trainer: st.trainer, q: st.q, page: st.page })}`); } catch { if (my === seq) box.innerHTML = failed('error'); return; }
    if (my !== seq || !el.isConnected) return;
    el.querySelector('#tabs').innerHTML = TABS.map(([k, l]) => `<button data-t="${k}" class="${st.status === k ? 'on' : ''}">${l}${d.counts?.[k] != null ? ` (${d.counts[k]})` : ''}</button>`).join('');
    if (d.rows == null) { box.innerHTML = failed(d.error); return; }
    if (!d.rows.length) { const f = st.q || st.trainer || st.status !== 'all'; box.innerHTML = empty(f ? 'No clients match these filters' : 'No clients yet', f ? 'Try clearing the search or filters.' : 'Clients appear here once they register.'); return; }
    const pages = Math.max(1, Math.ceil(d.total / d.size));
    box.innerHTML = `<div class="table-wrap"><table><thead><tr><th>Client</th><th>Registered</th><th>Status</th><th>Assigned trainer</th><th></th></tr></thead><tbody>${d.rows.map(c => `<tr>
      <td><a href="#clients/${esc(c.id)}">${person(nm(c), c.email || '')}</a></td><td><span title="${esc(dt(c.created_at))}">${dday(c.created_at)}</span><br><small class="muted">${ago(c.created_at)}</small></td>
      <td>${badge(c.account_status, KIND[c.account_status])}</td><td>${c.trainer_id ? `<a href="#trainers/${esc(c.trainer_id)}">${esc(c.trainer_name || c.trainer_email || 'Trainer')}</a>` : '<span class="muted">Unassigned</span>'}</td>
      <td class="act"><a class="btn sm" href="#clients/${esc(c.id)}">View</a></td></tr>`).join('')}</tbody></table></div>
      <div class="pager"><span>Showing ${(d.page - 1) * d.size + 1}–${(d.page - 1) * d.size + d.rows.length} of ${d.total}</span><span style="display:flex;gap:6px"><button class="btn sm" data-pg="${d.page - 1}" ${d.page <= 1 ? 'disabled' : ''}>Prev</button><button class="btn sm" data-pg="${d.page + 1}" ${d.page >= pages ? 'disabled' : ''}>Next</button></span></div>`;
  }
  el.onclick = (e) => { const t = e.target.closest('[data-t]'), p = e.target.closest('[data-pg]'); if (t) { st.status = t.dataset.t; st.page = 1; load(); } else if (p && !p.disabled) { st.page = +p.dataset.pg; load(); } };
  sel.onchange = () => { st.trainer = sel.value; st.page = 1; load(); };
  let timer; el.querySelector('#cq').addEventListener('input', (e) => { clearTimeout(timer); timer = setTimeout(() => { st.q = e.target.value.trim(); st.page = 1; load(); }, 300); });
  load();
}

async function detail(el, id) {
  el.innerHTML = `<div class="page-head"><div><a href="#clients" class="muted">← All clients</a><h1 style="margin-top:6px">Client profile</h1></div></div><div class="empty muted" aria-busy="true">Loading…</div>`;
  let d, me; try { [d, me] = await Promise.all([api(`/api/clients/${encodeURIComponent(id)}`), getMe()]); } catch (e) { el.querySelector('.empty').outerHTML = `<div class="card">${failed('error')}<p class="muted" style="text-align:center">${esc(e.message)}</p></div>`; return; }
  const c = d.client, own = me.id === c.id, cur = d.current, tp = cur?.trainer_profile, trainerOk = tp && tp.status === 'verified' && tp.is_active;
  const acts = own ? [] : { active: ['suspend', 'deactivate'], suspended: ['activate', 'deactivate'], deactivated: ['activate'] }[c.account_status] || [];
  const row = (k, v) => `<dt>${k}</dt><dd>${v == null || v === '' ? '<span class="muted">Not provided</span>' : esc(v)}</dd>`;
  el.innerHTML = `<div class="page-head"><div><a href="#clients" class="muted">← All clients</a><div class="person" style="margin-top:10px;gap:14px">${avatar(nm(c))}<div><h1>${esc(nm(c))}</h1><p>${esc(c.email || '')}</p></div></div></div>
      <div class="actions" style="align-items:center">${badge(c.account_status, KIND[c.account_status])}</div></div>
    ${own ? `<div class="card" style="margin-bottom:16px"><b>This is your own account.</b> <span class="muted">Another admin must manage it.</span></div>` : ''}
    ${acts.length ? `<div class="card" style="margin-bottom:16px"><div class="card-head"><h2>Account</h2></div><div class="quick">${acts.map(a => `<button class="btn ${a === 'activate' ? 'primary' : 'danger'}" data-a="${a}">${{ activate: c.account_status === 'deactivated' ? 'Reactivate account' : 'Activate account', suspend: 'Suspend account', deactivate: 'Deactivate account' }[a]}</button>`).join('')}</div></div>` : ''}
    <div class="grid g2"><section class="card"><div class="card-head"><h2>Profile</h2></div><dl class="dl">${row('Name', c.full_name)}${row('Email', c.email)}${row('Registered', dt(c.created_at))}${row('Account status', c.account_status)}</dl>
        <p class="muted" style="font-size:12px;margin:8px 0 0">Workout, measurement and progress data is private to the client and their assigned trainer. It is not shown to admins.</p></section>
      <section class="card"><div class="card-head"><h2>Assigned trainer</h2></div>
        ${cur ? `<div class="person" style="gap:12px">${avatar(nm(cur.trainer))}<div><a href="#trainers/${esc(cur.trainer_id)}" style="display:inline"><b>${esc(nm(cur.trainer))}</b></a><br><small class="muted">${esc(tp?.speciality || cur.trainer?.email || '')} · since ${dday(cur.started_at)}</small></div></div>
          ${!trainerOk ? `<p style="color:var(--warn);margin:10px 0 0">This trainer is ${esc((T_LABEL[tp?.status] || 'unavailable').toLowerCase())}${tp?.status === 'verified' ? ' and not activated' : ''}. They cannot work with clients; consider reassigning.</p>` : ''}`
          : `<p class="muted">No trainer assigned.</p>`}
        ${c.account_status === 'active' && !own ? `<div class="quick" style="margin-top:14px"><button class="btn primary" data-assign="1">${cur ? 'Reassign trainer' : 'Assign trainer'}</button>${cur ? '<button class="btn danger" data-unlink="1">Unlink</button>' : ''}</div>`
          : `<p class="muted" style="margin-top:12px;font-size:13px">Only active clients can be assigned to a trainer.</p>`}</section></div>
    <section class="card" style="margin-top:16px"><div class="card-head"><h2>Relationship history</h2><span class="muted r">${d.links.rows?.length || 0} records</span></div>${historyTable(d.links)}</section>
    <section class="card" style="margin-top:16px"><div class="card-head"><h2>Admin activity</h2></div>${activity(d.audit)}</section>`;
  el.onclick = (e) => {
    const a = e.target.closest('[data-a]'); if (a) return account(a.dataset.a, c, () => detail(el, id));
    if (e.target.closest('[data-assign]')) return assign(c, cur, () => detail(el, id));
    if (e.target.closest('[data-unlink]')) return unlink(c, cur, () => detail(el, id));
  };
}
function historyTable(l) {
  if (l.rows == null) return failed(l.error);
  if (!l.rows.length) return empty('No trainer history', 'Assignments will be recorded here.');
  return `<div class="table-wrap"><table><thead><tr><th>Trainer</th><th>From</th><th>To</th><th>Assigned by</th><th>Ended</th></tr></thead><tbody>${l.rows.map(x => `<tr>
    <td><a href="#trainers/${esc(x.trainer_id)}">${esc(nm(x.trainer))}</a>${x.note ? `<br><small class="muted">${esc(x.note)}</small>` : ''}</td><td>${dday(x.started_at)}</td><td>${x.ended_at ? dday(x.ended_at) : badge('Current', 'good')}</td>
    <td>${esc(x.assigned_by_email || '—')}</td><td>${x.ended_at ? `${esc(END[x.ended_reason] || x.ended_reason || '')}${x.ended_by_email ? `<br><small class="muted">by ${esc(x.ended_by_email)}</small>` : ''}` : '—'}</td></tr>`).join('')}</tbody></table></div>`;
}
function activity(a) {
  if (a.rows == null) return failed(a.error);
  if (!a.rows.length) return empty('No admin actions yet', 'Status changes and assignments for this client will be listed here.');
  return `<ol class="timeline">${a.rows.map(x => `<li><div>${badge(AUDIT_LABEL[x.action] || x.action, auditKind(x.action))}${x.details?.to_trainer_name ? ` <small class="muted">→ ${esc(x.details.to_trainer_name)}</small>` : ''}</div><small class="muted">${esc(x.admin_email || 'Unknown admin')} · ${dt(x.created_at)}</small>${x.note ? `<p class="tl-note">${esc(x.note)}</p>` : ''}</li>`).join('')}</ol>`;
}

// ---------- dialogs ----------
export function dialog({ title, help, noteLabel, needNote, confirm, danger, extra = '', noNote = false, path, build, done, ok }) {
  modal({ title, confirm, danger, body: `<p class="muted" style="margin-bottom:12px">${help}</p>${extra}${noNote ? '' : `<label class="field"><span>${noteLabel}</span><textarea id="an" maxlength="1000" placeholder="Write a note for the record"></textarea></label>`}<div class="err" id="merr" role="alert" style="color:var(--bad);min-height:18px"></div>`,
    onConfirm: (m) => {
      const note = (m.querySelector('#an')?.value || '').trim(), err = m.querySelector('#merr'), btn = m.querySelector('[data-ok]'); err.textContent = '';
      if (needNote && !note) { err.textContent = 'A note is required for this action.'; return false; }
      const extraBody = build?.(m, err); if (extraBody === false) return false;
      btn.disabled = true; btn.textContent = 'Saving…';
      api(path, { method: 'POST', body: JSON.stringify({ ...extraBody, note: note || null }) }).then(() => { document.getElementById('modal-root').innerHTML = ''; toast(ok); done(); })
        .catch((e) => { err.textContent = e.message; btn.disabled = false; btn.textContent = confirm; });
      return false;
    } });
}
const ACCT = { activate: ['Activate account', 'The client can use FitTrack again.', false, false, 'Account activated'], suspend: ['Suspend account', 'Temporarily blocks the client. Their trainer link stays in place.', true, true, 'Account suspended'], deactivate: ['Deactivate account', 'Closes the account and ends any trainer assignment (kept in history).', true, true, 'Account deactivated'] };
function account(action, c, done) {
  const [t, help, needNote, danger, ok] = ACCT[action];
  dialog({ title: `${t}: ${nm(c)}`, help, noteLabel: `Admin note ${needNote ? '(required)' : '(optional)'}`, needNote, confirm: t.split(' ')[0], danger, path: `/api/clients/${encodeURIComponent(c.id)}/action`, build: () => ({ action }), done, ok });
}
function unlink(c, cur, done) {
  dialog({ title: `Unlink ${nm(c)}`, help: `Removes ${esc(nm(cur.trainer))} as this client's trainer. The assignment stays in the history.`, noteLabel: 'Admin note (optional)', needNote: false, confirm: 'Unlink', danger: true, path: `/api/clients/${encodeURIComponent(c.id)}/unlink`, done, ok: 'Trainer unlinked' });
}
async function assign(c, cur, done) {
  let o; try { o = await api('/api/trainer-options'); } catch (e) { return toast(e.message); }
  const opts = (o.rows || []).filter(t => t.is_active && t.user_id !== cur?.trainer_id), blocked = (o.rows || []).length - opts.length;
  dialog({ title: `${cur ? 'Reassign' : 'Assign'} trainer: ${nm(c)}`, help: 'Only approved, activated trainers are listed. Unverified and suspended trainers cannot receive clients.', noteLabel: 'Admin note (optional)', needNote: false, confirm: cur ? 'Reassign' : 'Assign', path: `/api/clients/${encodeURIComponent(c.id)}/link`, done, ok: cur ? 'Trainer reassigned' : 'Trainer assigned',
    extra: opts.length ? `<label class="field"><span>Trainer</span><select id="tsel"><option value="">Choose a trainer…</option>${opts.map(t => `<option value="${esc(t.user_id)}">${esc(nm(t))}${t.speciality ? ' · ' + esc(t.speciality) : ''} (${t.client_count ?? 0} clients)</option>`).join('')}</select></label>` : `<p style="color:var(--warn)">No approved, activated trainers are available${blocked ? '' : ' yet'}.</p>`,
    build: (m, err) => { const v = m.querySelector('#tsel')?.value; if (!v) { err.textContent = 'Choose a trainer.'; return false; } return { trainer_id: v }; } });
}
