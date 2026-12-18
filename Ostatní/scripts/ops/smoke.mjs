#!/usr/bin/env node
// Rychlý smoke test běžícího webu: `npm run smoke` (SMOKE_BASE_URL, výchozí http://localhost:3001).
const base = (process.env.SMOKE_BASE_URL || 'http://localhost:3001').replace(/\/$/, '');
const headers = process.env.SMOKE_FORCE_IP === '0' ? {} : { 'X-Force-IP-Check': '1' };
const checks = [
  ['/api/health', (r, b) => r.status === 200 && /"db":"ok"/.test(b), 'health: DB ok'],
  ['/cs', (r) => r.status === 200, 'homepage cs'],
  ['/en', (r) => r.status === 200, 'homepage en'],
  ['/cs/prihlaseni', (r) => r.status === 200, 'přihlášení'],
  ['/sitemap.xml', (r, b) => r.status === 200 && b.includes('<urlset'), 'sitemap'],
  ['/robots.txt', (r) => r.status === 200, 'robots'],
  ['/api/admin/overview', (r) => r.status === 401, 'admin API chce přihlášení'],
  ['/.env', (r) => r.status === 404, '/.env je zavřený'],
  ['/docs/active-tasks.md', (r) => r.status === 404, '/docs je zavřený'],
  ['/logo.png', (r) => r.status === 200 && (r.headers.get('content-type') || '').includes('image/png'), 'logo PNG'],
];
let failed = 0;
for (const [path, ok, label] of checks) {
  try {
    const res = await fetch(base + path, { headers, redirect: 'manual', signal: AbortSignal.timeout(15000) });
    const good = ok(res, await res.text());
    console.log(`${good ? 'OK  ' : 'FAIL'} ${label} (${res.status})`);
    if (!good) failed++;
  } catch (error) {
    console.log(`FAIL ${label} (${error instanceof Error ? error.message : 'chyba'})`);
    failed++;
  }
}
process.exit(failed ? 1 : 0);
