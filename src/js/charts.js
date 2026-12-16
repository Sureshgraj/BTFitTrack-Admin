// Dependency-free SVG charts.
const W = 640, H = 240, M = { t: 10, r: 10, b: 28, l: 40 };
const nice = (max) => { const raw = (max || 1) / 4, p = 10 ** Math.floor(Math.log10(raw)); const st = [1, 2, 4, 5, 10].find(k => k * p >= raw) * p; return Math.max(4, st * 4); };   // at least 0..4 so counts never get fractional ticks

function axes(labels, max) {
  const top = nice(max), iw = W - M.l - M.r, ih = H - M.t - M.b;
  const y = (v) => M.t + ih - (v / top) * ih;
  let g = '<g class="grid">';
  for (let i = 0; i <= 4; i++) { const v = top / 4 * i; g += `<line x1="${M.l}" x2="${W - M.r}" y1="${y(v)}" y2="${y(v)}"/><text x="${M.l - 8}" y="${y(v) + 4}" text-anchor="end">${v >= 1000 ? (v / 1000) + 'k' : v}</text>`; }
  g += '</g>';
  const step = iw / labels.length;
  const x = (i) => M.l + step * i + step / 2;
  const every = Math.max(1, Math.ceil(labels.length / 8));   // thin the labels so a long series stays readable (tooltips still show every point)
  g += labels.map((l, i) => (i % every === 0 ? `<text x="${x(i)}" y="${H - 8}" text-anchor="middle">${l}</text>` : '')).join('');
  return { g, x, y, step, ih };
}
export function lineChart(labels, series) {
  const a = axes(labels, Math.max(...series.flatMap(s => s.data)));
  const body = series.map(s => {
    const pts = s.data.map((v, i) => [a.x(i), a.y(v)]);
    const d = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join('');
    const area = s.area ? `<path d="${d}L${pts.at(-1)[0]} ${H - M.b}L${pts[0][0]} ${H - M.b}Z" fill="${s.color}" opacity=".12"/>` : '';
    return `${area}<path d="${d}" fill="none" stroke="${s.color}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>` +
      pts.map((p, i) => `<circle cx="${p[0]}" cy="${p[1]}" r="3.5" fill="${s.color}"><title>${s.name} · ${labels[i]}: ${s.data[i]}</title></circle>`).join('');
  }).join('');
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img">${a.g}${body}</svg>`;
}
export function barChart(labels, series) {
  const a = axes(labels, Math.max(...series.flatMap(s => s.data)));
  const bw = Math.min(26, a.step / (series.length + 1));
  const body = series.map((s, si) => s.data.map((v, i) => {
    const x = a.x(i) - (series.length * bw) / 2 + si * bw;
    return `<rect x="${x}" y="${a.y(v)}" width="${bw - 3}" height="${H - M.b - a.y(v)}" rx="4" fill="${s.color}"><title>${s.name} · ${labels[i]}: ${v}</title></rect>`;
  }).join('')).join('');
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img">${a.g}${body}</svg>`;
}
export function donut(items) {
  const total = items.reduce((s, i) => s + i.value, 0), r = 15.9; let off = 25;
  const segs = items.map(i => { const p = i.value / total * 100; const s = `<circle cx="21" cy="21" r="${r}" fill="none" stroke="${i.color}" stroke-width="5" stroke-dasharray="${p} ${100 - p}" stroke-dashoffset="${off}"><title>${i.label}: ${i.value}</title></circle>`; off -= p; return s; }).join('');
  return `<svg viewBox="0 0 42 42" style="width:150px;flex:none" role="img">${segs}<text x="21" y="22.5" text-anchor="middle" style="font-size:7px;font-weight:600;fill:var(--text)">${total}</text></svg>`;
}
export const legend = (items) => `<div class="legend">${items.map(i => `<span><i style="background:${i.color}"></i>${i.label || i.name}</span>`).join('')}</div>`;
