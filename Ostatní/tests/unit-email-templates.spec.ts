import { test, expect } from '@playwright/test';
import { listEmailTemplates, renderEmailTemplate } from '@/lib/email/templates';
import { emailHtmlToText } from '@/lib/email/plain-text';
import { buildCsv, CSV_BOM } from '@/lib/csv';

test('billing_invoice_sent escapes HTML in variables', async () => {
  const out = renderEmailTemplate('billing_invoice_sent', {
    toEmail: 'test@example.com',
    buyerName: '<img src=x onerror=alert(1)>',
    invoiceNumber: 'FA-2026-0001',
    vs: '20260001',
    total: '1000',
    currency: 'CZK',
    dueDate: '2026-05-23',
    pdfUrl: 'https://example.com/file.pdf',
    lang: 'cs',
  });

  expect(out.subject).toContain('Pupen');
  expect(out.html).toContain('&lt;img');
  // Layout obsahuje logo (<img src=".../logo.png">) – injektovaný tag ale projít nesmí.
  expect(out.html).not.toContain('<img src=x');
  expect(out.html).not.toContain('onerror=alert');
});

test('invoice_paid escapes script tags in variables', async () => {
  const out = renderEmailTemplate('invoice_paid', {
    toEmail: 'test@example.com',
    buyerName: '<script>alert(1)</script>',
    invoiceNumber: 'FA-2026-0001',
    vs: '20260001',
    total: '1000',
    currency: 'CZK',
    lang: 'cs',
  });

  expect(out.html).toContain('&lt;script&gt;');
  expect(out.html).not.toContain('<script>');
});


test('all templates render without inline <svg> and with a text/plain part', async () => {
  for (const def of listEmailTemplates()) {
    const out = renderEmailTemplate(def.key, { lang: 'cs', firstName: 'Lukáš', email: 'a@example.com', toEmail: 'a@example.com', html: '<p>Ahoj</p>' });
    expect(out.html, def.key).not.toMatch(/<svg/i);
    expect(out.html, def.key).not.toContain('${');
    expect(out.text.length, def.key).toBeGreaterThan(30);
  }
});

test('password_reset text part contains the reset link once', async () => {
  const resetUrl = 'https://api.example.com/auth/v1/verify?token=t&type=recovery&redirect_to=https://pupen.org/cs/reset-password';
  const out = renderEmailTemplate('password_reset', { email: 'a@example.com', resetUrl, lang: 'cs' });
  expect(out.text).toContain('Obnova hesla');
  expect(out.text.split(resetUrl).length - 1).toBe(1);
  expect(emailHtmlToText('<table><tr><td class="em-kv-label">Jméno</td><td>Lukáš Čepelák</td></tr></table>')).toContain('Jméno: Lukáš Čepelák');
});

test('buildCsv produces Excel-friendly UTF-8 CSV', async () => {
  const csv = buildCsv([
    ['Jméno', 'Poznámka'],
    ['Lukáš Čepelák', 'a;b "c"'],
    ['=1+1', '-5'],
  ]);
  expect(csv.startsWith(CSV_BOM)).toBe(true);
  expect(csv).not.toContain('sep=');
  expect(csv).toContain('"Lukáš Čepelák";"a;b ""c"""');
  expect(csv).toContain(`"'=1+1";"-5"`);
});

test('buildCsv keeps error_logs columns aligned (commas, newlines, stack traces)', async () => {
  const csv = buildCsv([
    ['Zpráva', 'Stack', 'URL'],
    ['TypeError: a, b; c', 'Error: x\n    at f (app.js:1:2)\r\n    at g', 'https://x.cz/a?b=1,2'],
  ]);
  const lines = csv.replace(CSV_BOM, '').split('\r\n').filter(Boolean);
  expect(lines).toHaveLength(2);
  expect(lines[1]).toBe('"TypeError: a, b; c";"Error: x\n    at f (app.js:1:2)\n    at g";"https://x.cz/a?b=1,2"');
});

test('email layout is Outlook-safe: fixed tables, wrapping cells, 600px container', async () => {
  const out = renderEmailTemplate('password_reset', { email: 'velmi.dlouhy.email@example.com', resetUrl: 'https://x.cz/' + 'a'.repeat(200), lang: 'cs' });
  expect(out.html).toContain('max-width:600px');
  expect(out.html).not.toMatch(/<table\b(?![^>]*table-layout)[^>]*>/i);
  expect(out.html).not.toMatch(/<td\b(?![^>]*overflow-wrap)[^>]*>/i);
});
