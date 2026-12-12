import { BRAND, BrandDocument, MARGIN, ORG, documentCode, drawRoundedRect, drawSafeText } from '@/lib/pdf/brandLayout';
import { formatDatePrague } from '@/lib/time/prague';
import { type BillingInvoiceItemRowLike, type BillingInvoiceRowLike } from '@/lib/billing/invoices';
import { buildAssociationSpd, renderQrPng } from '@/lib/payments/qr';

export const BILLING_INVOICE_PDF_BUCKET = 'billing_invoices';

type BillingInvoicePdfRow = BillingInvoiceRowLike & {
  issueDate?: string | null;
  dueDate?: string | null;
  buyerName?: string | null;
  buyerEmail?: string | null;
  buyerAddress?: string | null;
};

interface BillingInvoicePdfInput {
  invoice: BillingInvoicePdfRow | null;
  items: BillingInvoiceItemRowLike[];
}

function cleanText(input: unknown, fallback = '-') {
  const s = String(input ?? '').replace(/\u0000/g, '').trim();
  if (!s) return fallback;
  return s.replace(/\s+/g, ' ').trim();
}

function formatMoney(value: unknown, currency: string) {
  const v = typeof value === 'number' ? value : Number(value || 0);
  try {
    return new Intl.NumberFormat('cs-CZ', { style: 'currency', currency: currency || 'CZK', maximumFractionDigits: 2 }).format(v || 0);
  } catch {
    return `${v || 0} ${currency || 'CZK'}`;
  }
}

function labelType(type: unknown) {
  const t = String(type || '').trim().toLowerCase();
  if (t === 'deposit') return 'Zálohová faktura';
  if (t === 'credit_note') return 'Dobropis';
  return 'Faktura';
}

function parseYear(invoice: BillingInvoicePdfRow | null) {
  const num = String(invoice?.number || '').trim();
  const m = num.match(/-(\d{4})-/);
  if (m?.[1]) return m[1];
  const issue = String(invoice?.issue_date || invoice?.issueDate || '').trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(issue)) return issue.slice(0, 4);
  return String(new Date().getFullYear());
}

function sanitizeFileBase(input: string) {
  return String(input || '')
    .trim()
    .replace(/[^\w.-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 120);
}

export function buildBillingInvoicePdfStoragePath(invoice: BillingInvoicePdfRow | null) {
  const base = sanitizeFileBase(String(invoice?.number || invoice?.id || 'invoice'));
  const year = parseYear(invoice);
  return `${year}/${base || 'invoice'}.pdf`;
}

export async function buildBillingInvoicePdfBytes(input: BillingInvoicePdfInput) {
  const invoice = input.invoice || {};
  const items = Array.isArray(input.items) ? input.items : [];
  const number = cleanText(invoice?.number, '—');
  const typeLabel = labelType(invoice?.type);
  const b = await BrandDocument.create({ title: `${typeLabel} ${number}` });

  const issue = invoice?.issue_date || invoice?.issueDate || null;
  const due = invoice?.due_date || invoice?.dueDate || null;
  const currency = cleanText(invoice?.currency, 'CZK');
  const toNum = (value: unknown) => (typeof value === 'number' ? value : Number(value || 0));
  const fmtNum = (value: unknown) => {
    try {
      return new Intl.NumberFormat('cs-CZ', { minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(toNum(value) || 0);
    } catch {
      return String(toNum(value) || 0);
    }
  };
  const buyerName = cleanText(invoice?.buyer_name ?? invoice?.buyerName, '—');
  const buyerEmail = cleanText(invoice?.buyer_email ?? invoice?.buyerEmail, '');
  const buyerAddress = String(invoice?.buyer_address ?? invoice?.buyerAddress ?? '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .join(', ');
  const ico = cleanText(invoice?.ico, '');
  const dic = cleanText(invoice?.dic, '');
  const note = String(invoice?.note || '').replace(/\s+/g, ' ').trim();
  const vsRaw = cleanText(invoice?.vs, '');

  b.title({ eyebrow: typeLabel, title: `${typeLabel} č. ${number}`, subtitle: `Dodavatel: ${ORG.name}, ${ORG.address}, IČO ${ORG.ico}` });
  b.metaBox(
    [
      { label: 'Číslo dokladu', value: number },
      { label: 'Datum vystavení', value: issue ? formatDatePrague(issue, 'cs') : '—' },
      { label: 'Splatnost', value: due ? formatDatePrague(due, 'cs') : '—' },
      { label: 'Odběratel', value: buyerName },
      { label: 'Variabilní symbol', value: vsRaw || '—' },
      { label: 'Měna', value: currency },
    ],
    3,
  );

  b.section('Odběratel');
  b.keyValues(
    [
      { label: 'Název / jméno', value: buyerName },
      { label: 'Adresa', value: buyerAddress },
      { label: 'E-mail', value: buyerEmail },
      { label: 'IČO', value: ico },
      { label: 'DIČ', value: dic },
    ].filter((r) => r.value),
  );

  b.section('Položky', `${items.length} ${items.length === 1 ? 'položka' : 'položek'}`);
  b.table(
    [
      { header: '#', width: 0.4 },
      { header: 'Popis', width: 3.4, bold: true },
      { header: 'Ks', width: 0.6, align: 'right' },
      { header: 'Cena / ks', width: 1.2, align: 'right' },
      { header: 'Celkem', width: 1.2, align: 'right' },
    ],
    items.map((it, i) => [
      cleanText(it.position, String(i + 1)),
      cleanText(it.title, 'Položka'),
      fmtNum(it.quantity),
      formatMoney(toNum(it.unit_price), currency),
      formatMoney(toNum(it.total), currency),
    ]),
    { emptyTitle: 'Doklad neobsahuje žádné položky' },
  );

  // Souhrn k úhradě
  b.ensure(44);
  const sumW = 230;
  drawRoundedRect(b.page, { x: MARGIN + b.contentWidth - sumW, y: b.y - 36, width: sumW, height: 36, radius: 8, color: BRAND.greenSoft });
  drawSafeText(b.page, b.fontBold, 'CELKEM K ÚHRADĚ', { x: MARGIN + b.contentWidth - sumW + 14, y: b.y - 22, size: 8, color: BRAND.greenDark });
  drawSafeText(b.page, b.fontBold, formatMoney(invoice?.total, currency), { x: MARGIN + b.contentWidth - sumW, y: b.y - 23, size: 13, color: BRAND.ink, align: 'right', width: sumW - 14 });
  b.y -= 52;

  if (note) {
    b.section('Poznámka');
    b.paragraph(note, { size: 9.5 });
    b.gap(6);
  }

  // Platební údaje + QR platba (SPD 1.0) – jen u faktur/záloh k úhradě v CZK, ne u dobropisů.
  const invType = String(invoice?.type || '').toLowerCase();
  const toPay = Math.max(0, toNum(invoice?.total) - toNum(invoice?.paid_amount));
  if (invType !== 'credit_note' && currency.toUpperCase() === 'CZK' && toPay > 0) {
    try {
      const spd = await buildAssociationSpd({ amount: toPay, vs: vsRaw, message: `Faktura ${cleanText(invoice?.number, '')}`.trim(), dueDate: due || null, currency: 'CZK' });
      const boxH = 124;
      b.ensure(boxH + 10);
      const top = b.y;
      drawRoundedRect(b.page, { x: MARGIN, y: top - boxH, width: b.contentWidth, height: boxH, radius: 12, color: BRAND.greenTint, borderColor: BRAND.greenSoft });
      drawSafeText(b.page, b.fontBold, 'PLATEBNÍ ÚDAJE', { x: MARGIN + 16, y: top - 22, size: 8, color: BRAND.greenDark });
      let ly = top - 42;
      const line = (t: string, bold = false, size = 10) => {
        drawSafeText(b.page, bold ? b.fontBold : b.font, t, { x: MARGIN + 16, y: ly, size, color: BRAND.ink });
        ly -= 16;
      };
      if (spd.ok) {
        const acc = spd.settings.czechAccount || spd.settings.bankAccount;
        if (acc) line(`Účet: ${acc}`, true);
        if (spd.settings.ibanFormatted) line(`IBAN: ${spd.settings.ibanFormatted}`, false, 9);
      }
      if (vsRaw) line(`Variabilní symbol: ${vsRaw}`);
      line(`K úhradě: ${formatMoney(toPay, currency)}`, true, 11);
      if (spd.ok) {
        const img = await b.doc.embedPng(new Uint8Array(await renderQrPng(spd.spd, 300)));
        const q = boxH - 24;
        drawRoundedRect(b.page, { x: MARGIN + b.contentWidth - q - 22, y: top - boxH + 8, width: q + 12, height: q + 12, radius: 8, color: BRAND.white });
        b.page.drawImage(img, { x: MARGIN + b.contentWidth - q - 16, y: top - boxH + 14, width: q, height: q });
        drawSafeText(b.page, b.fontBold, 'QR Platba', { x: MARGIN + b.contentWidth - q - 86, y: top - boxH + 16, size: 8, color: BRAND.muted });
      }
      b.y = top - boxH - 16;
    } catch {
      // QR je doplněk – chyba nastavení účtu nesmí zablokovat vystavení faktury.
    }
  }

  const code = documentCode('FA', `${number}|${String(invoice?.total ?? '')}|${String(issue ?? '')}`);
  return Buffer.from(
    await b.save({ code, issuedAt: issue ? String(issue) : new Date(), statement: `${typeLabel} vystavil ${ORG.name}. Dokument byl vygenerován systémem Pupen.` }),
  );
}
