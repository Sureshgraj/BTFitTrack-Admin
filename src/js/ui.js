// Shared UI helpers: DOM, icons, formatting, toasts, modals.
export const $ = (s, el = document) => el.querySelector(s);
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
const P = {
  dash:'<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>',
  trainer:'<path d="M6.5 6.5v11M17.5 6.5v11M3.5 9v6M20.5 9v6M6.5 12h11"/>',
  users:'<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.8c2 .6 3.2 2.3 3.5 5.2"/>',
  chat:'<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.4-4.6A8 8 0 1 1 21 12z"/>',
  flag:'<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
  chart:'<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  gear:'<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  search:'<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
  menu:'<path d="M4 6h16M4 12h16M4 18h16"/>',
  out:'<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
  moon:'<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
  bell:'<path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0"/>',
  check:'<path d="M20 6L9 17l-5-5"/>', x:'<path d="M18 6L6 18M6 6l12 12"/>',
  plus:'<path d="M12 5v14M5 12h14"/>', eye:'<path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/>',
  dl:'<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>',
  ban:'<circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/>',
  trash:'<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/>',
  pulse:'<path d="M3 12h4l3-8 4 16 3-8h4"/>',
};
export const icon = (n) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${P[n] || ''}</svg>`;
export const fmt = (n) => Number(n).toLocaleString('en-IN');
export const inr = (n) => '₹' + fmt(n);
const COLORS = ['#ff5722', '#2563eb', '#16a34a', '#d97706', '#7c3aed', '#0891b2', '#db2777'];
export const initials = (n) => n.split(' ').map(w => w[0]).slice(0, 2).join('').toUpperCase();
export const avatar = (name) => `<span class="avatar" style="background:${COLORS[[...name].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length]}">${esc(initials(name))}</span>`;
export const person = (name, sub) => `<div class="person">${avatar(name)}<div><b>${esc(name)}</b><small>${esc(sub)}</small></div></div>`;
export const ago = (d) => { const m = Math.max(1, Math.round((Date.now() - new Date(d)) / 6e4)); return m < 60 ? m + 'm ago' : m < 1440 ? Math.round(m / 60) + 'h ago' : Math.round(m / 1440) + 'd ago'; };
export const badge = (text, kind = '') => `<span class="badge ${kind}">${esc(text)}</span>`;
export function toast(msg) {
  const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg;
  $('#toasts').append(t); setTimeout(() => t.remove(), 3200);
}
export function modal({ title, body, confirm = 'Confirm', danger = false, onConfirm, cancel = 'Cancel' }) {
  const root = $('#modal-root');
  root.innerHTML = `<div class="modal-bg"><div class="modal" role="dialog" aria-modal="true"><h2>${esc(title)}</h2>${body}
    <div class="foot">${cancel ? `<button class="btn" data-x>${cancel}</button>` : ''}<button class="btn ${danger ? 'danger' : 'primary'}" data-ok>${confirm}</button></div></div></div>`;
  const close = () => (root.innerHTML = '');
  root.querySelector('.modal-bg').onclick = (e) => { if (e.target.classList.contains('modal-bg')) close(); };
  root.querySelector('[data-x]')?.addEventListener('click', close);
  root.querySelector('[data-ok]').onclick = () => { if (onConfirm?.(root.querySelector('.modal')) !== false) close(); };
}
export const confirmBox = (title, text, onConfirm, danger = true) => modal({ title, body: `<p class="muted">${esc(text)}</p>`, confirm: 'Confirm', danger, onConfirm });
export function paginate(rows, page, size = 8) {
  const pages = Math.max(1, Math.ceil(rows.length / size)); page = Math.min(page, pages);
  return { slice: rows.slice((page - 1) * size, page * size), page, pages, total: rows.length, size };
}
export const pagerHtml = (p) => `<div class="pager"><span>${p.total ? `Showing ${(p.page - 1) * p.size + 1}–${Math.min(p.page * p.size, p.total)} of ${p.total}` : 'No results'}</span>
  <span style="display:flex;gap:6px"><button class="btn sm" data-pg="${p.page - 1}" ${p.page <= 1 ? 'disabled' : ''}>Prev</button><button class="btn sm" data-pg="${p.page + 1}" ${p.page >= p.pages ? 'disabled' : ''}>Next</button></span></div>`;
export function toCsv(rows, filename) {
  const keys = Object.keys(rows[0] || {});
  const csv = [keys.join(','), ...rows.map(r => keys.map(k => `"${String(r[k]).replace(/"/g, '""')}"`).join(','))].join('\n');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = filename; a.click();
}
