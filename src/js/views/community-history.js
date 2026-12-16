// Community > Moderation history: removed content, warnings, suspensions, report decisions and group changes (append-only).
import { badge, ago, esc } from '../ui.js';
import { dt } from './audit.js';
import { listPage, HIST_LABEL, histKind, snip } from './community-kit.js';

const TABS = [['all', 'All'], ['content', 'Removed content'], ['users', 'Warnings & suspensions'], ['reports', 'Report decisions'], ['groups', 'Groups']];
const target = (r) => { const l = esc(r.target_label || 'Unknown');
  if (r.target_type === 'post') return `<a href="#community/posts/${esc(r.target_id)}" style="display:inline">${l}</a><br><small class="muted">Post</small>`;
  if (r.target_type === 'comment') return `${l}<br><small class="muted">Comment</small>`;
  if (r.target_type === 'user') return `<a href="#community/members/${esc(r.target_id)}" style="display:inline">${l}</a><br><small class="muted">Member</small>`;
  if (r.target_type === 'report') return `<a href="#community/reports/${esc(r.target_id)}" style="display:inline">${l}</a>`;
  return `<a href="#community/groups/${esc(r.target_id)}" style="display:inline">${l}</a><br><small class="muted">Group</small>`; };
const detail = (r) => { const d = r.details || {}, bits = [];
  if (d.from && d.to && d.from !== d.to) bits.push(`${d.from} → ${d.to}`); if (d.reports_resolved) bits.push(`${d.reports_resolved} report(s) closed`); if (d.decision) bits.push(String(d.decision).replace(/_/g, ' ')); if (d.member) bits.push(d.member);
  if (d.old_name && d.old_name !== r.target_label) bits.push(`was “${d.old_name}”`); if (d.members_removed != null) bits.push(`${d.members_removed} membership(s) removed, ${d.posts_kept ?? 0} post(s) kept`);
  return `${bits.length ? `<small class="muted">${esc(bits.join(' · '))}</small>` : ''}${r.content_snapshot ? `<details><summary class="muted" style="cursor:pointer;font-size:12px">Content at the time</summary><div style="white-space:pre-wrap;overflow-wrap:anywhere;max-width:340px;font-size:13px">${esc(r.content_snapshot)}</div></details>` : ''}`; };
export default function (el) {
  return listPage(el, { area: 'history', tabKey: 'type', title: 'Moderation history', sub: 'A permanent record of removed content, warnings, suspensions and admin decisions. Entries cannot be edited or deleted.', tabs: TABS, noMatch: 'No entries in this category',
    none: ['No moderation actions yet', 'Removals, warnings, suspensions and report decisions will be recorded here.'],
    table: (d) => `<table><thead><tr><th>When</th><th>Admin</th><th>Action</th><th>Target</th><th>Note</th></tr></thead><tbody>${d.rows.map(r => `<tr>
      <td><span title="${esc(dt(r.created_at))}">${dt(r.created_at)}</span><br><small class="muted">${ago(r.created_at)}</small></td><td>${esc(r.admin_email || 'Unknown admin')}</td>
      <td>${badge(HIST_LABEL[r.action] || r.action, histKind(r.action))}<br>${detail(r)}</td><td style="max-width:240px;white-space:normal">${target(r)}</td><td style="max-width:300px;white-space:normal">${esc(r.note || '')}</td></tr>`).join('')}</tbody></table>` });
}
