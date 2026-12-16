const routes = {};
export const route = (path, render) => (routes[path] = render);
const raw = () => location.hash.replace('#', '').split('?')[0];
export const current = () => raw().split('/')[0] || 'dashboard';
export const param = () => raw().split('/')[1] || '';
export const seg = (i) => raw().split('/')[i] || '';
export const query = () => new URLSearchParams(location.hash.split('?')[1] || '');
export function start(onChange) { addEventListener('hashchange', onChange); onChange(); }
export const view = () => routes[current()] || routes.dashboard;
