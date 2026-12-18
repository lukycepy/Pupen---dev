import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';

function routes(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = path.join(dir, n);
    return statSync(p).isDirectory() ? routes(p) : n === 'route.ts' ? [p] : [];
  });
}

const ADMIN = routes(path.join(process.cwd(), 'app', 'api', 'admin'));
const GUARD = /requireModulePermission|requireTrustboxHandler|requireUser|requirePartners|partners-admin-server/;

test('každý admin endpoint má v kódu guard oprávnění', () => {
  const bad = ADMIN.filter((f) => !GUARD.test(readFileSync(f, 'utf8')));
  expect(bad).toEqual([]);
});

test('anonym dostane na všech admin API 401/403/404/405 (křížový test RBAC)', async ({ request }) => {
  test.setTimeout(180_000);
  const bad: string[] = [];
  for (const file of ADMIN) {
    const url = '/' + path.relative('app', path.dirname(file)).replace(/\[[^\]]+\]/g, '00000000-0000-4000-8000-000000000000');
    for (const method of ['GET', 'POST', 'PATCH', 'DELETE'] as const) {
      const res = await request.fetch(url, { method, data: {} });
      if (![401, 403, 404, 405].includes(res.status())) bad.push(`${res.status()} ${method} ${url}`);
    }
  }
  expect(bad).toEqual([]);
});
