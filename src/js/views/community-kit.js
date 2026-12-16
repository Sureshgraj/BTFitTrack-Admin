// Shared pieces of the Community module: sub-navigation, labels, a generic filterable list page, history timeline.
import { icon, esc, badge, ago } from '../ui.js';
import { api } from '../api.js';
import { query } from '../router.js';
import { empty, failed } from './states.js';
import { dt } from './audit.js';

export const who = (name, email) => name || email || 'Unnamed member';
export const dday = (d) => d ? new Date(d).toLocaleDateString(undefined, { dateStyle: 'medium' }) : '—';
export const snip = (s, n = 140) => { s = String(s ?? ''); return s.length > n ? s.slice(0, n) + '…' : s; };
export const POST_KIND = { published: 'good', flagged: 'warn', removed: 'bad' };
export const MEMBER_KIND = { active: 'good', suspended: 'warn', blocked: 'bad' };
export const REPORT_KIND = { pending: 'warn', reviewing: 'info', resolved: 'good', dismissed: '' };
export const TYPE_LABEL = { post: 'Post', comment: 'Comment', user: 'User' };
export const DECISION = { review: 'Marked as reviewing', dismiss: 'Dismissed', remove_content: 'Content removed', warn_user: 'User warned', suspend_user: 'User suspended', block_user: 'User blocked' };
export const HIST_LABEL = { post_removed: 'Post removed', post_restored: 'Post restored', comment_removed: 'Comment removed', comment_restored: 'Comment restored', user_warned: 'Warning issued', user_suspended: 'Member suspended', user_blocked: 'Member blocked', user_reactivated: 'Member reactivated',
  report_reviewing: 'Report under review', report_dismissed: 'Report dismissed', report_resolved: 'Report actioned', group_created: 'Group created', group_edited: 'Group edited', group_deleted: 'Group deleted', member_added: 'Added to group', member_removed: 'Removed from group' };
export const histKind = (a) => /removed$|blocked|deleted/.test(a) && !/^member_/.test(a) ? 'bad' : /suspended|warned/.test(a) ? 'warn' : /restored|reactivated|created|added/.test(a) ? 'good' : 'info';
export const SUB = [['', 'Overview'], ['posts', 'Posts'], ['members', 'Members'], ['reports', 'Reports'], ['groups', 'Groups'], ['history', 'Moderation history']];
export const subnav = (area) => `<nav class="tabs subnav" aria-label="Community sections">${SUB.map(([k, l]) => `<a href="#community${k ? '/' + k : ''}"><button class="${(area || '') === k ? 'on' : ''}" tabindex="-1" ${(area || '') === k ? 'aria-current="page"' : ''}>${l}</button></a>`).join('')}</nav>`;
export const head = (area, title, sub, actions = '') => `${subnav(area)}<div class="page-head"><div><h1>${title}</h1><p>${sub}</p></div>${actions ? `<div class="actions">${actions}</div>` : ''}</div>`;
export const back = (area, label) => `<a href="#community/${area}" class="muted">← ${label}</a>`;
export const loadingCard = () => '<div class="empty muted" aria-busy="true">Loading…</div>';
export const setupHint = (e) => `<div class="card">${failed(e.status === 501 ? 'setup' : 'error')}<p class="muted" style="text-align:center;padding:0 16px 16px">${esc(e.message || '')}</p></div>`;

// Moderation history rows -> timeline (used on posts, members, reports)
export function timeline(h) {
  if (h?.rows == null) return failed(h?.error);
  if (!h.rows.length) return empty('No moderation actions yet', 'Actions taken on this item will be recorded here with the admin and time.');
  return `<ol class="timeline">${h.rows.map(x => `<li><div>${badge(HIST_LABEL[x.action] || x.action, histKind(x.action))}</div><small class="muted">${esc(x.admin_email || 'Unknown admin')} · ${dt(x.created_at)}</small>${x.note ? `<p style="margin:4px 0 0">${esc(x.note)}</p>` : ''}</li>`).join('')}</ol>`;
}

// Generic list page: tabs with counts, search, optional select, paging. o.table(d) returns the table html.
export async function listPage(el, o) {
  const tk = o.tabKey || 'status', q0 = query(), tabs = o.tabs, base = location.hash.split('?')[0] || `#community/${o.area}`;
  const st = { tab: tabs.some(t => t[0] === q0.get(tk)) ? q0.get(tk) : 'all', sel: q0.get(o.select?.key || '_') || '', q: q0.get('q') || '', page: Math.max(1, +q0.get('page') || 1) };
  el.innerHTML = head(o.headArea ?? o.area, o.title, o.sub, o.actions) + `<div class="card"><div class="toolbar"><div class="tabs" id="tabs"></div>
    ${o.search ? `<label class="search">${icon('search')}<input id="cq" value="${esc(st.q)}" placeholder="${esc(o.search)}" aria-label="${esc(o.search)}" maxlength="50"></label>` : ''}
    ${o.select ? `<select class="inp" id="cs" aria-label="${esc(o.select.label)}">${(o.select.options || []).map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join('')}</select>` : ''}</div><div id="cb"></div></div>`;
  const sel = el.querySelector('#cs');
  if (sel) { const fill = (opts) => { sel.innerHTML = opts.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join(''); sel.value = st.sel; }; fill(o.select.options || []); o.select.load?.().then(fill).catch(() => {}); }
  const qs = () => new URLSearchParams({ [tk]: st.tab === 'all' ? '' : st.tab, ...(o.select ? { [o.select.key]: st.sel } : {}), q: st.q, page: st.page });
  let seq = 0;
  async function load() {
    const my = ++seq, box = el.querySelector('#cb'); if (!box) return;
    history.replaceState(null, '', `${base}?${new URLSearchParams([...qs()].filter(([, v]) => v && !(v === '1')))}`.replace(/\?$/, ''));
    box.innerHTML = loadingCard();
    let d; try { d = await api(`/api/community/${o.area}?${qs()}`); } catch (e) { if (my === seq) box.innerHTML = failed('error'); return; }
    if (my !== seq || !el.isConnected) return;
    el.querySelector('#tabs').innerHTML = tabs.map(([k, l]) => `<button data-t="${k}" class="${st.tab === k ? 'on' : ''}">${l}${d.counts?.[k] != null ? ` (${d.counts[k]})` : ''}</button>`).join('');
    if (d.rows == null) { box.innerHTML = failed(d.error === 'missing' ? 'setup' : d.error); return; }
    if (!d.rows.length) { const f = st.q || st.sel || st.tab !== 'all'; box.innerHTML = empty(f ? o.noMatch || 'Nothing matches these filters' : o.none[0], f ? 'Try clearing the search or filters.' : o.none[1]); return; }
    const pages = Math.max(1, Math.ceil(d.total / d.size));
    box.innerHTML = `<div class="table-wrap">${o.table(d)}</div><div class="pager"><span>Showing ${(d.page - 1) * d.size + 1}–${(d.page - 1) * d.size + d.rows.length} of ${d.total}</span><span style="display:flex;gap:6px"><button class="btn sm" data-pg="${d.page - 1}" ${d.page <= 1 ? 'disabled' : ''}>Prev</button><button class="btn sm" data-pg="${d.page + 1}" ${d.page >= pages ? 'disabled' : ''}>Next</button></span></div>`;
  }
  el.onclick = (e) => { const t = e.target.closest('[data-t]'), p = e.target.closest('[data-pg]'); if (t) { st.tab = t.dataset.t; st.page = 1; load(); } else if (p && !p.disabled) { st.page = +p.dataset.pg; load(); } };
  if (sel) sel.onchange = () => { st.sel = sel.value; st.page = 1; load(); };
  let timer; el.querySelector('#cq')?.addEventListener('input', (e) => { clearTimeout(timer); timer = setTimeout(() => { st.q = e.target.value.trim(); st.page = 1; load(); }, 300); });
  load();
}
// Images load through the admin server; show a neutral placeholder if one cannot be loaded.
export function guardImages(el) { el.querySelectorAll('img[data-img]').forEach(i => i.addEventListener('error', () => { i.replaceWith(Object.assign(document.createElement('div'), { className: 'thumb-missing muted', textContent: 'Image unavailable' })); }, { once: true })); }
