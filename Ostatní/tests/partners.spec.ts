import { test, expect } from '@playwright/test';
import { contractExpiring, followupDue, groupByTier, isValidIco, normalizeIco, type PublicPartner } from '../../lib/partners';

/** Modul Partneři & CRM (migrace 017): admin API a cron bez tokenu → 401, čisté funkce. */

const UUID = '00000000-0000-0000-0000-000000000000';

test.describe('Admin API partnerů bez tokenu → 401', () => {
  const endpoints: Array<{ method: 'get' | 'post' | 'patch' | 'delete'; path: string }> = [
    { method: 'get', path: '/api/admin/partners' },
    { method: 'post', path: '/api/admin/partners' },
    { method: 'get', path: `/api/admin/partners/${UUID}` },
    { method: 'patch', path: `/api/admin/partners/${UUID}` },
    { method: 'delete', path: `/api/admin/partners/${UUID}` },
    { method: 'post', path: `/api/admin/partners/${UUID}/contacts` },
    { method: 'post', path: `/api/admin/partners/${UUID}/interactions` },
    { method: 'post', path: `/api/admin/partners/${UUID}/contracts` },
    { method: 'patch', path: `/api/admin/partners/contacts/${UUID}` },
    { method: 'delete', path: `/api/admin/partners/interactions/${UUID}` },
    { method: 'get', path: `/api/admin/partners/contracts/${UUID}/file` },
    { method: 'get', path: '/api/admin/partners/page' },
    { method: 'get', path: '/api/admin/partners/owners' },
    { method: 'get', path: '/api/admin/partners/ares?ico=60460709' },
    { method: 'post', path: '/api/cron/partners' },
  ];
  for (const { method, path } of endpoints) {
    test(`${method.toUpperCase()} ${path}`, async ({ request }) => {
      const res = await request[method](path, method === 'get' || method === 'delete' ? {} : { data: {} });
      expect(res.status()).toBe(401);
    });
  }
});

test.describe('Partneři: logika', () => {
  test('kontrolní součet IČO', () => {
    expect(isValidIco('60460709')).toBe(true); // ČZU
    expect(isValidIco('60460708')).toBe(false);
    expect(isValidIco('1234567')).toBe(false);
    expect(normalizeIco(' 2 5596641 ')).toBe('25596641');
  });

  test('konec smlouvy a follow-up', () => {
    expect(contractExpiring({ ends_on: '2027-01-10', renewal_notice_days: 30 }, '2026-12-15')).toBe(true);
    expect(contractExpiring({ ends_on: '2027-06-10', renewal_notice_days: 30 }, '2026-12-15')).toBe(false);
    expect(contractExpiring({ ends_on: null, renewal_notice_days: 30 }, '2026-12-15')).toBe(false);
    expect(followupDue({ next_followup_on: '2026-12-15' }, '2026-12-15')).toBe(true);
    expect(followupDue({ next_followup_on: '2026-12-16' }, '2026-12-15')).toBe(false);
  });

  test('řazení úrovní na webu', () => {
    const p = (id: string, tier: PublicPartner['tier']): PublicPartner => ({ id, name: id, tier, logo_url: null, url: null, text_cs: '', text_en: '' });
    expect(groupByTier([p('m', 'media'), p('g', 'general'), p('s', 'silver')]).map((g) => g.tier)).toEqual(['general', 'silver', 'media']);
  });
});
