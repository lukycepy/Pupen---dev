import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { parseBulkUsers } from '../../lib/bulk-users';
import { normalizeNotify, normalizeSocials } from '../../lib/profile-prefs';
import { displayName, isNamePart, isRealName } from '../../lib/real-name';

test('skutečné jméno: odmítne pomlčky, prázdno a jedno slovo', () => {
  for (const bad of ['', '-', '—', '– –', 'Jan', 'J. -', '12 34', 'Jan -']) expect(isRealName(bad), bad).toBe(false);
  for (const ok of ['Jan Novák', 'Anna Nováková-Svobodová', 'Ondřej Černý', "Seán O'Brien", 'Petr de la Cruz']) expect(isRealName(ok), ok).toBe(true);
  expect(isNamePart('-')).toBe(false);
  expect(isNamePart('Ka')).toBe(true);
});

test('zobrazované jméno nikdy není pomlčka', () => {
  expect(displayName({ full_name: '-', username: null, email: 'jan.novak@czu.cz' })).toBe('jan.novak');
  expect(displayName({ full_name: '', username: 'honza', email: null })).toBe('honza');
  expect(displayName({ full_name: 'Jan Novák' })).toBe('Jan Novák');
});

test('předvolby profilu: neplatné odkazy zmizí, upozornění jsou ve výchozím stavu vypnutá', () => {
  expect(normalizeSocials({ instagram: 'javascript:alert(1)', web: 'https://pupen.org' })).toEqual({ instagram: '', facebook: '', linkedin: '', web: 'https://pupen.org' });
  expect(normalizeNotify(null)).toEqual({ events: false, news: false, reports: false });
  expect(normalizeNotify({ events: true, news: 'yes' })).toEqual({ events: true, news: false, reports: false });
});

test('migrace přihlášky a profilu jsou idempotentní a zapínají RLS / privátní bucket', () => {
  const a = readFileSync(path.join(process.cwd(), 'supabase/migrations/056_application_membership_signature.sql'), 'utf8');
  expect(a).toContain('add column if not exists membership_type');
  expect(a).toContain("'application-signatures', 'application-signatures', false");
  expect(a).toContain('enable row level security');
  const b = readFileSync(path.join(process.cwd(), 'supabase/migrations/057_profile_preferences.sql'), 'utf8');
  expect(b).toContain('add column if not exists notify_prefs');
});

test('nová API nejsou veřejná', async ({ request }) => {
  for (const url of ['/api/members/preferences', '/api/members/avatar', '/api/admin/community/signature?id=00000000-0000-4000-8000-000000000000']) expect([401, 403, 404], url).toContain((await request.get(url)).status());
  expect([401, 403, 404]).toContain((await request.patch('/api/members/preferences', { data: {} })).status());
  expect([401, 403, 404]).toContain((await request.patch('/api/admin/members/00000000-0000-4000-8000-000000000000/identity', { data: {} })).status());
  // Přihláška bez podpisu a se jménem „-“ nikdy neprojde.
  const r = await request.post('/api/public/application', { data: { first_name: '-', last_name: '-', email: 'a@b.cz', membership_type: 'external', study_program: '', faculty: '', motivation: '', phone: '', university_email: '', signature: '', bylaws_consent: true, lang: 'cs', gdpr_consent: true } });
  expect([400, 404, 429]).toContain(r.status());
});

test('hromadné přidání: rozbor seznamu hlídá e-mail, skutečné jméno a duplicity', async ({ request }) => {
  const rows = parseBulkUsers('e-mail;jméno\njan@czu.cz;Jan Novák\nEva Svobodová <eva@example.org>\nbad;Karel Dvořák\npetr@x.cz;-\njan@czu.cz;Jan Novák');
  expect(rows.map((r) => r.error)).toEqual([null, null, 'email', 'name', 'duplicate']);
  expect([401, 403, 404]).toContain((await request.post('/api/admin/users/bulk', { data: {} })).status());
});
