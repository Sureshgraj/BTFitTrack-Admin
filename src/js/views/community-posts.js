// Community > Posts: list (search, filters), detail (images, caption, likes, comments, reports), remove / restore.
import { badge, ago, esc, person, toast, avatar } from '../ui.js';
import { api } from '../api.js';
import { empty, failed } from './states.js';
import { dt } from './audit.js';
import { dialog } from './clients.js';
import { listPage, head, back, who, snip, dday, POST_KIND, REPORT_KIND, TYPE_LABEL, timeline, loadingCard, setupHint, guardImages } from './community-kit.js';

const TABS = [['all', 'All'], ['published', 'Published'], ['flagged', 'Flagged'], ['reported', 'Reported'], ['removed', 'Removed']];
export default function (el, id) { return id ? detail(el, id) : list(el); }

function list(el) {
  return listPage(el, { area: 'posts', title: 'Posts', sub: 'Posts shared by clients. Removing a post hides it from the community but keeps a record.', tabs: TABS, search: 'Search captions or authors', noMatch: 'No posts match these filters',
    none: ['No community posts yet', 'Client posts will appear here as soon as clients start sharing.'],
    select: { key: 'group', label: 'Group', options: [['', 'All groups'], ['none', 'No group']], load: async () => [['', 'All groups'], ['none', 'No group'], ...((await api('/api/community/groups')).rows || []).map(g => [g.id, g.name])] },
    table: (d) => `<table><thead><tr><th>Author</th><th>Post</th><th>Engagement</th><th>Status</th><th>Posted</th><th></th></tr></thead><tbody>${d.rows.map(p => `<tr>
      <td><a href="#community/members/${esc(p.author_id)}">${person(who(p.author_name, p.author_email), p.author_email || '')}</a></td>
      <td style="max-width:360px;white-space:normal">${esc(snip(p.content))}${p.group_name ? `<br><small class="muted">in ${esc(p.group_name)}</small>` : ''}${p.image_count ? `<br><small class="muted">${p.image_count} image${p.image_count > 1 ? 's' : ''}</small>` : ''}</td>
      <td><small>${p.like_count} like${p.like_count === 1 ? '' : 's'}<br>${p.comment_count} comment${p.comment_count === 1 ? '' : 's'}</small></td>
      <td>${badge(p.status, POST_KIND[p.status])}${p.open_reports ? `<br>${badge(`${p.open_reports} report${p.open_reports > 1 ? 's' : ''}`, 'warn')}` : ''}</td>
      <td><span title="${esc(dt(p.created_at))}">${dday(p.created_at)}</span><br><small class="muted">${ago(p.created_at)}</small></td>
      <td class="act"><a class="btn sm" href="#community/posts/${esc(p.id)}">View</a></td></tr>`).join('')}</tbody></table>` });
}

async function detail(el, id) {
  el.innerHTML = head('posts', 'Post', back('posts', 'All posts')) + loadingCard();
  let d; try { d = await api(`/api/community/posts/${encodeURIComponent(id)}`); } catch (e) { el.innerHTML = head('posts', 'Post', back('posts', 'All posts')) + setupHint(e); return; }
  const p = d.post, removed = p.status === 'removed', img = (d.images.rows || []);
  const cm = d.comments.rows || [];
  el.innerHTML = head('posts', 'Post', back('posts', 'All posts'), removed ? '<button class="btn primary" data-restore="post">Restore post</button>' : '<button class="btn danger" data-remove="post">Remove post</button>') + `
    <div class="grid g2"><section class="card"><div class="card-head"><h2>Post</h2>${badge(p.status, POST_KIND[p.status])}</div>
      <a href="#community/members/${esc(p.author_id)}" style="display:inline-block;margin-bottom:12px">${person(who(p.author_name, p.author_email), p.author_email || '')}</a>
      <p style="white-space:pre-wrap;overflow-wrap:anywhere;margin:0 0 12px">${esc(p.content)}</p>
      ${img.length ? `<div class="thumbs">${img.map(i => `<a href="/api/community/images/${esc(i.id)}" target="_blank" rel="noopener"><img data-img src="/api/community/images/${esc(i.id)}" alt="Image attached to this post" loading="lazy"></a>`).join('')}</div>` : '<p class="muted" style="margin:0 0 12px">No images.</p>'}
      <dl class="dl"><dt>Posted</dt><dd>${esc(dt(p.created_at))}</dd><dt>Group</dt><dd>${p.group_name ? esc(p.group_name) : '<span class="muted">None</span>'}</dd><dt>Likes</dt><dd>${p.like_count}</dd><dt>Comments</dt><dd>${p.comment_count}</dd></dl>
      ${removed ? `<div class="notice bad"><b>Removed</b> by ${esc(p.removed_by_email || 'an admin')} on ${esc(dt(p.removed_at))}${p.removal_note ? `<br>${esc(p.removal_note)}` : ''}<br><small>The post is kept (not deleted) and can be restored.</small></div>` : ''}</section>
    <section class="card"><div class="card-head"><h2>Reports on this post</h2><span class="muted r">${d.reports.rows?.length || 0}</span></div>${reports(d.reports)}
      <div class="card-head" style="margin-top:18px"><h2>Likes</h2><span class="muted r">${d.likes.rows?.length || 0}</span></div>${likes(d.likes)}</section></div>
    <section class="card" style="margin-top:16px"><div class="card-head"><h2>Comments</h2><span class="muted r">${cm.length}</span></div>${comments(d.comments)}</section>
    <section class="card" style="margin-top:16px"><div class="card-head"><h2>Moderation history</h2></div>${timeline(d.history)}</section>`;
  guardImages(el);
  const done = () => detail(el, id);
  el.onclick = (e) => {
    if (e.target.closest('[data-remove="post"]')) return dialog({ title: 'Remove this post', help: 'The post is hidden from the community but kept for the record, and any open reports on it are closed. You can restore it later.', noteLabel: 'Moderation note (required)', needNote: true, confirm: 'Remove post', danger: true, path: `/api/community/posts/${encodeURIComponent(id)}/remove`, build: () => ({}), done, ok: 'Post removed' });
    if (e.target.closest('[data-restore="post"]')) return dialog({ title: 'Restore this post', help: 'The post becomes visible to the community again.', noteLabel: 'Note (optional)', needNote: false, confirm: 'Restore', path: `/api/community/posts/${encodeURIComponent(id)}/restore`, build: () => ({}), done, ok: 'Post restored' });
    const c = e.target.closest('[data-cm]'); if (c) { const [act, cid] = c.dataset.cm.split(':'), rem = act === 'remove';
      dialog({ title: rem ? 'Remove this comment' : 'Restore this comment', help: rem ? 'The comment is hidden but kept for the record.' : 'The comment becomes visible again.', noteLabel: rem ? 'Moderation note (required)' : 'Note (optional)', needNote: rem, confirm: rem ? 'Remove comment' : 'Restore', danger: rem, path: `/api/community/comments/${encodeURIComponent(cid)}/${act}`, build: () => ({}), done, ok: rem ? 'Comment removed' : 'Comment restored' }); }
  };
}
const reports = (r) => r.rows == null ? failed(r.error) : !r.rows.length ? empty('No reports', 'Nobody has reported this post.') : `<div class="list">${r.rows.map(x => `<a class="row" href="#community/reports/${esc(x.id)}"><div style="min-width:0"><b style="font-weight:500">${esc(x.reason || 'No reason given')}</b><br><small class="muted">by ${esc(who(x.reporter_name, x.reporter_email))} · ${ago(x.created_at)}</small></div><span class="r">${badge(x.status, REPORT_KIND[x.status])}</span></a>`).join('')}</div>`;
const likes = (l) => l.rows == null ? failed(l.error) : !l.rows.length ? empty('No likes yet') : `<div class="list">${l.rows.slice(0, 30).map(x => `<div class="row">${avatar(who(x.user?.full_name, x.user?.email))}<span>${esc(who(x.user?.full_name, x.user?.email))}</span><small class="muted r">${ago(x.created_at)}</small></div>`).join('')}${l.rows.length > 30 ? `<p class="muted" style="margin:8px 0 0">and ${l.rows.length - 30} more</p>` : ''}</div>`;
const comments = (c) => c.rows == null ? failed(c.error) : !c.rows.length ? empty('No comments yet') : `<div class="list">${c.rows.map(x => `<div class="row" style="align-items:flex-start"><div style="min-width:0;flex:1"><a href="#community/members/${esc(x.author_id)}" style="display:inline"><b style="font-weight:500">${esc(who(x.author_name, x.author_email))}</b></a> <small class="muted">· ${ago(x.created_at)}</small> ${badge(x.status, POST_KIND[x.status])}${x.open_reports ? ' ' + badge(`${x.open_reports} report${x.open_reports > 1 ? 's' : ''}`, 'warn') : ''}
  <p style="margin:4px 0 0;overflow-wrap:anywhere;white-space:pre-wrap">${esc(x.content)}</p>${x.status === 'removed' ? `<small class="muted">Removed by ${esc(x.removed_by_email || 'an admin')}${x.removal_note ? ': ' + esc(x.removal_note) : ''}</small>` : ''}</div>
  <button class="btn sm ${x.status === 'removed' ? '' : 'danger'}" data-cm="${x.status === 'removed' ? 'restore' : 'remove'}:${esc(x.id)}">${x.status === 'removed' ? 'Restore' : 'Remove'}</button></div>`).join('')}</div>`;
