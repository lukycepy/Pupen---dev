import { test, expect } from '@playwright/test';
import { BYLAWS_VERSION, effectiveStatus, normalizeSkills, pauseActive, toMemberProfile } from '../../lib/members';
import { csvCell } from '../../lib/members-admin-server';
import { buildVcards, vcardEscape } from '../../lib/vcard';

/** MEM-002/005/013/036/037/038/043/047/051/052/053/054, SEC-029: čisté funkce a zabezpečení API. */

test.describe('Evidence členů (čisté funkce)', () => {
  test('stav členství se u starších záznamů odvodí z is_member', () => {
    expect(effectiveStatus({ membership_status: null, is_member: true })).toBe('member');
    expect(effectiveStatus({ membership_status: null, is_member: false })).toBe('applicant');
    expect(effectiveStatus({ membership_status: 'alumni', is_member: false })).toBe('alumni');
    expect(effectiveStatus({ membership_status: 'nesmysl', is_member: true })).toBe('member');
  });

  test('dovednosti: unikátní, oříznuté, max 20', () => {
    expect(normalizeSkills('focení, Photoshop ,  focení;; první   pomoc')).toEqual(['focení', 'Photoshop', 'první pomoc']);
    expect(normalizeSkills(Array.from({ length: 30 }, (_, i) => `s${i}`))).toHaveLength(20);
    expect(normalizeSkills(['x'.repeat(100)])[0]).toHaveLength(40);
    expect(normalizeSkills(null)).toEqual([]);
  });

  test('pozastavení členství (MEM-043)', () => {
    expect(pauseActive({ membership_status: 'paused', paused_until: null }, '2026-12-15')).toBe(true);
    expect(pauseActive({ membership_status: 'paused', paused_until: '2027-02-01' }, '2026-12-15')).toBe(true);
    expect(pauseActive({ membership_status: 'paused', paused_until: '2026-12-01' }, '2026-12-15')).toBe(false);
    expect(pauseActive({ membership_status: 'member' }, '2026-12-15')).toBe(false);
  });

  test('toMemberProfile načte nová pole a neplatné zahodí', () => {
    const p = toMemberProfile({ is_member: true, faculty: 'FŽP', tshirt_size: 'XXXL', skills: ['a', 'a', 'b'], membership_status: 'paused', paused_until: '2027-01-01' });
    expect(p.faculty).toBe('FŽP');
    expect(p.tshirt_size).toBeNull();
    expect(p.skills).toEqual(['a', 'b']);
    expect(p.membership_status).toBe('paused');
    expect(BYLAWS_VERSION).toMatch(/^\d{4}-\d{2}$/);
  });

  test('vCard: escapování a pole (MEM-047)', () => {
    expect(vcardEscape('a,b;c\\d\ne')).toBe('a\\,b\;c\\\\d\\ne');
    const v = buildVcards([{ full_name: 'Jan Novák', member_position: 'Předseda', email: 'jan@pupen.org', phone: '+420 123 456 789' }, { full_name: 'Eva', member_position: 'PR', email: null, phone: null }]);
    expect(v.match(/BEGIN:VCARD/g)).toHaveLength(2);
    expect(v).toContain('N:Novák;Jan;;;');
    expect(v).toContain('TITLE:Předseda');
    expect(v).toContain('TEL;TYPE=CELL:+420123456789');
    expect(v).not.toContain('EMAIL;TYPE=INTERNET:null');
    expect(v).toContain('\r\n');
  });

  test('CSV buňka chrání proti formula injection', () => {
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell(null)).toBe('""');
    expect(csvCell(true)).toBe('"ano"');
  });
});

test.describe('API bez přihlášení', () => {
  const id = '00000000-0000-4000-8000-000000000000';
  test('admin endpointy evidence → 401', async ({ request }) => {
    expect((await request.get('/api/admin/members/registry')).status()).toBe(401);
    expect((await request.get('/api/admin/members/export')).status()).toBe(401);
    expect((await request.post('/api/admin/members/bulk', { data: { ids: [id], status: 'alumni' } })).status()).toBe(401);
    expect((await request.get(`/api/admin/members/${id}/details`)).status()).toBe(401);
    expect((await request.patch(`/api/admin/members/${id}/details`, { data: { note: 'x' } })).status()).toBe(401);
    expect((await request.post(`/api/admin/members/${id}/history`, { data: { position: 'PR', start_date: '2025-01-01', end_date: null } })).status()).toBe(401);
  });

  test('členské endpointy → 401', async ({ request }) => {
    expect((await request.post('/api/members/consent', { data: { document_type: 'bylaws', version: BYLAWS_VERSION } })).status()).toBe(401);
    expect((await request.get('/api/members/committee')).status()).toBe(401);
  });
});
