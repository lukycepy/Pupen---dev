import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';

test('migrace 030: tabulky bez přístupu klienta a delegace nepřesáhne delegujícího', () => {
  const sql = readFileSync(path.join(process.cwd(), 'supabase/migrations/030_admin_roles_delegations.sql'), 'utf8');
  expect(sql.match(/enable row level security/g)).toHaveLength(4);
  expect(sql).toContain('revoke all on public.admin_roles, public.admin_role_assignments, public.permission_delegations, public.admin_preferences from anon, authenticated');
  expect(sql).toContain("public.own_module_permissions(f.id) ->> e.key = 'edit'");
  expect(sql).toContain('d.revoked_at is null and now() >= d.starts_at and now() < d.ends_at');
});

test('role, delegace a osobní nastavení vyžadují přihlášení', async ({ request }) => {
  for (const url of ['/api/admin/roles', '/api/admin/preferences?key=dashboard']) {
    // 404 jen dokud není nasazený nový build.
    expect([401, 404], url).toContain((await request.get(url)).status());
  }
});
