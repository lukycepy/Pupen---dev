import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import cs from '../../dictionaries/cs.json';

/** MEM-035: žádost o ukončení členství. */
test.describe('Žádost o ukončení členství', () => {
  test('migrace jen přidává sloupce, bez automatické změny stavu', () => {
    const sql = readFileSync('supabase/migrations/027_membership_end_request.sql', 'utf8');
    expect(sql).toContain('membership_end_requested_at');
    expect(sql).not.toMatch(/membership_status\s*=/);
  });
  test('API drží guard a neměnní stav členství', () => {
    const src = readFileSync('app/api/members/end-request/route.ts', 'utf8');
    expect(src).toContain('requireUser');
    expect(src).not.toContain('membership_status:');
    expect(src).not.toContain('is_member:');
  });
  test('checklist odchodu má v češtině položky', () => {
    expect(cs.admin.members.registry.offboardingItems.length).toBeGreaterThanOrEqual(4);
  });
  test('bez přihlášení → 401 (nebo 404 před nasazením)', async ({ request }) => {
    expect([401, 404]).toContain((await request.post('/api/members/end-request', { data: {} })).status());
    expect([401, 404]).toContain((await request.delete('/api/members/end-request')).status());
  });
});
