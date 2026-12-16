import { person, badge, ago, esc } from '../ui.js';
import { api } from '../api.js';
import { empty, failed } from './states.js';
const sk = { verified: 'good', published: 'good', resolved: 'good', pending: 'warn', reviewing: 'info', rejected: 'bad', suspended: 'bad', flagged: 'bad', removed: 'bad', dismissed: '' };
const nm = (p) => p?.full_name || p?.email || 'Unnamed user';
const st = (r) => badge(r.status || '—', sk[r.status] || '');
const when = (r) => `<span class="muted" title="${esc(r.created_at)}">${ago(r.created_at)}</span>`;
export const lists = {
  community: { title: 'Community', sub: 'Posts from the community feed.', filters: ['published', 'flagged', 'removed'], noun: 'posts',
    cols: [['Author', r => person(nm(r.profiles), r.profiles?.email || '')], ['Post', r => `<span style="display:block;max-width:420px;white-space:normal">${esc((r.content || '').slice(0, 160))}</span>`], ['Status', st], ['Posted', when]] },
  reports: { title: 'Reports', sub: 'Reports raised by the community.', filters: ['pending', 'reviewing', 'resolved', 'dismissed'], noun: 'reports',
    cols: [['Type', r => esc(r.target_type || '—')], ['Reason', r => `<span style="display:block;max-width:420px;white-space:normal">${esc(r.reason || '—')}</span>`], ['Status', st], ['Reported', when]] },
  notifications: { title: 'Notifications', sub: 'Alerts for admins.', noun: 'notifications',
    cols: [['', r => r.read ? '' : badge('New', 'info')], ['Notification', r => `<b style="font-weight:500">${esc(r.title)}</b><br><small class="muted">${esc(r.body || '')}</small>`], ['Received', when]] },
  render(key) {
    const c = lists[key];
    return async function page(el) {
      const q = new URLSearchParams((location.hash.split('?')[1] || '')); const status = q.get('status') || '', pg = Math.max(1, +q.get('page') || 1);
      const href = (s, p = 1) => `#${key}${s || p > 1 ? '?' : ''}${[s && 'status=' + s, p > 1 && 'page=' + p].filter(Boolean).join('&')}`;
      const head = `<div class="page-head"><div><h1>${c.title}</h1><p>${c.sub} <span class="muted">Read-only in this phase.</span></p></div></div>
        ${c.filters ? `<div class="toolbar"><div class="tabs"><a href="${href('')}"><button class="${!status ? 'on' : ''}" tabindex="-1">All</button></a>${c.filters.map(f => `<a href="${href(f)}"><button class="${status === f ? 'on' : ''}" tabindex="-1">${f[0].toUpperCase() + f.slice(1)}</button></a>`).join('')}</div></div>` : ''}`;
      el.innerHTML = head + `<div class="card"><div class="empty muted" aria-busy="true">Loading…</div></div>`;
      let d; try { d = await api(`/api/list/${key}?page=${pg}${status ? '&status=' + status : ''}`); } catch { el.querySelector('.card').innerHTML = failed('error'); return; }
      const card = el.querySelector('.card');
      if (d.rows == null) { card.innerHTML = failed(d.error); return; }
      if (!d.rows.length) { card.innerHTML = empty(status ? `No ${status} ${c.noun}` : `No ${c.noun} yet`, status ? 'Try another filter.' : 'They will show up here once they exist in Supabase.'); return; }
      const pages = Math.max(1, Math.ceil(d.total / d.size));
      card.innerHTML = `<div class="table-wrap"><table><thead><tr>${c.cols.map(x => `<th>${x[0]}</th>`).join('')}</tr></thead><tbody>${d.rows.map(r => `<tr>${c.cols.map(x => `<td>${x[1](r)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
        <div class="pager"><span>Showing ${(pg - 1) * d.size + 1}–${(pg - 1) * d.size + d.rows.length} of ${d.total}</span><span style="display:flex;gap:6px"><a class="btn sm" href="${href(status, pg - 1)}" ${pg <= 1 ? 'hidden' : ''}>Prev</a><a class="btn sm" href="${href(status, pg + 1)}" ${pg >= pages ? 'hidden' : ''}>Next</a></span></div>`;
    };
  },
};
