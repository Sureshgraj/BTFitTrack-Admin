// Headless UI walkthrough of Phase 7 against the fake Supabase (needs `npm run dev:mock` on :5173). Playwright required.
//   ONLY=desktop|mobile node tests/ui-analytics.mjs   (start a fresh dev:mock for each viewport: reports and sign-ins add log entries)
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
const { chromium } = createRequire(import.meta.url)('playwright');
const B = process.env.BASE || 'http://localhost:5173', OUT = process.env.SHOTS || '/tmp/shots';
let pass = 0, fail = 0; const ok = (c, m) => { c ? pass++ : fail++; console.log((c ? '  ✓ ' : '  ✗ ') + m); };
const br = await chromium.launch();
async function run(name, vp) {
  console.log(name);
  const ctx = await br.newContext({ viewport: vp, acceptDownloads: true }), pg = await ctx.newPage(), errs = [];
  pg.on('console', m => { if (m.type() === 'error' && !/fonts\.g|ERR_|Failed to load resource/.test(m.text())) errs.push(m.text()); }); pg.on('pageerror', e => errs.push(String(e)));
  await pg.goto(B + '/login'); await pg.fill('#em', 'admin@example.test'); await pg.fill('#pw', 'Passw0rd!'); await pg.click('#go'); await pg.waitForTimeout(1200);
  const go = async (h, sel) => { await pg.evaluate(x => { location.hash = x; }, h); if (sel) await pg.waitForSelector(sel, { timeout: 7000 }); await pg.waitForTimeout(300); };
  const noX = async (m) => ok(await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), m);
  const kp = () => pg.$$eval('.kpis .kpi', e => e.map(x => [x.querySelector('.top span')?.textContent.trim(), x.querySelector('b')?.textContent.trim()]));
  const kv = async (label) => (await kp()).find(x => x[0] === label)?.[1];

  await go('#analytics', '.kpis .kpi'); await pg.waitForSelector('svg.chart');
  ok(/Analytics/.test(await pg.textContent('h1')) && await pg.$('nav[aria-label="Main"] a[href="#analytics"].on') !== null, 'Analytics is in the sidebar and opens');
  ok(await kv('Total trainers') === '7' && await kv('Verified trainers') === '2' && await kv('Pending applications') === '2', 'trainer KPIs from the data: 7 total, 2 verified, 2 pending');
  ok(await kv('Posts') === '5' && await kv('Reports') === '6' && await kv('Support complaints') === '6' && await kv('Resolution status') === '33%', 'posts 5, reports 6, complaints 6, resolution 33%');
  ok((await kp()).length === 10 && ['Total clients', 'Active clients', 'Community members'].every(l => (async () => true)()), 'ten KPI cards');
  ok(await pg.$$eval('svg.chart', e => e.length) === 2, 'two activity charts');
  ok(/Complaint resolution status/.test(await pg.textContent('#body')) && /48 hours/.test(await pg.textContent('#body')), 'resolution status with the real average (48 hours)');
  await noX('no horizontal scroll (overview)'); await pg.screenshot({ path: `${OUT}/${name}-a-overview.png` });
  const u1 = await pg.$eval('#rf', e => e.value);
  await pg.click('[data-b=week]'); await pg.waitForTimeout(700); ok(/bucket=week/.test(await pg.evaluate(() => location.hash)) && await pg.$eval('#rf', e => e.value) !== u1, 'weekly view: URL and default range change');
  await pg.click('[data-b=month]'); await pg.waitForTimeout(700); ok(/bucket=month/.test(await pg.evaluate(() => location.hash)) && await pg.$$eval('svg.chart', e => e.length) === 2, 'monthly view renders');
  await pg.click('[data-b=day]'); await pg.waitForTimeout(500);
  await pg.fill('#rf', '2030-02-01'); await pg.fill('#rt', '2030-01-01'); await pg.click('#rapply'); ok(/start date/i.test(await pg.textContent('#rnote')), 'start after end → message, nothing requested');
  await pg.fill('#rf', '2001-01-01'); await pg.fill('#rt', '2001-01-07'); await pg.click('#rapply'); await pg.waitForTimeout(700);
  ok(/No activity in this period/.test(await pg.textContent('#body')), 'a range without activity says so (no invented data)');
  await pg.evaluate(() => { location.hash = '#analytics?bucket=day'; }); await pg.waitForTimeout(600);

  await go('#analytics/trainers', '.kpis .kpi'); await pg.waitForSelector('.hbars');
  ok(await kv('Suspended') === '1' && await kv('Active trainers') === '1' && await kv('Rejected') === '1', 'trainer analytics: suspended 1, active 1, rejected 1');
  ok(/Vera Verified/.test(await pg.textContent('.hbars:last-of-type')) || /Vera Verified/.test(await pg.textContent('#body')), 'clients assigned per trainer lists real trainers');
  ok(await pg.$$eval('svg.chart', e => e.length) === 1, 'registrations and approvals chart'); await noX('no horizontal scroll (trainers)'); await pg.screenshot({ path: `${OUT}/${name}-a-trainers.png` });
  await go('#analytics/clients', '.kpis .kpi'); await pg.waitForSelector('svg.chart');
  ok(await pg.$$eval('svg.chart', e => e.length) === 2 && /Account status/.test(await pg.textContent('#body')), 'client analytics: registrations, growth, account status'); await noX('no horizontal scroll (clients)');
  await go('#analytics/community', '.kpis .kpi'); await pg.waitForSelector('svg.chart');
  ok(await kv('Total posts') === '5' && await kv('Comments') === '3' && await kv('Likes') === '3' && await kv('Removed content') === '1', 'community: posts 5, comments 3, likes 3, removed 1');
  ok(await pg.$$eval('svg.chart', e => e.length) === 4 && /Busiest hour/.test(await pg.textContent('#body')) && /Busiest day/.test(await pg.textContent('#body')), 'activity charts and most active hour / day');
  await noX('no horizontal scroll (community)'); await pg.screenshot({ path: `${OUT}/${name}-a-community.png` });

  await go('#analytics/reports', '#rb table'); 
  ok(await pg.$$eval('#rb tbody tr', e => e.length) === 30 && /Total/.test(await pg.textContent('#rb tfoot')), 'daily report: 30 rows and a Total row');
  const tot = await pg.$$eval('#rb tfoot th', e => e.map(x => x.textContent.trim())); ok(tot[5] === '5' && tot[10] === '6', 'report totals: 5 posts, 6 complaints');
  await noX('no horizontal page scroll (report table scrolls inside its card)'); await pg.screenshot({ path: `${OUT}/${name}-a-reports.png` });
  await pg.click('[data-p=weekly]'); await pg.waitForTimeout(700); ok(await pg.$$eval('#rb tbody tr', e => e.length) >= 12 && /Weekly report/.test(await pg.textContent('#rb')), 'weekly report');
  await pg.click('[data-p=monthly]'); await pg.waitForTimeout(700); ok(/Monthly report/.test(await pg.textContent('#rb')), 'monthly report');
  await pg.click('[data-p=daily]'); await pg.waitForTimeout(500);
  await pg.fill('#rf', '2030-02-01'); await pg.fill('#rt', '2030-01-01'); await pg.click('#rapply'); ok(/start date/i.test(await pg.textContent('#rnote')), 'report: start after end → message');
  await pg.click('[data-p=weekly]'); await pg.waitForTimeout(600);
  const [dl] = await Promise.all([pg.waitForEvent('download'), pg.click('#csv')]); const path = await dl.path(); const txt = readFileSync(path, 'utf8');
  ok(/^fittrack-weekly-report-\d{4}-\d{2}-\d{2}_to_\d{4}-\d{2}-\d{2}\.csv$/.test(dl.suggestedFilename()), 'CSV downloads with a descriptive name: ' + dl.suggestedFilename());
  ok(/Period start/.test(txt) && /"Total"/.test(txt) && txt.trim().split(/\r?\n/).length >= 14, 'CSV content: header, weekly rows, Total');

  await go('#audit', '#ab table');
  ok(/Admin activity log/.test(await pg.textContent('h1')) && await pg.$('nav a[href="#audit"].on') !== null, 'Activity log page (sidebar item stays)');
  const tabs = await pg.$$eval('#tabs button', e => e.map(x => x.textContent)); ok(tabs[0].startsWith('All (') && tabs.some(t => t.startsWith('Sign-ins (')) && tabs.some(t => t.startsWith('Reports (1)')), 'category tabs with counts; the export is counted under Reports');
  const txt2 = await pg.textContent('#ab'); ok(/Signed in/.test(txt2) && /Report exported to CSV/.test(txt2) && /weekly/.test(txt2), 'sign-in and the CSV export are in the log');
  ok(/admin@example\.test/.test(txt2) && await pg.$$eval('#ab tbody tr', e => e.length) >= 6, 'rows show admin, action, affected record, time');
  await pg.click('#tabs [data-t=community]'); await pg.waitForTimeout(600); ok(await pg.$$eval('#ab tbody tr', e => e.length) === 4 && /Post removed/.test(await pg.textContent('#ab')), 'community moderation filter: 4 entries');
  await pg.fill('#aq', 'blocked'); await pg.waitForTimeout(800); ok(await pg.$$eval('#ab tbody tr', e => e.length) === 1, 'search narrows to one entry');
  await pg.fill('#aq', 'zzzznomatch'); await pg.waitForTimeout(800); ok(/No activity matches/.test(await pg.textContent('#ab')), 'no match → empty state'); await pg.click('#aclear'); await pg.waitForTimeout(600);
  await pg.fill('#af', '2030-02-01'); await pg.fill('#at', '2030-01-01'); await pg.dispatchEvent('#at', 'change'); ok(/start date/i.test(await pg.textContent('#anote')), 'date filter: start after end → message');
  await pg.click('#aclear'); await pg.waitForTimeout(500); await pg.selectOption('#aa', { index: 1 }); await pg.waitForTimeout(600); ok(await pg.$$eval('#ab tbody tr', e => e.length) > 0, 'filter by admin');
  ok(await pg.$$eval('#ab button, #ab [contenteditable], #ab input', e => e.filter(x => /delete|edit|remove/i.test(x.textContent + x.getAttribute('aria-label'))).length) === 0, 'the log page has no edit or delete controls');
  await noX('no horizontal scroll (activity log)'); await pg.screenshot({ path: `${OUT}/${name}-a-activity.png` });
  for (const h of ['#dashboard', '#trainers', '#clients', '#community', '#reports', '#support', '#notifications']) { await go(h); ok(await pg.$('.page-head') !== null, `existing module still renders: ${h}`); }
  ok(!errs.length, 'no console errors' + (errs.length ? ': ' + errs[0].slice(0, 140) : ''));
  await ctx.close();
}
if (process.env.ONLY !== 'mobile') await run('desktop', { width: 1280, height: 860 });
if (process.env.ONLY !== 'desktop') await run('mobile', { width: 390, height: 800 });
await br.close(); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
