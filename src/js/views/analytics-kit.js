// Shared pieces of Analytics and Reports: date-range controls, chart helpers, KPI cards, horizontal bars.
import { icon, esc, fmt } from '../ui.js';
import { query } from '../router.js';
import { failed } from './states.js';
import { lineChart, barChart, legend } from '../charts.js';

export const TABS = [['', 'Overview'], ['trainers', 'Trainers'], ['clients', 'Clients'], ['community', 'Community'], ['reports', 'Reports']];
export const PAL = ['#ff5722', '#2563eb', '#16a34a', '#d97706', '#7c3aed', '#0891b2'];
export const BUCKETS = [['day', 'Daily', 29], ['week', 'Weekly', 83], ['month', 'Monthly', 364]];
export const PERIODS = [['daily', 'Daily', 'day'], ['weekly', 'Weekly', 'week'], ['monthly', 'Monthly', 'month']];
const ymd = (d) => d.toISOString().slice(0, 10);
export const today = () => ymd(new Date());
export const addDays = (s, n) => ymd(new Date(Date.parse(s + 'T00:00:00Z') + n * 864e5));
export const tabs = (area) => `<nav class="tabs subnav" aria-label="Analytics sections">${TABS.map(([k, l]) => `<a href="#analytics${k ? '/' + k : ''}"><button class="${(area || '') === k ? 'on' : ''}" tabindex="-1" ${(area || '') === k ? 'aria-current="page"' : ''}>${l}</button></a>`).join('')}</nav>`;
export const head = (area, title, sub, actions = '') => `${tabs(area)}<div class="page-head"><div><h1>${title}</h1><p>${sub}</p></div>${actions ? `<div class="actions">${actions}</div>` : ''}</div>`;
export const needSql = (e) => `<div class="card">${failed(e?.status === 501 ? 'analytics' : 'error')}<p class="muted" style="text-align:center;padding:0 16px 16px">${esc(e?.status === 501 ? '' : e?.message || '')}</p></div>`;
export const val = (x) => (x == null ? '—' : fmt(x));

// Date range state kept in the URL (?bucket=week&from=2026-09-01&to=2026-11-30)
export function rangeState(allowed = BUCKETS.map(b => b[0])) {
  const q = query(), b = BUCKETS.find(x => x[0] === q.get('bucket') && allowed.includes(x[0])) || BUCKETS.find(x => allowed.includes(x[0]));
  const ok = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '') && !isNaN(Date.parse(s));
  const to = ok(q.get('to')) ? q.get('to') : today(), from = ok(q.get('from')) ? q.get('from') : addDays(to, -b[2]);
  return { bucket: b[0], from: from > to ? addDays(to, -b[2]) : from, to };
}
export const keepRange = (st, extra = {}) => history.replaceState(null, '', location.hash.split('?')[0] + '?' + new URLSearchParams({ ...extra, bucket: st.bucket, from: st.from, to: st.to }));
export function rangeBar(st, { buckets = BUCKETS, labelFor = (b) => b[1], id = 'rg' } = {}) {
  return `<div class="range" id="${id}"><div class="tabs">${buckets.map(b => `<button data-b="${b[0]}" class="${st.bucket === b[0] ? 'on' : ''}">${labelFor(b)}</button>`).join('')}</div>
    <label class="dt"><span>From</span><input type="date" id="rf" value="${esc(st.from)}" max="${esc(st.to)}"></label><label class="dt"><span>To</span><input type="date" id="rt" value="${esc(st.to)}" max="${today()}"></label>
    <button class="btn sm" id="rapply">Apply</button><span class="muted rnote" id="rnote"></span></div>`;
}
// Wires the bar; onChange(st) is called with the new state. Resets the dates to a sensible window when the period type changes.
export function wireRange(el, st, onChange, buckets = BUCKETS) {
  const bar = el.querySelector('#rg'), note = bar.querySelector('#rnote');
  bar.onclick = (e) => { const b = e.target.closest('[data-b]'); if (!b || b.dataset.b === st.bucket) return; st.bucket = b.dataset.b; st.to = today(); st.from = addDays(st.to, -buckets.find(x => x[0] === st.bucket)[2]);
    bar.querySelector('#rf').value = st.from; bar.querySelector('#rt').value = st.to; bar.querySelectorAll('[data-b]').forEach(x => x.classList.toggle('on', x.dataset.b === st.bucket)); onChange(st); };
  bar.querySelector('#rapply').onclick = () => { const f = bar.querySelector('#rf').value, t = bar.querySelector('#rt').value;
    if (!f || !t) { note.textContent = 'Choose both dates.'; return; } if (f > t) { note.textContent = 'The start date must be on or before the end date.'; return; } note.textContent = ''; st.from = f; st.to = t; onChange(st); };
}
export const lbl = (b, bucket) => { const d = new Date(b + 'T00:00:00Z'); return bucket === 'month' ? d.toLocaleDateString(undefined, { timeZone: 'UTC', month: 'short', year: '2-digit' }) : d.toLocaleDateString(undefined, { timeZone: 'UTC', month: 'short', day: 'numeric' }); };
export const sumOf = (rows, k) => rows.reduce((a, r) => a + (r[k] || 0), 0);

export function chartCard(title, sub, rows, bucket, defs, kind = 'line') {
  if (rows == null) return `<section class="card"><div class="card-head"><h2>${title}</h2></div>${failed('error')}</section>`;
  const labels = rows.map(r => lbl(r.bucket, bucket)), series = defs.map((d, i) => ({ name: d[1], data: rows.map(r => r[d[0]] || 0), color: d[2] || PAL[i % PAL.length], area: kind === 'line' && defs.length === 1 }));
  const total = defs.reduce((a, d) => a + sumOf(rows, d[0]), 0);
  return `<section class="card chart-card"><div class="card-head"><div><h2>${title}</h2>${sub ? `<small class="muted">${sub}</small>` : ''}</div></div>
    ${rows.length ? (kind === 'bar' ? barChart(labels, series) : lineChart(labels, series)) : ''}${legend(series.map(s => ({ name: `${s.name} (${fmt(sumOf(rows, defs[series.indexOf(s)][0]))})`, color: s.color })))}
    ${total === 0 ? '<p class="muted chart-note">No activity in this period.</p>' : ''}</section>`;
}
export const kpi = (label, ic, value, href, note = '') => { const t = `<div class="top"><span>${label}</span><span class="ic">${icon(ic)}</span></div><b>${val(value)}</b>${note ? `<span class="kpi-note">${esc(note)}</span>` : ''}`; return href ? `<a class="card kpi kpi-link" href="#${href}">${t}</a>` : `<div class="card kpi">${t}</div>`; };
export function hbars(items, { unit = '' } = {}) {
  const max = Math.max(1, ...items.map(i => i.value));
  return `<div class="hbars">${items.map((i, k) => `<div class="hb">${i.href ? `<a href="#${i.href}" class="hl">${esc(i.label)}</a>` : `<span class="hl">${esc(i.label)}</span>`}<div class="hbt"><i style="width:${(i.value / max) * 100}%;background:${i.color || PAL[k % PAL.length]}"></i></div><b>${fmt(i.value)}${unit}</b></div>`).join('')}</div>`;
}
export function stacked(items) {
  const total = items.reduce((a, i) => a + i.value, 0);
  return `<div class="stack" role="img" aria-label="${esc(items.map(i => `${i.label}: ${i.value}`).join(', '))}">${total ? items.filter(i => i.value).map(i => `<i style="flex:${i.value};background:${i.color}" title="${esc(i.label)}: ${i.value}"></i>`).join('') : '<i style="flex:1;background:var(--line)"></i>'}</div>${legend(items.map(i => ({ name: `${i.label} (${fmt(i.value)})`, color: i.color })))}`;
}
