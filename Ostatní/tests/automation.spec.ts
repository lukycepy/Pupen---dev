import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { AUTOMATIONS, jobOn, monthDay, watchableUrl } from '../../lib/automation';
import { docxToMarkdown } from '../../lib/docx';
import { buildZip } from '../../lib/zip';

test('vše je ve výchozím stavu vypnuté a hlídají se jen stránky ČZU', () => {
  for (const key of AUTOMATIONS) expect(jobOn({ jobs: {}, rules: [] }, key), key).toBe(false);
  expect(watchableUrl('https://www.af.czu.cz/harmonogram.pdf')).toBe(true);
  for (const url of ['http://czu.cz/', 'https://czu.cz.evil.example/', 'https://127.0.0.1/', 'https://czu.cz:8443/', 'https://user@czu.cz/']) expect(watchableUrl(url), url).toBe(false);
  expect(monthDay('13-40', '10-01')).toBe('10-01');
});

test('docx se převede na Markdown', () => {
  const p = (text: string, props = '', run = '') => `<w:p ${''}><w:pPr>${props}</w:pPr><w:r><w:rPr>${run}</w:rPr><w:t>${text}</w:t></w:r></w:p>`;
  const xml = `<w:document><w:body>${p('Nadpis', '<w:pStyle w:val="Heading1"/>')}${p('A &amp; B', '', '<w:b/>')}${p('jedna', '<w:numPr></w:numPr>')}${p('dvě', '<w:numPr></w:numPr>')}</w:body></w:document>`;
  expect(docxToMarkdown(buildZip([{ name: 'word/document.xml', data: Buffer.from(xml) }]))).toBe('## Nadpis\n\n**A & B**\n\n- jedna\n- dvě');
  expect(docxToMarkdown(Buffer.from('není zip'))).toBeNull();
});

test('migrace 039 a ochrana endpointů', async ({ request }) => {
  const sql = readFileSync(path.join(process.cwd(), 'supabase/migrations/039_automation.sql'), 'utf8');
  expect(sql).toContain("values ('automation', 'hidden')");
  expect([401, 404]).toContain((await request.get('/api/admin/automation')).status());
  for (const url of ['/api/admin/automation', '/api/admin/automation/docx', '/api/cron/automation']) expect([401, 404], url).toContain((await request.post(url)).status());
  expect([401, 404]).toContain((await request.get('/api/members/birthday')).status());
});
