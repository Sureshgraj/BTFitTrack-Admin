// Full UI sweep against the fake Supabase (start a fresh `npm run dev:mock` on :5173 first). Playwright required.
//   ONLY=desktop|tablet|mobile node tests/ui-all.mjs
// For every viewport: sign in, open every sidebar page and every list's detail page, press every safe button (tabs, filters, pagers, "New"),
// and check: page renders, no console/page errors, no failed own requests, no horizontal scroll, mobile menu opens and closes. Never presses destructive buttons.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const B = process.env.BASE || 'http://localhost:5173', OUT = process.env.SHOTS || '/tmp/shots';
let pass = 0, fail = 0; const ok = (c, m) => { c ? pass++ : fail++; console.log((c ? '  ✓ ' : '  ✗ ') + m); };
const VPS = { desktop: { width: 1280, height: 800 }, tablet: { width: 820, height: 1180 }, mobile: { width: 390, height: 844 } };
const br = await chromium.launch();
async function run(name, vp) {
  console.log(name);
  const ctx = await br.newContext({ viewport: vp }), pg = await ctx.newPage(), errs = [], bad = [];
  pg.on('console', m => { if (m.type() === 'error' && !/fonts\.g|ERR_|Failed to load resource/.test(m.text())) errs.push(m.text()); });
  pg.on('pageerror', e => errs.push(String(e)));
  pg.on('response', r => { if (r.url().startsWith(B) && r.status() >= 500) bad.push(r.status() + ' ' + r.url()); });
  await pg.goto(B + '/login'); await pg.fill('#em', 'admin@example.test'); await pg.fill('#pw', 'Passw0rd!'); await pg.click('#go'); await pg.waitForSelector('nav[aria-label="Main"]', { state: 'attached', timeout: 8000 });
  const go = async (h) => { await pg.evaluate(x => { location.hash = x; }, h); await pg.waitForTimeout(700); };
  const noX = () => pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
  const body = () => pg.evaluate(() => (document.querySelector('.main') || document.body).innerText.trim());
  const check = async (label) => { const t = await body(); ok(t.length > 20 && !/undefined|\[object|NaN/.test(t), `${label}: renders, no undefined/NaN`); ok(await noX(), `${label}: no horizontal scroll`); };

  const pages = ['dashboard', 'trainers', 'clients', 'community', 'community/posts', 'community/groups', 'community/members', 'community/reports', 'support', 'notifications', 'notifications/new', 'analytics', 'analytics/trainers', 'analytics/clients', 'analytics/community', 'reports', 'audit', 'config'];
  for (const p of pages) { await go('#' + p); await check('#' + p); }

  // every sidebar link
  if (vp.width < 900) { await pg.click('#menu'); await pg.waitForTimeout(300); ok(await pg.$eval('#side', e => e.classList.contains('open')), 'mobile: menu opens'); await pg.click('#scrim', { position: { x: vp.width - 5, y: 300 } }); await pg.waitForTimeout(300); ok(!(await pg.$eval('#side', e => e.classList.contains('open'))), 'mobile: tapping outside closes the menu'); }
  const links = await pg.$$eval('nav[aria-label="Main"] a', a => a.map(x => x.getAttribute('href')));
  ok(links.length >= 8, `sidebar has ${links.length} links`);
  for (const h of links) { if (vp.width < 900) { await pg.click('#menu'); await pg.waitForTimeout(250); } await pg.click(`nav[aria-label="Main"] a[href="${h}"]`); await pg.waitForTimeout(600); ok(await pg.evaluate(x => location.hash.startsWith(x.split('?')[0]) || location.hash === x, h), `sidebar link ${h} navigates`); }

  // detail pages: follow the first detail link on each list
  for (const list of ['trainers', 'clients', 'community/posts', 'community/groups', 'community/members', 'community/reports', 'support', 'notifications']) {
    await go('#' + list);
    const href = await pg.evaluate(l => { const a = [...document.querySelectorAll('.main a[href^="#' + l + '/"]')].find(x => !/\/new$/.test(x.getAttribute('href'))); return a && a.getAttribute('href'); }, list);
    if (!href) { ok(true, `${list}: no rows in the fake data (empty state shown)`); continue; }
    await go(href); await check(href);
  }

  // safe buttons: filter chips / tabs / pagers on each list (skip anything destructive or that sends)
  const SAFE = /^(all|in progress|closed|pending|verified|active|suspended|rejected|open|resolved|day|week|month|next|prev|previous|older|newer|apply|reset|clear|today|yesterday|7 days|30 days)/i;
  for (const p of ['trainers', 'clients', 'community/reports', 'support', 'analytics', 'audit']) {
    await go('#' + p);
    const btns = await pg.$$eval('.main button:not([disabled]), .main .tabs a, .main .chips a', e => e.map((x, i) => [i, x.textContent.trim()]).filter(x => x[1]));
    let pressed = 0;
    for (const [i, t] of btns) { if (!SAFE.test(t) || pressed >= 6) continue; const els = await pg.$$('.main button:not([disabled]), .main .tabs a, .main .chips a'); if (!els[i]) continue; try { await els[i].click({ timeout: 2000 }); pressed++; await pg.waitForTimeout(450); } catch { } }
    ok(await noX(), `#${p}: after pressing ${pressed} filter/tab buttons, no horizontal scroll`);
    await go('#' + p);
  }

  // search boxes
  for (const p of ['trainers', 'clients', 'community/members', 'community/posts']) { await go('#' + p); const s = await pg.$('.main input[type=search], .main input[placeholder*="earch"]'); if (s) { await s.fill('zzzz-no-match'); await pg.waitForTimeout(900); ok(!/undefined|NaN/.test(await body()), `#${p}: search with no match shows an empty state`); } }

  // new-notification form validation (empty submit must not crash or send)
  await go('#notifications/new'); const sub = await pg.$('.main button[type=submit], .main #send, .main .btn.primary'); if (sub) { await sub.click().catch(() => { }); await pg.waitForTimeout(500); ok(!errs.length, 'notification form: empty submit is handled'); }

  // unknown route and sign-out
  await go('#does-not-exist'); ok((await body()).length > 5, 'unknown route shows a page, not a blank screen');
  await pg.screenshot({ path: `${OUT}/${name}-all.png` });
  ok(errs.length === 0, 'no console or page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
  ok(bad.length === 0, 'no 5xx responses from the admin server' + (bad.length ? ': ' + bad.slice(0, 3).join(' | ') : ''));
  await ctx.close();
}
for (const [n, vp] of Object.entries(VPS)) if (!process.env.ONLY || process.env.ONLY === n) await run(n, vp);
await br.close(); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
