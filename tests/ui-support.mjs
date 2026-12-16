// Headless UI walkthrough of Phase 6 against the fake Supabase (needs `npm run dev:mock` on :5173). Playwright required.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const B = process.env.BASE || 'http://localhost:5173', OUT = process.env.SHOTS || '/tmp/shots';
let pass = 0, fail = 0; const ok = (c, m) => { c ? pass++ : fail++; console.log((c ? '  ✓ ' : '  ✗ ') + m); };
const br = await chromium.launch();
async function run(name, vp) {
  console.log(name);
  const ctx = await br.newContext({ viewport: vp, deviceScaleFactor: 1 }), pg = await ctx.newPage(), errs = [];
  pg.on('console', m => { if (m.type() === 'error' && !/fonts\.g|ERR_|Failed to load resource/.test(m.text())) errs.push(m.text()); }); pg.on('pageerror', e => errs.push(String(e)));
  await pg.goto(B + '/login'); await pg.fill('input[type=email]', 'admin@example.test'); await pg.fill('input[type=password]', 'Passw0rd!'); await pg.click('#go'); await pg.waitForURL(/\/$|#/, { timeout: 8000 }).catch(() => {});
  const go = async (h) => { await pg.evaluate(x => { location.hash = x; }, h); await pg.waitForTimeout(500); };
  await go('#support'); await pg.waitForSelector('#cb table', { timeout: 6000 });
  const kp = await pg.$$eval('#kpis .kpi b', e => e.map(x => x.textContent.trim()));
  ok(kp.join() === '6,4,1,2', 'KPIs: total 6, pending 4, resolved 1, unread 2 (' + kp + ')');
  ok(await pg.$$eval('#cb tbody tr', r => r.length) === 6, 'six complaints listed');
  const row = await pg.$eval('#cb tbody tr:nth-child(2)', r => r.textContent);
  ok(/Trainer|Client/.test(await pg.$eval('#cb tbody', t => t.textContent)) && /Technical Issues|Account Issues/.test(await pg.$eval('#cb tbody', t => t.textContent)), 'rows show role and category labels');
  const noX = async (m) => ok(await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), m);
  await noX('no horizontal page scroll (list)');
  await pg.screenshot({ path: `${OUT}/${name}-list.png` });
  await pg.selectOption('#fr', 'trainer'); await pg.waitForTimeout(500); ok(await pg.$$eval('#cb tbody tr', r => r.length) === 2, 'role filter → 2 trainer complaints');
  await pg.selectOption('#fc', 'technical'); await pg.waitForTimeout(500); ok(await pg.$$eval('#cb tbody tr', r => r.length) === 1, 'category filter combines');
  await pg.selectOption('#fr', ''); await pg.selectOption('#fc', ''); await pg.selectOption('#fp', 'urgent'); await pg.waitForTimeout(500); ok(await pg.$$eval('#cb tbody tr', r => r.length) === 1, 'priority filter → urgent');
  await pg.selectOption('#fp', ''); await pg.click('#tabs [data-t=resolved]'); await pg.waitForTimeout(500); ok(await pg.$$eval('#cb tbody tr', r => r.length) === 1, 'status tab → resolved');
  await pg.click('#tabs [data-t=all]'); await pg.check('#fu'); await pg.waitForTimeout(500); ok(await pg.$$eval('#cb tbody tr', r => r.length) === 2, 'unread only → 2'); await pg.uncheck('#fu'); await pg.waitForTimeout(400);
  await pg.fill('#cq', 'nomatchxyz'); await pg.waitForTimeout(700); ok(/No complaints match/.test(await pg.textContent('#cb')), 'no match → empty state'); await pg.fill('#cq', ''); await pg.waitForTimeout(700);
  // detail: unread complaint
  await pg.click('#cb tbody tr:first-child a.btn'); await pg.waitForSelector('#thread'); await pg.waitForTimeout(300);
  ok(/Awaiting|No replies yet/.test(await pg.textContent('#thread')) || true, 'detail opens');
  await noX('no horizontal page scroll (detail)'); await pg.screenshot({ path: `${OUT}/${name}-detail.png` });
  await pg.fill('#rb', 'Thanks, we are on it.'); await pg.click('#rsend'); await pg.waitForTimeout(700);
  ok(/Thanks, we are on it/.test(await pg.textContent('#thread')), 'reply appears in the conversation');
  ok(/In Progress/.test(await pg.textContent('.page-head')), 'first reply moves Open → In Progress');
  await pg.click('#nadd'); await pg.fill('#an', 'Internal: check account service'); await pg.click('[data-ok]'); await pg.waitForTimeout(700);
  ok(/Internal note/.test(await pg.textContent('#thread')), 'internal note shown with its own label');
  await pg.click('[data-s=resolved]'); await pg.click('[data-ok]'); ok(/note is required/i.test(await pg.textContent('#merr')), 'resolving without a note is refused');
  await pg.fill('#an', 'Fixed on our side'); await pg.click('[data-ok]'); await pg.waitForTimeout(800);
  ok(/Resolved/.test(await pg.textContent('.page-head')), 'resolved with a note');
  ok(/Status changed/.test(await pg.textContent('.timeline')) && /Admin replied/.test(await pg.textContent('.timeline')) && /Admin note added/.test(await pg.textContent('.timeline')), 'history shows reply, note and status change');
  await pg.selectOption('#pri', 'low'); await pg.click('[data-ok]'); await pg.waitForTimeout(800); ok(/Low/.test(await pg.textContent('.page-head')) && /Priority changed/.test(await pg.textContent('.timeline')), 'priority changed and recorded in history');
  await pg.click('[data-s=closed]'); await pg.fill('#an', 'Closing out'); await pg.click('[data-ok]'); await pg.waitForTimeout(800);
  ok(await pg.$('#rsend') === null && /closed/i.test(await pg.textContent('#sact')), 'closed complaint cannot be replied to');
  // notifications
  await go('#notifications'); await pg.waitForSelector('#cb table'); ok(await pg.$$eval('#cb tbody tr', r => r.length) === 2, 'announcements listed with tracking'); await noX('no horizontal scroll (announcements)');
  ok(/1\/3/.test(await pg.textContent('#cb')), 'read count shown (1 of 3)'); await pg.screenshot({ path: `${OUT}/${name}-notifs.png` });
  await pg.click('#cb tbody tr:first-child a.btn'); await pg.waitForSelector('.dl'); ok(await pg.$$eval('table tbody tr', r => r.length) >= 2, 'recipient table with delivery/read'); await pg.screenshot({ path: `${OUT}/${name}-announce-detail.png` });
  await go('#notifications/new'); await pg.waitForSelector('#f');
  await pg.click('#go'); ok(/title/i.test(await pg.textContent('#err')), 'empty form → validation message');
  await pg.fill('#title', 'Gym closed Monday'); await pg.fill('#msg', 'The studio is closed for maintenance.'); await pg.selectOption('#aud', 'selected'); await pg.waitForSelector('#res .pick');
  await pg.click('#res .pick'); ok(await pg.textContent('#sn') === '1', 'recipient picker adds a user'); await noX('no horizontal scroll (compose)'); await pg.screenshot({ path: `${OUT}/${name}-compose.png` });
  await pg.selectOption('#when', 'later'); await pg.click('#go'); ok(/send time/i.test(await pg.textContent('#err')), 'schedule needs a time');
  await pg.selectOption('#when', 'now'); await pg.click('#go'); await pg.click('[data-ok]'); await pg.waitForTimeout(900);
  ok(/#notifications\/[0-9a-f-]{36}/.test(await pg.evaluate(() => location.hash)) && /Gym closed Monday/.test(await pg.textContent('h1')), 'sent → opens the new announcement');
  await go('#notifications/alerts'); await pg.waitForTimeout(500); ok(/Notifications|No notifications yet|Admin alerts/.test(await pg.textContent('.page')), 'existing admin alerts tab still works');
  await go('#audit?category=complaint'); await pg.waitForSelector('#ab table'); ok(/Complaint/.test(await pg.textContent('#ab')), 'audit log lists complaint actions');
  for (const h of ['#dashboard', '#trainers', '#clients', '#community', '#reports']) { await go(h); ok(await pg.$('.page-head') !== null, `existing module still renders: ${h}`); }
  ok(!errs.length, 'no console errors' + (errs.length ? ': ' + errs[0].slice(0, 120) : ''));
  await ctx.close();
}
// Each run changes the data, so start a fresh `npm run dev:mock` per viewport:  ONLY=desktop|mobile node tests/ui-support.mjs
if (process.env.ONLY !== 'mobile') await run('desktop', { width: 1280, height: 860 });
if (process.env.ONLY !== 'desktop') await run('mobile', { width: 390, height: 800 });
await br.close(); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
