import { $, icon, avatar } from './ui.js';
import { api, overview } from './api.js';
import { route, current, start, view } from './router.js';
import dashboard from './views/dashboard.js';
import { lists } from './views/lists.js';
import community from './views/community.js';
import { soon } from './views/soon.js';
import trainersView from './views/trainers.js';
import clientsView from './views/clients.js';
import auditView from './views/audit.js';
import supportView from './views/support.js';
import analyticsView from './views/analytics.js';
import notificationsView from './views/notifications.js';

route('dashboard', dashboard);
route('trainers', trainersView); route('clients', clientsView); route('audit', auditView);
route('community', community); route('reports', community);
route('support', supportView); route('notifications', notificationsView);
route('analytics', analyticsView);
route('config', soon('Settings', 'Platform policies and admin preferences.'));

const NAV = [['Overview'], ['dashboard', 'Dashboard', 'dash'], ['Manage'], ['trainers', 'Trainers', 'trainer'], ['clients', 'Clients', 'users'], ['community', 'Community', 'chat'], ['reports', 'Reports', 'flag'], ['support', 'Complaints', 'chat'], ['Insights'], ['analytics', 'Analytics', 'chart'], ['notifications', 'Notifications', 'bell'], ['System'], ['audit', 'Activity log', 'pulse'], ['config', 'Settings', 'gear']];
const THEME = 'ft-admin-theme';
const setTheme = (t) => { document.documentElement.dataset.theme = t; try { localStorage.setItem(THEME, t); } catch {} };
try { const t = localStorage.getItem(THEME); if (t) setTheme(t); } catch {}
let me, counts = {};

const nav = () => { const cur = current(), side = (n) => n.length === 1 ? `<div class="grp">${n[0]}</div>` : `<a href="#${n[0]}" class="${cur === n[0] ? 'on' : ''}" ${cur === n[0] ? 'aria-current="page"' : ''}>${icon(n[2])}${n[1]}${counts[n[0]] ? `<span class="count">${counts[n[0]]}</span>` : ''}</a>`; return NAV.map(side).join(''); };
function shell() {
  $('#app').innerHTML = `<div class="shell"><aside class="sidebar" id="side"><div class="brand"><span class="logo">${icon('pulse').replace('class="i"', 'class="i" style="stroke:#fff"')}</span><div>FitTrack<small>Admin</small></div></div>
    <nav class="nav" aria-label="Main">${nav()}</nav>
    <div class="side-foot">${avatar(me.email)}<div style="min-width:0"><b style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:120px">${me.email}</b><small>Admin</small></div><button id="logout" title="Sign out" aria-label="Sign out">${icon('out')}</button></div></aside>
    <div class="scrim" id="scrim"></div>
    <div class="main"><header class="topbar"><button class="btn icon menu" id="menu" aria-label="Open menu">${icon('menu')}</button><strong class="topt">FitTrack Admin</strong>
      <div class="top-actions"><button class="btn icon" id="theme" aria-label="Toggle theme">${icon('moon')}</button></div></header><main class="page" id="page"></main></div></div>`;
  const side_ = $('#side'), scrim = $('#scrim'), tog = (o) => { side_.classList.toggle('open', o); scrim.classList.toggle('show', o); };
  $('#menu').onclick = () => tog(true); scrim.onclick = () => tog(false); side_.onclick = (e) => e.target.closest('a') && tog(false);
  $('#logout').onclick = async () => { try { await fetch('/api/logout', { method: 'POST', credentials: 'same-origin' }); } finally { location.replace('/login'); } };
  $('#theme').onclick = () => setTheme((document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme:dark)').matches ? 'dark' : 'light')) === 'dark' ? 'light' : 'dark');
}
function render() { shell(); view()($('#page')); document.title = 'FitTrack Admin'; scrollTo(0, 0); }
async function boot() {
  me = await api('/api/me');            // server re-verifies session + admin role; 401 redirects to /login
  start(render);
  overview().then(o => { counts = { trainers: o.stats.pending.value, reports: o.stats.reports.value, support: o.stats.complaints?.value }; const n = document.querySelector('.nav'); if (n) n.innerHTML = nav(); }).catch(() => {});
}
boot().catch(() => {});
