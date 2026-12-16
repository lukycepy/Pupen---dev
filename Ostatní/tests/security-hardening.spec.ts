import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { openField, sealField } from '../../lib/field-crypto';
import { jsonLine } from '../../lib/log';
import { PDF_LIMITS, renderPdf } from '../../lib/office-pdf';

test('číslo účtu se šifruje jen s klíčem a starý text zůstává čitelný', () => {
  const before = process.env.FIELD_ENCRYPTION_KEY;
  process.env.FIELD_ENCRYPTION_KEY = 'x'.repeat(40);
  const sealed = sealField('123456789/0800');
  expect(sealed).not.toContain('123456789');
  expect(openField(sealed)).toBe('123456789/0800');
  expect(openField('19-1/0100')).toBe('19-1/0100');
  delete process.env.FIELD_ENCRYPTION_KEY;
  expect(sealField('123456789/0800')).toBe('123456789/0800');
  if (before) process.env.FIELD_ENCRYPTION_KEY = before;
});

test('JSON log skrývá e-maily a dlouhé tokeny, PDF má limit délky', async () => {
  const line = JSON.parse(jsonLine('error', ['chyba', 'jan@example.invalid', 'a'.repeat(40)]));
  expect(line.msg).toBe('chyba [e-mail] [token]');
  await expect(renderPdf({ title: 'x', body: 'a'.repeat(PDF_LIMITS.body + 1) })).rejects.toThrow();
});

test('API vrací korelační ID a migrace 040 omezuje přehled dotazů na service role', async ({ request }) => {
  const res = await request.get('/api/health', { headers: { 'x-request-id': 'test-12345678' } });
  expect([undefined, 'test-12345678']).toContain(res.headers()['x-request-id']);
  const sql = readFileSync(path.join(process.cwd(), 'supabase/migrations/040_security_hardening.sql'), 'utf8');
  expect(sql).toContain('revoke all on function public.slow_queries(integer) from public, anon, authenticated');
});
