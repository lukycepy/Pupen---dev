import { readFile } from 'node:fs/promises';
import path from 'node:path';
import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, rgb, type PDFFont, type PDFImage, type PDFPage } from 'pdf-lib';
import QRCode from 'qrcode';
import { parseBlocks } from '@/lib/office';

const A4: [number, number] = [595.28, 841.89];
const MARGIN = 56;
const GREEN = rgb(0.086, 0.639, 0.29);
const BLACK = rgb(0, 0, 0);
const GREY = rgb(0.35, 0.35, 0.35);

type Ctx = { doc: PDFDocument; regular: PDFFont; bold: PDFFont; logo: PDFImage | null; letterhead: boolean; page: PDFPage; y: number };

async function fontFile(name: string) {
  return readFile(path.join(process.cwd(), 'assets', 'fonts', name));
}

async function open(letterhead: boolean): Promise<Ctx> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const regular = await doc.embedFont(await fontFile('LiberationSans-Regular.ttf'), { subset: true });
  const bold = await doc.embedFont(await fontFile('LiberationSans-Bold.ttf'), { subset: true });
  const logo = await readFile(path.join(process.cwd(), 'public', 'logo.png')).then((b) => doc.embedPng(b)).catch(() => null);
  const ctx = { doc, regular, bold, logo, letterhead } as Ctx;
  newPage(ctx);
  return ctx;
}

/** Hlavičkový papír Pupenu (DOC-014): logo, název, zelená linka. */
function newPage(ctx: Ctx) {
  ctx.page = ctx.doc.addPage(A4);
  ctx.y = A4[1] - MARGIN;
  if (!ctx.letterhead) return;
  if (ctx.logo) {
    const size = ctx.logo.scaleToFit(46, 46);
    ctx.page.drawImage(ctx.logo, { x: MARGIN, y: ctx.y - size.height + 8, ...size });
  }
  ctx.page.drawText('PUPEN', { x: MARGIN + 58, y: ctx.y - 12, size: 18, font: ctx.bold });
  ctx.page.drawText('Studentský spolek · pupen.org', { x: MARGIN + 58, y: ctx.y - 28, size: 9, font: ctx.regular, color: GREY });
  ctx.page.drawLine({ start: { x: MARGIN, y: ctx.y - 46 }, end: { x: A4[0] - MARGIN, y: ctx.y - 46 }, thickness: 2, color: GREEN });
  ctx.y -= 82;
}

export function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(next, size) <= width) {
      line = next;
      continue;
    }
    if (line) lines.push(line);
    line = word;
    while (font.widthOfTextAtSize(line, size) > width && line.length > 1) {
      let cut = line.length - 1;
      while (cut > 1 && font.widthOfTextAtSize(line.slice(0, cut), size) > width) cut--;
      lines.push(line.slice(0, cut));
      line = line.slice(cut);
    }
  }
  if (line) lines.push(line);
  return lines;
}

function need(ctx: Ctx, height: number) {
  if (ctx.y - height < MARGIN + 70) newPage(ctx);
}

function paragraph(ctx: Ctx, text: string, size = 11, bold = false, indent = 0) {
  const font = bold ? ctx.bold : ctx.regular;
  for (const line of wrap(text, font, size, A4[0] - 2 * MARGIN - indent)) {
    need(ctx, size * 1.5);
    ctx.page.drawText(line, { x: MARGIN + indent, y: ctx.y - size, size, font });
    ctx.y -= size * 1.5;
  }
}

function table(ctx: Ctx, rows: string[][]) {
  const columns = Math.max(...rows.map((r) => r.length));
  const width = (A4[0] - 2 * MARGIN) / columns;
  rows.forEach((row, index) => {
    const font = index === 0 ? ctx.bold : ctx.regular;
    const cells = Array.from({ length: columns }, (_, i) => wrap(row[i] ?? '', font, 10, width - 10));
    const height = Math.max(1, ...cells.map((c) => c.length)) * 13 + 8;
    need(ctx, height);
    cells.forEach((lines, i) => {
      ctx.page.drawRectangle({ x: MARGIN + i * width, y: ctx.y - height, width, height, borderWidth: 0.8, borderColor: BLACK });
      lines.forEach((line, n) => ctx.page.drawText(line, { x: MARGIN + i * width + 5, y: ctx.y - 13 - n * 13, size: 10, font }));
    });
    ctx.y -= height;
  });
}

export type RenderInput = {
  title: string;
  body: string;
  letterhead?: boolean;
  number?: string;
  verifyUrl?: string;
  verifyLabel?: string;
  /** Razítko a podpis oprávněné osoby (DOC-016). */
  stamp?: { signature?: Buffer | null; name: string; role: string } | null;
  /** Podpis z tabletu pod protokolem (DOC-041). */
  drawnSignature?: Buffer | null;
  chart?: { title: string; rows: [string, number][] }[];
};

/** Limity proti zahlcení paměti (SEC-041). Generátor nenačítá žádné adresy, obrázky přicházejí jen jako data. */
export const PDF_LIMITS = { body: 60_000, image: 3 * 1024 * 1024 };

export async function renderPdf(input: RenderInput): Promise<Buffer> {
  if (input.body.length > PDF_LIMITS.body) throw new Error('Dokument je příliš dlouhý');
  if ((input.drawnSignature?.length ?? 0) > PDF_LIMITS.image || (input.stamp?.signature?.length ?? 0) > PDF_LIMITS.image) throw new Error('Obrázek je příliš velký');
  const ctx = await open(input.letterhead ?? true);
  for (const line of wrap(input.title, ctx.bold, 18, A4[0] - 2 * MARGIN)) {
    ctx.page.drawText(line, { x: MARGIN, y: ctx.y - 18, size: 18, font: ctx.bold });
    ctx.y -= 26;
  }
  if (input.number) paragraph(ctx, input.number, 9);
  ctx.y -= 12;

  for (const block of parseBlocks(input.body)) {
    if (block.type === 'space') ctx.y -= 9;
    else if (block.type === 'heading') paragraph(ctx, block.text, 14, true);
    else if (block.type === 'text') paragraph(ctx, block.text);
    else if (block.type === 'check') {
      need(ctx, 18);
      ctx.page.drawRectangle({ x: MARGIN, y: ctx.y - 12, width: 10, height: 10, borderWidth: 1, borderColor: BLACK });
      paragraph(ctx, block.text, 11, false, 18);
    } else if (block.type === 'table') table(ctx, block.rows);
    else {
      need(ctx, 70);
      const width = (A4[0] - 2 * MARGIN) / Math.max(2, block.labels.length);
      block.labels.forEach((label, i) => {
        const x = MARGIN + (i % 3) * width;
        ctx.page.drawLine({ start: { x, y: ctx.y - 44 }, end: { x: x + width - 20, y: ctx.y - 44 }, thickness: 0.8, color: BLACK });
        ctx.page.drawText(label.slice(0, 50), { x, y: ctx.y - 56, size: 9, font: ctx.regular, color: GREY });
      });
      ctx.y -= 72;
    }
  }

  for (const chart of input.chart ?? []) {
    need(ctx, 40 + chart.rows.length * 18);
    ctx.y -= 8;
    paragraph(ctx, chart.title, 12, true);
    const max = Math.max(1, ...chart.rows.map(([, v]) => v));
    for (const [label, value] of chart.rows) {
      need(ctx, 18);
      ctx.page.drawText(label.slice(0, 28), { x: MARGIN, y: ctx.y - 11, size: 9, font: ctx.regular });
      const bar = (260 * Math.max(0, value)) / max;
      ctx.page.drawRectangle({ x: MARGIN + 160, y: ctx.y - 13, width: bar, height: 11, color: GREEN });
      ctx.page.drawText(String(value), { x: MARGIN + 166 + bar, y: ctx.y - 11, size: 9, font: ctx.bold });
      ctx.y -= 18;
    }
  }

  if (input.stamp || input.drawnSignature) {
    need(ctx, 90);
    const x = A4[0] - MARGIN - 190;
    const image = input.drawnSignature ?? input.stamp?.signature;
    if (image) {
      const png = await ctx.doc.embedPng(image);
      ctx.page.drawImage(png, { x, y: ctx.y - 56, ...png.scaleToFit(170, 50) });
    }
    if (input.stamp) {
      ctx.page.drawCircle({ x: x - 50, y: ctx.y - 40, size: 34, borderWidth: 2, borderColor: GREEN });
      ctx.page.drawText('PUPEN', { x: x - 70, y: ctx.y - 44, size: 12, font: ctx.bold, color: GREEN });
      ctx.page.drawText(`${input.stamp.name}`.slice(0, 40), { x, y: ctx.y - 68, size: 10, font: ctx.bold });
      ctx.page.drawText(input.stamp.role.slice(0, 40), { x, y: ctx.y - 80, size: 9, font: ctx.regular, color: GREY });
    }
  }

  // QR s odkazem na ověření pravosti (DOC-003) patří na poslední stránku.
  if (input.verifyUrl) {
    const png = await ctx.doc.embedPng(await QRCode.toBuffer(input.verifyUrl, { width: 240, margin: 1 }));
    ctx.page.drawImage(png, { x: MARGIN, y: 34, width: 62, height: 62 });
    ctx.page.drawText(input.verifyLabel ?? '', { x: MARGIN + 72, y: 68, size: 8, font: ctx.bold });
    ctx.page.drawText(input.verifyUrl, { x: MARGIN + 72, y: 56, size: 8, font: ctx.regular, color: GREY });
  }
  return Buffer.from(await ctx.doc.save());
}

/** Jmenovky 2 × 4 na A4 (DOC-028). */
export async function renderBadges(people: { name: string; role: string }[], heading: string): Promise<Buffer> {
  const ctx = await open(false);
  const width = (A4[0] - 60) / 2;
  const height = (A4[1] - 60) / 4;
  people.forEach((person, index) => {
    const slot = index % 8;
    if (index && slot === 0) ctx.page = ctx.doc.addPage(A4);
    const x = 30 + (slot % 2) * width;
    const y = A4[1] - 30 - (Math.floor(slot / 2) + 1) * height;
    ctx.page.drawRectangle({ x, y, width, height, borderWidth: 1, borderColor: BLACK });
    ctx.page.drawRectangle({ x, y: y + height - 34, width, height: 34, color: GREEN });
    ctx.page.drawText(heading.slice(0, 34), { x: x + 12, y: y + height - 23, size: 12, font: ctx.bold, color: rgb(1, 1, 1) });
    wrap(person.name, ctx.bold, 22, width - 24).slice(0, 2).forEach((line, i) => ctx.page.drawText(line, { x: x + 12, y: y + height - 80 - i * 26, size: 22, font: ctx.bold }));
    ctx.page.drawText(person.role.slice(0, 40), { x: x + 12, y: y + 22, size: 12, font: ctx.regular, color: GREY });
  });
  return Buffer.from(await ctx.doc.save());
}

/** Letáčky s QR kódem na stoly (DOC-029): čtyři stejné na A4. */
export async function renderFlyers(title: string, text: string, url: string): Promise<Buffer> {
  const ctx = await open(false);
  const png = await ctx.doc.embedPng(await QRCode.toBuffer(url, { width: 480, margin: 1 }));
  const width = A4[0] / 2;
  const height = A4[1] / 2;
  for (let i = 0; i < 4; i++) {
    const x = (i % 2) * width;
    const y = Math.floor(i / 2) * height;
    ctx.page.drawRectangle({ x: x + 14, y: y + 14, width: width - 28, height: height - 28, borderWidth: 2, borderColor: BLACK });
    wrap(title, ctx.bold, 18, width - 60).slice(0, 3).forEach((line, n) => ctx.page.drawText(line, { x: x + 30, y: y + height - 56 - n * 22, size: 18, font: ctx.bold }));
    ctx.page.drawImage(png, { x: x + (width - 170) / 2, y: y + 110, width: 170, height: 170 });
    wrap(text, ctx.regular, 11, width - 60).slice(0, 3).forEach((line, n) => ctx.page.drawText(line, { x: x + 30, y: y + 84 - n * 15, size: 11, font: ctx.regular }));
    ctx.page.drawText(url.slice(0, 52), { x: x + 30, y: y + 28, size: 8, font: ctx.regular, color: GREY });
  }
  return Buffer.from(await ctx.doc.save());
}
