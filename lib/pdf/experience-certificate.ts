import { PDFDocument, rgb, type PDFFont } from 'pdf-lib';
import { getPdfFonts } from '@/lib/pdf/fonts';

export type CertificateData = {
  fullName: string;
  memberNo: string | null;
  memberSince: string | null;
  projects: Array<{ title: string; role: string }>;
  shifts: Array<{ title: string; event: string; date: string; hours: number }>;
  totalHours: number;
  issuedAt: Date;
};

const fmtDate = (v: string | Date | null) => (v ? new Date(v).toLocaleDateString('cs-CZ') : '–');

function wrap(font: PDFFont, text: string, size: number, maxWidth: number) {
  const lines: string[] = [];
  let cur = '';
  for (const w of String(text).split(/\s+/).filter(Boolean)) {
    const next = cur ? `${cur} ${w}` : w;
    if (!cur || font.widthOfTextAtSize(next, size) <= maxWidth) cur = next;
    else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  return lines.length ? lines : [''];
}

/** PDF potvrzení o dobrovolnické a spolkové činnosti člena. */
export async function buildExperienceCertificate(d: CertificateData) {
  const pdf = await PDFDocument.create();
  pdf.setTitle('Potvrzení o dobrovolnické činnosti');
  pdf.setAuthor('Studentský spolek Pupen, z.s.');
  const { font, fontBold } = await getPdfFonts(pdf);
  const W = 595.28;
  const H = 841.89;
  const M = 56;
  const green = rgb(0.08, 0.6, 0.26);
  const dark = rgb(0.1, 0.1, 0.1);
  const gray = rgb(0.4, 0.4, 0.4);
  let page = pdf.addPage([W, H]);
  let y = H - 70;

  const ensure = (need: number) => {
    if (y - need < 70) {
      page = pdf.addPage([W, H]);
      y = H - 60;
    }
  };
  const text = (t: string, o: { size?: number; bold?: boolean; color?: ReturnType<typeof rgb>; x?: number }) => {
    page.drawText(t, { x: o.x ?? M, y, size: o.size ?? 11, font: o.bold ? fontBold : font, color: o.color ?? dark });
  };
  const para = (t: string, size = 11, color = dark) => {
    for (const line of wrap(font, t, size, W - 2 * M)) {
      ensure(size + 6);
      text(line, { size, color });
      y -= size + 6;
    }
  };

  page.drawRectangle({ x: 0, y: H - 10, width: W, height: 10, color: green });
  text('POTVRZENÍ O ČINNOSTI VE SPOLKU', { size: 20, bold: true });
  y -= 22;
  text('Studentský spolek Pupen, z.s. · pupen.org', { size: 10, color: gray });
  y -= 38;

  para(
    `Spolek Pupen potvrzuje, že ${d.fullName}${d.memberNo ? ` (člen č. ${d.memberNo})` : ''} je členem spolku${d.memberSince ? ` od ${fmtDate(d.memberSince)}` : ''} a aktivně se podílí na jeho činnosti.`,
  );
  y -= 8;
  para(`Evidovaný rozsah dobrovolnických směn: ${d.totalHours.toLocaleString('cs-CZ', { maximumFractionDigits: 1 })} hodin (${d.shifts.length} směn).`);
  y -= 14;

  text('Zapojení v projektech', { size: 13, bold: true, color: green });
  y -= 20;
  if (!d.projects.length) {
    para('Zatím žádné evidované projekty.', 10, gray);
  }
  for (const p of d.projects) para(`• ${p.title} – ${p.role}`, 10.5);
  y -= 12;

  ensure(40);
  text('Absolvované dobrovolnické směny', { size: 13, bold: true, color: green });
  y -= 20;
  if (!d.shifts.length) para('Zatím žádné odpracované směny.', 10, gray);
  for (const s of d.shifts.slice(0, 120)) para(`• ${fmtDate(s.date)} · ${s.event} – ${s.title} (${s.hours.toLocaleString('cs-CZ', { maximumFractionDigits: 1 })} h)`, 10);
  if (d.shifts.length > 120) para(`… a dalších ${d.shifts.length - 120} směn.`, 10, gray);

  y -= 24;
  ensure(60);
  para(`Vystaveno dne ${fmtDate(d.issuedAt)}. Potvrzení bylo vygenerováno automaticky z evidence spolku a je platné bez podpisu.`, 9, gray);
  return pdf.save();
}
