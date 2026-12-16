// Shared pieces of the Complaints and Notifications modules (labels, badges, sub-navigation).
import { esc, badge } from '../ui.js';
import { failed } from './states.js';

export const CATEGORY = { account: 'Account Issues', technical: 'Technical Issues', workout: 'Workout Issues', trainer: 'Trainer Issues', community: 'Community Issues', other: 'Other' };
export const STATUS = { open: 'Open', in_progress: 'In Progress', resolved: 'Resolved', closed: 'Closed' };
export const STATUS_KIND = { open: 'warn', in_progress: 'info', resolved: 'good', closed: '' };
export const PRIORITY = { low: 'Low', normal: 'Normal', high: 'High', urgent: 'Urgent' };
export const PRIORITY_KIND = { low: '', normal: 'info', high: 'warn', urgent: 'bad' };
export const ROLE = { client: 'Client', trainer: 'Trainer' };
export const HIST = { created: 'Request submitted', reply: 'Admin replied', status_changed: 'Status changed', priority_changed: 'Priority changed', note: 'Admin note added', user_reply: 'User replied' };
export const A_KIND = { announcement: 'Announcement', important: 'Important update', update: 'Update' };
export const A_AUD = { all_clients: 'All clients', all_trainers: 'All trainers', selected: 'Selected users' };
export const A_STATE = { scheduled: 'Scheduled', sent: 'Sent', cancelled: 'Cancelled' };
export const A_STATE_KIND = { scheduled: 'info', sent: 'good', cancelled: '' };

export const statusBadge = (s) => badge(STATUS[s] || s, STATUS_KIND[s]);
export const priorityBadge = (p) => badge(PRIORITY[p] || p, PRIORITY_KIND[p]);
export const opts = (map, all) => (all ? `<option value="">${all}</option>` : '') + Object.entries(map).map(([k, v]) => `<option value="${esc(k)}">${esc(v)}</option>`).join('');

const SUB = [['support', 'Complaints'], ['notifications', 'Notifications']];
export const nav = (area) => `<nav class="tabs subnav" aria-label="Support sections">${SUB.map(([k, l]) => `<a href="#${k}"><button class="${area === k ? 'on' : ''}" tabindex="-1" ${area === k ? 'aria-current="page"' : ''}>${l}</button></a>`).join('')}</nav>`;
export const setup = (e) => `<div class="card">${failed(e?.status === 501 ? 'support' : 'error')}<p class="muted" style="text-align:center;padding:0 16px 16px">${esc(e?.message || '')}</p></div>`;
