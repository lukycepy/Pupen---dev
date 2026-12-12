import { buildSignedTicketValidateUrl } from './signing';
import type { Attachment } from 'nodemailer/lib/mailer';
import QRCode from 'qrcode';
import { BRAND, BrandDocument, MARGIN, drawRoundedRect, drawSafeText, wrapText } from '@/lib/pdf/brandLayout';

type TicketPdfEvent = {
  id?: string | null;
  title?: string | null;
  title_en?: string | null;
  date?: string | null;
  end_date?: string | null;
  location?: string | null;
  location_en?: string | null;
};

type TicketPdfRsvp = {
  id?: string | null;
  name?: string | null;
  email?: string | null;
  attendees?: unknown;
  qr_token?: string | null;
  qr_code?: string | null;
  status?: string | null;
  expires_at?: string | null;
  payment_method?: string | null;
  variable_symbol?: string | null;
  price_total?: number | null;
  pricing_label?: string | null;
  pricing_label_en?: string | null;
  checked_in?: boolean | null;
  checked_in_at?: string | null;
};

function cleanText(input: unknown, fallback = '') {
  const s = String(input ?? '').replace(/\u0000/g, '').trim();
  if (!s) return fallback;
  return s.replace(/\s+/g, ' ').trim();
}

function asciiFallbackText(input: unknown, fallback = '') {
  const s = String(input ?? '').trim();
  if (!s) return fallback;
  return s
    .replace(/\u2022/g, '-')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9\s.,@:+\\/-_()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function formatDateLocale(input: unknown, locale: 'cs' | 'en' = 'cs', withTime = true) {
  const value = String(input || '').trim();
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(locale === 'en' ? 'en-US' : 'cs-CZ', withTime
    ? { dateStyle: 'medium', timeStyle: 'short' }
    : { dateStyle: 'medium' });
}

function formatMoney(value: unknown, locale: 'cs' | 'en') {
  const num = typeof value === 'number' ? value : Number(value || 0);
  try {
    return new Intl.NumberFormat(locale === 'en' ? 'en-US' : 'cs-CZ', {
      style: 'currency',
      currency: 'CZK',
      maximumFractionDigits: 2,
    }).format(Number.isFinite(num) ? num : 0);
  } catch {
    return `${Number.isFinite(num) ? num : 0} CZK`;
  }
}

function ticketStatusLabel(status: string, lang: 'cs' | 'en') {
  const s = String(status || '').trim();
  if (s === 'confirmed') return lang === 'en' ? 'Paid / confirmed' : 'Zaplaceno / potvrzeno';
  if (s === 'reserved') return lang === 'en' ? 'Awaiting bank transfer' : 'Ceka na bankovni prevod';
  if (s === 'waitlist') return lang === 'en' ? 'Waitlist' : 'Nahradnik';
  if (s === 'cancelled') return lang === 'en' ? 'Cancelled' : 'Stornovano';
  return s || (lang === 'en' ? 'Unknown' : 'Neznamy stav');
}

function sanitizeFileBase(input: string) {
  return String(input || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

export { buildTicketPdfUrl } from './urls';

export function buildTicketPdfFileName(input: { eventTitle?: string; token?: string }) {
  const base = sanitizeFileBase(String(input.eventTitle || 'ticket'));
  const tokenPart = sanitizeFileBase(String(input.token || '')).slice(0, 16);
  const fileBase = [base || 'ticket', tokenPart || 'pupen'].filter(Boolean).join('-');
  return {
    utf8: `${fileBase}.pdf`,
    ascii: `${asciiFallbackText(fileBase, 'ticket')}.pdf`,
  };
}

export async function buildTicketPdfBytes(input: {
  event: TicketPdfEvent;
  rsvp: TicketPdfRsvp;
  lang?: 'cs' | 'en';
}) {
  const lang = input.lang === 'en' ? 'en' : 'cs';
  const en = lang === 'en';
  const title = cleanText(en ? input.event.title_en || input.event.title : input.event.title, 'Pupen');
  const location = cleanText(en ? input.event.location_en || input.event.location : input.event.location, '-');
  const token = cleanText(input.rsvp.qr_token || input.rsvp.qr_code, '');
  const attendees = Array.isArray(input.rsvp.attendees) ? input.rsvp.attendees : [];
  const attendeeNames = attendees.map((attendee) => cleanText((attendee as { name?: string | null })?.name, '')).filter(Boolean);
  const paymentMethod = cleanText(input.rsvp.payment_method, '');
  const paymentLabel =
    paymentMethod === 'prevod' ? (en ? 'Bank transfer' : 'Bankovní převod') : paymentMethod === 'hotove' ? (en ? 'On-site payment' : 'Platba na místě') : paymentMethod || '-';
  const validateUrl = buildSignedTicketValidateUrl(token, lang);
  const pricingLabel = cleanText(en ? input.rsvp.pricing_label_en || input.rsvp.pricing_label : input.rsvp.pricing_label, '');

  const b = await BrandDocument.create({ title: `${en ? 'Ticket' : 'Vstupenka'} – ${title}`, lang });
  const { page, font, fontBold } = b;

  // Hero karta vstupenky s QR kódem
  const heroH = 150;
  const top = b.y + 6;
  drawRoundedRect(page, { x: MARGIN, y: top - heroH, width: b.contentWidth, height: heroH, radius: 14, color: BRAND.greenTint, borderColor: BRAND.greenSoft });
  page.drawRectangle({ x: MARGIN, y: top - heroH + 14, width: 4, height: heroH - 28, color: BRAND.green });
  const textW = b.contentWidth - 170;
  drawSafeText(page, fontBold, en ? 'EVENT TICKET' : 'VSTUPENKA', { x: MARGIN + 20, y: top - 26, size: 9, color: BRAND.green });
  let ty = top - 50;
  for (const line of wrapText(fontBold, title, 19, textW).slice(0, 3)) {
    drawSafeText(page, fontBold, line, { x: MARGIN + 20, y: ty, size: 19, color: BRAND.ink });
    ty -= 23;
  }
  drawSafeText(page, font, formatDateLocale(input.event.date, lang) || '-', { x: MARGIN + 20, y: ty - 2, size: 10.5, color: BRAND.text });
  drawSafeText(page, font, wrapText(font, location, 10, textW)[0] || '-', { x: MARGIN + 20, y: ty - 17, size: 10, color: BRAND.muted });
  if (token) {
    try {
      const qrPng = await QRCode.toDataURL(validateUrl, { margin: 1, width: 640, color: { dark: '#14532d', light: '#FFFFFF' } });
      const embedded = await b.doc.embedPng(Buffer.from(qrPng.split(',')[1] || '', 'base64'));
      const q = 122;
      drawRoundedRect(page, { x: MARGIN + b.contentWidth - q - 26, y: top - heroH + 14, width: q + 12, height: q + 12, radius: 8, color: BRAND.white, borderColor: BRAND.line });
      page.drawImage(embedded, { x: MARGIN + b.contentWidth - q - 20, y: top - heroH + 20, width: q, height: q });
    } catch {}
  }
  b.y = top - heroH - 18;

  const meta: Array<{ label: string; value: string }> = [
    { label: en ? 'Ticket holder' : 'Držitel vstupenky', value: cleanText(input.rsvp.name || input.rsvp.email, '-') },
    { label: en ? 'Contact e-mail' : 'Kontaktní e-mail', value: cleanText(input.rsvp.email, '-') },
    { label: en ? 'Status' : 'Stav', value: ticketStatusLabel(cleanText(input.rsvp.status, ''), lang) },
    { label: en ? 'Payment method' : 'Způsob platby', value: paymentLabel },
  ];
  if (input.rsvp.price_total != null) meta.push({ label: en ? 'Price' : 'Cena', value: `${formatMoney(input.rsvp.price_total, lang)}${pricingLabel ? ` · ${pricingLabel}` : ''}` });
  if (cleanText(input.rsvp.variable_symbol, '')) meta.push({ label: en ? 'Variable symbol' : 'Variabilní symbol', value: cleanText(input.rsvp.variable_symbol, '-') });
  if (cleanText(input.rsvp.expires_at, '')) meta.push({ label: en ? 'Valid until' : 'Platnost rezervace do', value: formatDateLocale(input.rsvp.expires_at, lang) });
  b.metaBox(meta, 3);

  b.section(en ? 'Participants' : 'Účastníci');
  const list = attendeeNames.length ? attendeeNames : [cleanText(input.rsvp.name || input.rsvp.email, '-')];
  b.table(
    [
      { header: '#', width: 0.4 },
      { header: en ? 'Name' : 'Jméno', width: 4, bold: true },
    ],
    list.map((n, i) => [String(i + 1), n]),
  );

  b.signatureBlock({
    code: token ? token.slice(0, 18) : '-',
    issuedAt: new Date(),
    leftLabel: en ? 'Ticket token' : 'Token vstupenky',
    rightLabel: en ? 'Entrance check' : 'Kontrola u vstupu',
    signer: en ? 'Organizer' : 'Pořadatel',
    note: en
      ? 'Show this PDF or the QR code at the entrance. The organizer validates it against the Pupen check-in system.'
      : 'Toto PDF nebo QR kód předložte při vstupu. Pořadatel vstupenku ověří v check-in systému spolku Pupen.',
  });
  b.paragraph(validateUrl, { size: 7, color: BRAND.muted });

  return Buffer.from(
    await b.save({
      code: token ? token.slice(0, 12) : undefined,
      statement: en ? 'The ticket is personal and valid only together with a valid registration.' : 'Vstupenka je nepřenosná a platí pouze s platnou registrací.',
    }),
  );
}

export async function buildTicketPdfAttachment(input: {
  event: TicketPdfEvent;
  rsvp: TicketPdfRsvp;
  lang?: 'cs' | 'en';
}) {
  const token = cleanText(input.rsvp.qr_token || input.rsvp.qr_code, '');
  if (!token) return null;
  const bytes = await buildTicketPdfBytes(input);
  const names = buildTicketPdfFileName({ eventTitle: input.event.title || '', token });
  return {
    filename: names.utf8,
    content: bytes,
    contentType: 'application/pdf',
  } as Attachment;
}
