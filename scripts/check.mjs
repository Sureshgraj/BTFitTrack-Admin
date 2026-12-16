// Pre-deploy gate (`npm run build`): there is no bundler, so "build" means: every file parses, nothing secret ships, required files exist.
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
const root = new URL('..', import.meta.url).pathname, bad = [];
const walk = (d) => readdirSync(d).flatMap(f => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
for (const f of ['server.mjs', 'index.html', 'login.html', 'api/index.js', 'vercel.json', 'package.json']) if (!existsSync(join(root, f))) bad.push(`missing ${f}`);
const js = [join(root, 'server.mjs'), join(root, 'api/index.js'), ...walk(join(root, 'src')).filter(f => f.endsWith('.js'))];
for (const f of js) { const r = spawnSync(process.execPath, ['--check', f], { encoding: 'utf8' }); if (r.status !== 0) bad.push(`syntax error in ${f.replace(root, '')}: ${r.stderr.split('\n')[0]}`); }
// Anything served to browsers or deployed must not contain keys or test accounts.
const shipped = [...js, join(root, 'index.html'), join(root, 'login.html'), ...walk(join(root, 'src')).filter(f => /\.(css|html)$/.test(f))];
for (const f of shipped) { const t = readFileSync(f, 'utf8');
  if (/eyJ[A-Za-z0-9_-]{30,}\.[A-Za-z0-9_-]{20,}/.test(t)) bad.push(`JWT-looking string in ${f.replace(root, '')}`);
  if (/sb_secret_|service_role/i.test(t) && !/service_role \/ secret key|service_role'/.test(t)) bad.push(`secret key reference in ${f.replace(root, '')}`);
  if (/example\.test|Passw0rd/.test(t)) bad.push(`test account text in ${f.replace(root, '')}`); }
if (bad.length) { console.error('Build check FAILED:\n - ' + bad.join('\n - ')); process.exit(1); }
console.log(`Build check passed: ${js.length} JavaScript files parse, no secrets or test accounts in shipped code.`);
