import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { breakEven, buildSepaXml, parseBankEmail, parseCzAccount, parseStatement, semesterOf, toIban, withoutReversed } from '../../lib/finance';
import { buildZip } from '../../lib/zip';
import { expectNotPublic } from './not-public';

test('české účty a IBAN', () => {
  expect(parseCzAccount('19-2000145399/0800')).toEqual({ prefix: '19', number: '2000145399', bank: '0800' });
  expect(parseCzAccount('2000145398/0800')).toBeNull();
  expect(toIban('19-2000145399/0800')).toBe('CZ6508000000192000145399');
  expect(toIban('CZ65 0800 0000 1920 0014 5399')).toBe('CZ6508000000192000145399');
  expect(toIban('CZ0000000000000000000000')).toBeNull();
});

test('výpisy CSV a MT940 i bankovní e-mail', () => {
  const csv = '"ID pohybu";"Datum";"Objem";"Protiúčet";"Kód banky";"VS"\n"123";"5.3.2027";"-1 250,50";"2000145399";"0800";"0012345"';
  expect(parseStatement('csv', csv)).toMatchObject([{ date: '2027-03-05', amount: -1250.5, vs: '12345', account: '2000145399/0800', externalId: '123' }]);
  expect(parseStatement('mt940', ':61:2703050305C250,00NTRF\n:86:Platba VS:777\n')).toMatchObject([{ date: '2027-03-05', amount: 250, vs: '777' }]);
  expect(parseBankEmail('Příchozí platba\nČástka: 350,00 CZK\nVS: 7001', '2027-01-02T10:00:00Z', 'a@b')).toMatchObject({ amount: 350, vs: '7001', date: '2027-01-02' });
  expect(parseBankEmail('Novinky z banky', '2027-01-02T10:00:00Z', 'x')).toBeNull();
});

test('SEPA, ZIP, bod zvratu, semestr a storna', () => {
  const xml = buildSepaXml({ name: 'Pupen & spol.', iban: 'CZ6508000000192000145399' }, [{ id: 'a-b', name: '<Jan>', iban: 'CZ6508000000192000145399', amount: 10.5, vs: '5', note: 'x' }], new Date('2027-01-01T00:00:00Z'));
  expect(xml).toContain('<CtrlSum>10.50</CtrlSum>');
  expect(xml).toContain('Pupen &#38; spol.');
  expect(xml).not.toContain('<Jan>');
  const zip = buildZip([{ name: 'a.txt', data: Buffer.from('ahoj') }]);
  expect(zip.subarray(0, 4).toString('hex')).toBe('504b0304');
  expect(zip.readUInt16LE(zip.length - 12)).toBe(1);
  expect(breakEven(3500, 150, 50)).toBe(35);
  expect(breakEven(100, 50, 50)).toBeNull();
  expect(semesterOf('2027-01-15')).toBe('ZS 2026/27');
  expect(semesterOf('2027-04-01')).toBe('LS 2027');
  expect(withoutReversed([{ id: '1', storno_of: null }, { id: '2', storno_of: '1' }, { id: '3', storno_of: null }]).map((t) => t.id)).toEqual(['3']);
});

test('migrace 034: skrytý modul, neměnné doklady a žádná veřejná práva', () => {
  const s = readFileSync(path.join(process.cwd(), 'supabase/migrations/034_finance.sql'), 'utf8');
  expect(s).toContain("values ('finance', 'hidden')");
  expect(s).toContain("raise exception 'archived_record'");
  expect(s).toContain("raise exception 'period_locked'");
  expect(s).toContain("execute format('revoke all on public.%I from anon, authenticated', t)");
});

test('finance nejsou veřejné', async ({ page, request }) => {
  const res = await page.goto('/cs/sbirky');
  expectNotPublic(res?.status(), page.url(), '/cs/sbirky');
  // 404 jen dokud není nasazený nový build.
  for (const url of ['/api/admin/finance', '/api/admin/finance/export?type=csv&period=2027', '/api/finance/reimbursements']) expect([401, 404], url).toContain((await request.get(url)).status());
  expect([401, 404]).toContain((await request.post('/api/cron/finance')).status());
});
