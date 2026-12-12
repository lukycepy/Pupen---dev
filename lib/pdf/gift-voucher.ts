import QRCode from 'qrcode';
import { BRAND, MARGIN, BrandDocument, documentCode, drawRoundedRect, drawSafeText } from '@/lib/pdf/brandLayout';
import { voucherShopUrl, type GiftVoucherRow } from '@/lib/promo/vouchers';

const fmtDate = (v: string | Date | null) => (v ? new Date(v).toLocaleDateString('cs-CZ', { timeZone: 'Europe/Prague' }) : '–');
const fmtMoney = (n: number) => `${Number(n).toLocaleString('cs-CZ', { maximumFractionDigits: 2 })} Kč`;

/** Dárkový poukaz v brandové šabloně: velká karta s částkou, kódem a QR odkazem do e-shopu. */
export async function buildGiftVoucherPdf(v: GiftVoucherRow) {
  const issuedAt = new Date(v.created_at);
  const b = await BrandDocument.create({ title: 'Dárkový poukaz Pupen', subject: `Dárkový poukaz ${v.code}` });
  const code = documentCode('DP', `${v.code}|${v.initial_amount}|${v.created_at}`);

  b.title({
    eyebrow: 'Dárkový poukaz',
    title: v.recipient_name ? `Pro ${v.recipient_name}` : 'Dárkový poukaz',
    subtitle: 'Poukaz lze uplatnit v e-shopu Pupenu (merch) i na stánku spolku na akcích.',
  });

  // Karta poukazu
  const cardH = 230;
  const top = b.y - 6;
  const w = b.contentWidth;
  drawRoundedRect(b.page, { x: MARGIN, y: top - cardH, width: w, height: cardH, radius: 18, color: BRAND.greenDark });
  drawRoundedRect(b.page, { x: MARGIN + 10, y: top - cardH + 10, width: w - 20, height: cardH - 20, radius: 12, borderColor: BRAND.wheat, borderWidth: 1.2 });
  drawSafeText(b.page, b.fontBold, 'PUPEN · DÁRKOVÝ POUKAZ', { x: MARGIN + 30, y: top - 42, size: 10, color: BRAND.wheat });
  drawSafeText(b.page, b.fontBold, fmtMoney(v.initial_amount), { x: MARGIN + 30, y: top - 98, size: 40, color: BRAND.white });
  drawSafeText(b.page, b.font, 'Kód poukazu', { x: MARGIN + 30, y: top - 136, size: 9, color: BRAND.greenSoft });
  drawRoundedRect(b.page, { x: MARGIN + 30, y: top - 182, width: 250, height: 36, radius: 8, color: BRAND.white });
  drawSafeText(b.page, b.fontBold, v.code, { x: MARGIN + 30, y: top - 169, size: 17, color: BRAND.greenDark, align: 'center', width: 250 });
  drawSafeText(b.page, b.font, `Platnost do: ${v.valid_until ? fmtDate(v.valid_until) : 'neomezeně'}`, { x: MARGIN + 30, y: top - 205, size: 9, color: BRAND.greenSoft });

  const qrSize = 150;
  const qrX = MARGIN + w - qrSize - 32;
  const qrY = top - cardH + (cardH - qrSize) / 2;
  drawRoundedRect(b.page, { x: qrX - 8, y: qrY - 8, width: qrSize + 16, height: qrSize + 16, radius: 10, color: BRAND.white });
  const qrPng = await QRCode.toDataURL(voucherShopUrl(v.code), { margin: 1, width: 600, color: { dark: '#14532d', light: '#FFFFFF' } });
  const qr = await b.doc.embedPng(Buffer.from(qrPng.split(',')[1] || '', 'base64'));
  b.page.drawImage(qr, { x: qrX, y: qrY, width: qrSize, height: qrSize });
  b.y = top - cardH - 24;

  b.section('Jak poukaz uplatnit');
  b.paragraph('1) Na pupen.org/merch vložte zboží do košíku a do pole „Dárkový poukaz“ zadejte kód (nebo naskenujte QR kód).');
  b.paragraph('2) Na stánku Pupenu nahlaste kód obsluze pokladny – částka se odečte z nákupu.');
  b.paragraph('3) Nevyčerpaný zůstatek zůstává na poukazu do konce platnosti. Poukaz nelze směnit za hotovost.');
  b.gap(6);
  if (v.note) b.callout(v.note, 'wheat');

  b.metaBox(
    [
      { label: 'Číslo dokladu', value: code },
      { label: 'Vystaveno', value: fmtDate(issuedAt) },
      { label: 'Hodnota', value: fmtMoney(v.initial_amount) },
    ],
    3,
  );

  return b.save({ code, issuedAt, statement: 'Poukaz vydává Studentský spolek Pupen, z.s.; platí do vyčerpání zůstatku nebo data platnosti.' });
}
