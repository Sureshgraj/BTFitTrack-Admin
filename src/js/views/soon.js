import { esc } from '../ui.js';
export const soon = (title, text) => (el) => { el.innerHTML = `<div class="page-head"><div><h1>${esc(title)}</h1></div></div><div class="card"><div class="empty"><b style="display:block;color:var(--text);font-weight:500">Coming in a later phase</b><span>${esc(text)}</span></div></div>`; };
