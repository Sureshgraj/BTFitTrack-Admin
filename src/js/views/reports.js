// Analytics > Reports: daily / weekly / monthly report for a chosen date range, with CSV export (every export is logged).
import { esc, fmt, icon } from '../ui.js';
import { api } from '../api.js';
import { empty } from './states.js';
import { head, PERIODS, today, addDays, needSql } from './analytics-kit.js';
import { query } from '../router.js';

const DEFAULT = { daily: 29, weekly: 83, monthly: 364 };
const SUB = 'Generate a report for any date range. Numbers are counted live from Supabase (UTC days). The first and last period are cut to the dates you choose.';
export default async function (el) {
  const q = query(), ok = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '') && !isNaN(Date.parse(s));
  const st = { period: PERIODS.some(p => p[0] === q.get('period')) ? q.get('period') : 'daily', from: '', to: ok(q.get('to')) ? q.get('to') : today() };
  st.from = ok(q.get('from')) ? q.get('from') : addDays(st.to, -DEFAULT[st.period]);
  el.innerHTML = head('reports', 'Reports', SUB) + `<div class="card"><div class="range" id="rg"><div class="tabs">${PERIODS.map(p => `<button data-p="${p[0]}" class="${st.period === p[0] ? 'on' : ''}">${p[1]} report</button>`).join('')}</div>
    <label class="dt"><span>From</span><input type="date" id="rf" value="${esc(st.from)}" max="${esc(st.to)}"></label><label class="dt"><span>To</span><input type="date" id="rt" value="${esc(st.to)}" max="${today()}"></label>
    <button class="btn sm" id="rapply">Generate</button><a class="btn primary sm" id="csv" href="#" download>${icon('dl')}Download CSV</a><span class="muted rnote" id="rnote"></span></div><div id="rb"><div class="empty muted" aria-busy="true">Loading…</div></div></div>`;
  const $ = (s) => el.querySelector(s); let seq = 0, rows = 0;
  const qs = () => `period=${st.period}&from=${st.from}&to=${st.to}`;
  async function load() {
    const my = ++seq, box = $('#rb'); if (!box) return; history.replaceState(null, '', '#analytics/reports?' + qs()); $('#csv').href = '/api/reports/generate?' + qs() + '&format=csv'; $('#csv').classList.add('disabled');
    box.innerHTML = '<div class="empty muted" aria-busy="true">Loading…</div>';
    let d; try { d = await api('/api/reports/generate?' + qs()); } catch (e) { if (my === seq) box.innerHTML = e.status === 501 ? needSql(e) : `<div class="notice bad" role="alert" style="margin:16px">${esc(e.message)}</div>`; return; }
    if (my !== seq || !el.isConnected) return;
    rows = d.rows.length; $('#csv').classList.remove('disabled');
    const nz = (v) => (v ? fmt(v) : '<span class="muted">0</span>'), per = (r) => (r.period_start === r.period_end ? r.period_start : `${r.period_start} to ${r.period_end}`);
    box.innerHTML = `<p class="muted" style="margin:0 16px 8px">${esc(PERIODS.find(p => p[0] === d.period)[1])} report, ${esc(d.from)} to ${esc(d.to)}: ${d.rows.length} ${d.period === 'daily' ? 'days' : d.period === 'weekly' ? 'weeks' : 'months'}.</p>
      <div class="table-wrap"><table class="report"><thead><tr><th>Period</th>${d.columns.map(c => `<th class="num">${esc(c.label)}</th>`).join('')}</tr></thead><tbody>${d.rows.map(r => `<tr><td class="nowrap">${esc(per(r))}</td>${d.columns.map(c => `<td class="num">${nz(r[c.key])}</td>`).join('')}</tr>`).join('')}</tbody>
      <tfoot><tr><th>Total</th>${d.columns.map(c => `<th class="num">${fmt(d.totals[c.key])}</th>`).join('')}</tr></tfoot></table></div>`;
  }
  el.onclick = (e) => { const b = e.target.closest('[data-p]'); if (b && b.dataset.p !== st.period) { st.period = b.dataset.p; st.to = today(); st.from = addDays(st.to, -DEFAULT[st.period]); $('#rf').value = st.from; $('#rt').value = st.to; el.querySelectorAll('[data-p]').forEach(x => x.classList.toggle('on', x.dataset.p === st.period)); load(); }
    const c = e.target.closest('#csv'); if (c) { if (c.classList.contains('disabled')) e.preventDefault(); } };
  $('#rapply').onclick = () => { const f = $('#rf').value, t = $('#rt').value, n = $('#rnote'); if (!f || !t) { n.textContent = 'Choose both dates.'; return; } if (f > t) { n.textContent = 'The start date must be on or before the end date.'; return; } n.textContent = ''; st.from = f; st.to = t; load(); };
  await load();
}
