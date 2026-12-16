import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { canCertificate, canTransfer, parseExtras, questionsOpen } from '../../lib/event-extras';
import { offlineCheckIn, type OfflineStore } from '../../lib/offline-checkin';

const future = new Date(Date.now() + 86_400_000).toISOString();
const ticket = { status: 'confirmed', checked_in_at: null as string | null, event: { starts_at: future, registration_rules: {} } };

test('doplňky akce jsou ve výchozím stavu vypnuté', () => {
  const extras = parseExtras(null);
  expect(questionsOpen(extras, future)).toBe(false);
  expect(canTransfer(ticket, extras)).toBe(false);
  expect(canCertificate({ status: 'confirmed', checked_in_at: future }, extras)).toBe(false);
});

test('předání a potvrzení o účasti mají podmínky', () => {
  const on = { transfer_enabled: true, certificate_enabled: true };
  expect(canTransfer(ticket, on)).toBe(true);
  expect(canTransfer({ ...ticket, checked_in_at: future }, on)).toBe(false);
  expect(canTransfer({ ...ticket, event: { starts_at: future, registration_rules: { require_photo_consent: true } } }, on)).toBe(false);
  expect(canCertificate(ticket, on)).toBe(false);
});

test('offline čtečka neodbaví stejnou vstupenku dvakrát', () => {
  const row = { id: 'a', full_name: 'Test', status: 'confirmed' as const, variable_symbol: null, custom_answers: {}, checked_in_at: null, token_hash: 'h' };
  const store: OfflineStore = { savedAt: new Date().toISOString(), rows: [row], queue: [] };
  const first = offlineCheckIn(store, { hash: 'h' });
  expect(first.result).toBe('ok');
  expect(first.store.queue).toHaveLength(1);
  expect(offlineCheckIn(first.store, { id: 'a' }).result).toBe('already');
  expect(offlineCheckIn(store, { hash: 'x' }).result).toBe('invalid');
});

test('migrace 028 má RLS a dotazy nejsou čitelné klientem', () => {
  const sql = readFileSync(path.join(process.cwd(), 'supabase/migrations/028_event_extras.sql'), 'utf8');
  expect(sql.match(/enable row level security/g)).toHaveLength(2);
  expect(sql).toContain('revoke all on public.event_questions from anon, authenticated');
});

test('správa doplňků vyžaduje přihlášení', async ({ request }) => {
  const res = await request.get('/api/admin/events/00000000-0000-0000-0000-000000000000/extras');
  // 404 jen dokud není nasazený nový build.
  expect([401, 404]).toContain(res.status());
});
