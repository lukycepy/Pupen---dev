import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { fillTemplate, linkedInUrl, parseBlocks, placeholders } from '../../lib/office';
import { renderBadges, renderFlyers, renderPdf } from '../../lib/office-pdf';
import { expectNotPublic } from './not-public';

test('proměnné, značení šablon a odkaz na LinkedIn', () => {
  expect(placeholders('{{jmeno}} a {{ akce }} a {{jmeno}}')).toEqual(['jmeno', 'akce']);
  expect(fillTemplate('{{jmeno}}: {{castka}}', { jmeno: 'Jana' })).toBe('Jana: ______________');
  expect(parseBlocks('# A\n[ ] b\n| c | d |\n| e | f |\n___ g\n___ h\n______ volná linka').map((b) => b.type)).toEqual(['heading', 'check', 'table', 'sign', 'text']);
  expect(linkedInUrl({ title: 'Certifikát', number: 'PUP-2026-001', created_at: '2026-12-16T10:00:00Z' }, 'https://pupen.org/x')).toContain('certId=PUP-2026-001');
});

test('PDF s českou diakritikou, tabulkou, grafem, QR, jmenovkami a letáčky', async () => {
  const pdfs = [
    await renderPdf({ title: 'Potvrzení – Žluťoučký kůň', body: '# Nadpis\n[ ] souhlas\n| Položka | Ks |\n| Stůl | 2 |\n___ podpis\n' + 'Dlouhý odstavec. '.repeat(600), number: 'PUP-2026-001', verifyUrl: 'https://pupen.org/cs/overeni/AB', verifyLabel: 'Ověření:', chart: [{ title: 'Akce', rows: [['1/2026', 3]] }] }),
    await renderBadges(Array.from({ length: 9 }, (_, i) => ({ name: `Účastník ${i}`, role: 'host' })), 'Pupen'),
    await renderFlyers('Hlasuj', 'Naskenuj QR', 'https://pupen.org'),
  ];
  for (const pdf of pdfs) expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
});

test('migrace 036: skrytý modul, číslování a výchozí šablony', () => {
  const sql = readFileSync(path.join(process.cwd(), 'supabase/migrations/036_office.sql'), 'utf8');
  expect(sql).toContain("values ('office', 'hidden')");
  expect(sql).toContain('doc_next_number');
  for (const key of ['confirmation', 'certificate', 'power_of_attorney', 'donation', 'thank_you']) expect(sql).toContain(`('${key}'`);
});

test('skrytý modul dokumentů není veřejný', async ({ page, request }) => {
  const res = await page.goto('/cs/grafika');
  expectNotPublic(res?.status(), page.url(), '/cs/grafika');
  for (const url of ['/api/admin/office', '/api/admin/office/file', '/api/office/my']) expect([401, 404], url).toContain((await request.get(url)).status());
  for (const url of ['/api/admin/office', '/api/admin/office/pdf', '/api/admin/office/upload', '/api/cron/office']) expect([401, 404], url).toContain((await request.post(url)).status());
  expect((await request.get(`/api/office/download?token=${'0'.repeat(48)}`)).status()).toBe(404);
});
