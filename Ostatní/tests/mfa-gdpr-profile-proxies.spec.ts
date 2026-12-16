import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { hasModulePermission } from '../../lib/rbac';

const sql = () => readFileSync(path.join(process.cwd(), 'supabase/migrations/032_mfa_gdpr_profile_proxies.sql'), 'utf8');

test('neověřená relace s povinným 2FA nemá ani superadmin žádná práva', () => {
  const base = { role: 'superadmin' as const, is_active: true, module_permissions: {} };
  expect(hasModulePermission(base, 'settings', 'edit')).toBe(true);
  expect(hasModulePermission({ ...base, mfa_pending: true } as typeof base, 'settings')).toBe(false);
});

test('migrace 032: 2FA i plné moci vynucuje databáze', () => {
  const s = sql();
  expect(s).toContain("auth.jwt() ->> 'aal'");
  expect(s).toContain("raise exception 'no_proxy'");
  expect(s).toContain("raise exception 'proxy_granted'");
  expect(s).toContain('drop function if exists public.cast_vote(uuid, jsonb);');
  expect(s).toContain('grant execute on function public.cast_vote(uuid, jsonb, uuid) to authenticated');
  // Účast i hlas se po rozdělení zapisují na hlasujícího (zmocnitele), ne na odesílatele.
  expect(s).toContain('values (p_question_id, v_voter)');
  expect(s).toContain('revoke all on public.voting_proxies from anon, authenticated');
});

test('nové endpointy nejsou veřejné', async ({ request }) => {
  for (const url of ['/api/admin/processing', '/api/admin/voting/sessions/00000000-0000-0000-0000-000000000000/proxies']) {
    // 404 jen dokud není nasazený nový build.
    expect([401, 404], url).toContain((await request.get(url)).status());
  }
  expect([401, 404, 405]).toContain((await request.post('/api/members/avatar')).status());
});
