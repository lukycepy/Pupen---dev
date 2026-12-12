import { PDFDocument, rgb, type PDFFont, type PDFImage, type PDFPage, type RGB } from 'pdf-lib';
import { getPdfFonts } from '@/lib/pdf/fonts';

/**
 * Jednotná šablona PDF dokumentů spolku Pupen: hlavička s logem, titulní blok,
 * metadata box, karty, tabulky, podpisová zóna a patička s číslováním stran.
 */

export const A4: [number, number] = [595.28, 841.89];
export const PAGE_W = A4[0];
export const PAGE_H = A4[1];
export const MARGIN = 48;
/** Spodní hranice obsahu (pod ní je patička). */
export const CONTENT_BOTTOM = 92;
/** Horní hranice obsahu pod brandovou hlavičkou. */
export const CONTENT_TOP = PAGE_H - 118;

const hex = (h: string) => {
  const n = parseInt(h.replace('#', ''), 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
};

export const BRAND = {
  green: hex('#15803d'),
  greenDark: hex('#14532d'),
  greenSoft: hex('#dcfce7'),
  greenTint: hex('#f0fdf4'),
  wheat: hex('#d4a84b'),
  wheatSoft: hex('#fbf3df'),
  ink: hex('#1c1917'),
  text: hex('#292524'),
  muted: hex('#78716c'),
  line: hex('#e7e5e4'),
  paper: hex('#fafaf9'),
  white: rgb(1, 1, 1),
  red: hex('#b91c1c'),
};

export const ORG = {
  name: 'Studentský spolek Pupen, z.s.',
  web: 'pupen.org',
  email: 'info@pupen.org',
  address: 'FAPPZ ČZU, Kamýcká 129, 165 00 Praha-Suchdol',
  ico: '22694498',
};

export type BrandLang = 'cs' | 'en';

export type BrandAssets = {
  font: PDFFont;
  fontBold: PDFFont;
  logo: PDFImage | null;
  embedded: boolean;
};

const LOGO_URL = new URL('../../public/logo.png', import.meta.url);

async function readLogoBytes() {
  try {
    const fs = await import('node:fs/promises');
    return new Uint8Array(await fs.readFile(LOGO_URL));
  } catch {
    try {
      const fs = await import('node:fs/promises');
      const path = await import('node:path');
      return new Uint8Array(await fs.readFile(path.join(process.cwd(), 'public', 'logo.png')));
    } catch {
      return null;
    }
  }
}

export async function loadBrandAssets(doc: PDFDocument): Promise<BrandAssets> {
  const { font, fontBold, usedEmbedded } = await getPdfFonts(doc);
  let logo: PDFImage | null = null;
  const bytes = await readLogoBytes();
  if (bytes) {
    try {
      logo = await doc.embedPng(bytes);
    } catch {
      logo = null;
    }
  }
  return { font, fontBold, logo, embedded: usedEmbedded };
}

export function asciiFallback(s: string) {
  return String(s || '')
    .replace(/[•·]/g, '-')
    .replace(/[–—]/g, '-')
    .replace(/[→]/g, '->')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\x20-\x7E]/g, '?');
}

/** Vrátí text, který daný font umí vykreslit (jinak ASCII fallback). */
export function safeText(font: PDFFont, s: string) {
  const v = String(s ?? '').replace(/\u0000/g, '').replace(/[\r\t]/g, ' ');
  try {
    font.encodeText(v);
    return v;
  } catch {
    return asciiFallback(v);
  }
}

export function textWidth(font: PDFFont, s: string, size: number) {
  return font.widthOfTextAtSize(safeText(font, s), size);
}

export function wrapText(font: PDFFont, text: string, size: number, maxWidth: number) {
  const out: string[] = [];
  for (const para of String(text ?? '').split(/\n/)) {
    let line = '';
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (line && textWidth(font, next, size) > maxWidth) {
        out.push(line);
        line = word;
      } else line = next;
      // příliš dlouhé slovo rozdělíme natvrdo
      while (textWidth(font, line, size) > maxWidth && line.length > 1) {
        let cut = line.length - 1;
        while (cut > 1 && textWidth(font, line.slice(0, cut), size) > maxWidth) cut -= 1;
        out.push(line.slice(0, cut));
        line = line.slice(cut);
      }
    }
    out.push(line);
  }
  return out.length ? out : [''];
}

export function drawSafeText(
  page: PDFPage,
  font: PDFFont,
  text: string,
  opts: { x: number; y: number; size: number; color?: RGB; align?: 'left' | 'right' | 'center'; width?: number },
) {
  const t = safeText(font, text);
  let x = opts.x;
  if (opts.align && opts.align !== 'left' && opts.width) {
    const w = font.widthOfTextAtSize(t, opts.size);
    x = opts.align === 'right' ? opts.x + opts.width - w : opts.x + (opts.width - w) / 2;
  }
  page.drawText(t, { x, y: opts.y, size: opts.size, font, color: opts.color ?? BRAND.text });
}

/** Zaoblený obdélník (x, y = levý dolní roh). */
export function drawRoundedRect(
  page: PDFPage,
  o: { x: number; y: number; width: number; height: number; radius?: number; color?: RGB; borderColor?: RGB; borderWidth?: number },
) {
  const r = Math.max(0, Math.min(o.radius ?? 8, o.width / 2, o.height / 2));
  const w = o.width;
  const h = o.height;
  const path = `M ${r} 0 H ${w - r} Q ${w} 0 ${w} ${r} V ${h - r} Q ${w} ${h} ${w - r} ${h} H ${r} Q 0 ${h} 0 ${h - r} V ${r} Q 0 0 ${r} 0 Z`;
  page.drawSvgPath(path, {
    x: o.x,
    y: o.y + h,
    color: o.color,
    borderColor: o.borderColor,
    borderWidth: o.borderColor ? (o.borderWidth ?? 0.8) : 0,
  });
}

/**
 * Brandová hlavička stránky. Zabírá horních ~100 pt, obsah může začít na CONTENT_TOP.
 */
export function drawBrandHeader(page: PDFPage, assets: BrandAssets, opts: { lang?: BrandLang; compact?: boolean } = {}) {
  const { width, height } = page.getSize();
  const { font, fontBold, logo } = assets;
  page.drawRectangle({ x: 0, y: height - 7, width, height: 7, color: BRAND.green });
  page.drawRectangle({ x: 0, y: height - 9.5, width, height: 2.5, color: BRAND.wheat });

  const top = height - 30;
  const logoH = opts.compact ? 34 : 52;
  if (logo) {
    const logoW = (logo.width / logo.height) * logoH;
    page.drawImage(logo, { x: MARGIN, y: top - logoH + 4, width: logoW, height: logoH });
  }
  const textX = MARGIN + (logo ? (logo.width / logo.height) * logoH + 12 : 0);
  drawSafeText(page, fontBold, 'Pupen', { x: textX, y: top - 14, size: 17, color: BRAND.greenDark });
  drawSafeText(page, font, opts.lang === 'en' ? 'Student association' : 'Studentský spolek', {
    x: textX,
    y: top - 28,
    size: 8.5,
    color: BRAND.muted,
  });

  const rw = width - MARGIN * 2;
  drawSafeText(page, fontBold, ORG.name, { x: MARGIN, y: top - 6, size: 9.5, color: BRAND.ink, align: 'right', width: rw });
  drawSafeText(page, font, `${ORG.web}  ·  ${ORG.email}`, { x: MARGIN, y: top - 19, size: 8, color: BRAND.green, align: 'right', width: rw });
  drawSafeText(page, font, opts.lang === 'en' ? 'FAFNR CZU Prague, Kamýcká 129, 165 00 Prague' : ORG.address, {
    x: MARGIN,
    y: top - 31,
    size: 8,
    color: BRAND.muted,
    align: 'right',
    width: rw,
  });
  drawSafeText(page, font, `IČO ${ORG.ico}`, { x: MARGIN, y: top - 43, size: 7.5, color: BRAND.muted, align: 'right', width: rw });

  const lineY = height - 96;
  page.drawLine({ start: { x: MARGIN, y: lineY }, end: { x: width - MARGIN, y: lineY }, thickness: 0.8, color: BRAND.line });
  page.drawLine({ start: { x: MARGIN, y: lineY }, end: { x: MARGIN + 64, y: lineY }, thickness: 1.6, color: BRAND.green });
  return CONTENT_TOP;
}

export type BrandFooterOptions = {
  lang?: BrandLang;
  /** Prohlášení o platnosti (zobrazí se na každé straně). */
  statement?: string;
  /** Ověřovací kód dokumentu. */
  code?: string;
  issuedAt?: Date | string;
};

const fmtDate = (v: Date | string | undefined, lang: BrandLang) => {
  if (!v) return '';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return String(v);
  return d.toLocaleDateString(lang === 'en' ? 'en-GB' : 'cs-CZ', { timeZone: 'Europe/Prague' });
};

export function drawBrandFooter(page: PDFPage, assets: BrandAssets, index: number, total: number, opts: BrandFooterOptions = {}) {
  const lang = opts.lang ?? 'cs';
  const { width } = page.getSize();
  const { font, fontBold } = assets;
  const y = 64;
  page.drawLine({ start: { x: MARGIN, y }, end: { x: width - MARGIN, y }, thickness: 0.8, color: BRAND.line });
  const statement =
    opts.statement ??
    (lang === 'en'
      ? `Document issued by ${ORG.name}, generated from the association's records.`
      : `Dokument vydal ${ORG.name}; vygenerováno z evidence spolku.`);
  const lines = wrapText(font, statement, 7.5, width - MARGIN * 2 - 90);
  lines.slice(0, 2).forEach((l, i) => drawSafeText(page, font, l, { x: MARGIN, y: y - 13 - i * 10, size: 7.5, color: BRAND.muted }));
  const pageLabel = lang === 'en' ? `Page ${index + 1} of ${total}` : `Strana ${index + 1} z ${total}`;
  drawSafeText(page, fontBold, pageLabel, { x: MARGIN, y: y - 13, size: 8, color: BRAND.greenDark, align: 'right', width: width - MARGIN * 2 });
  const meta = [
    opts.code ? `${lang === 'en' ? 'Verification code' : 'Ověřovací kód'}: ${opts.code}` : '',
    opts.issuedAt ? `${lang === 'en' ? 'Issued' : 'Vystaveno'}: ${fmtDate(opts.issuedAt, lang)}` : '',
    ORG.web,
  ]
    .filter(Boolean)
    .join('   ·   ');
  drawSafeText(page, font, meta, { x: MARGIN, y: 28, size: 7, color: BRAND.muted });
  page.drawRectangle({ x: 0, y: 0, width, height: 4, color: BRAND.green });
}

/** Dokreslí patičku na všechny stránky dokumentu (volat těsně před save()). */
export function finalizeBrandDocument(doc: PDFDocument, assets: BrandAssets, opts: BrandFooterOptions = {}) {
  const pages = doc.getPages();
  pages.forEach((p, i) => drawBrandFooter(p, assets, i, pages.length, opts));
}

/** Krátký ověřovací kód odvozený z obsahu (deterministický, bez kryptografické záruky). */
export function documentCode(prefix: string, seed: string) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const s = (h >>> 0).toString(36).toUpperCase().padStart(7, '0');
  return `${prefix}-${s.slice(0, 4)}-${s.slice(4)}`;
}

export type BrandColumn = { header: string; width: number; align?: 'left' | 'right' | 'center'; bold?: boolean };
export type BrandCard = { label: string; value: string; hint?: string; tone?: 'green' | 'wheat' | 'neutral' };
export type BrandMeta = { label: string; value: string };

/** Builder pro tok obsahu s automatickým stránkováním. */
export class BrandDocument {
  doc: PDFDocument;
  assets: BrandAssets;
  lang: BrandLang;
  page!: PDFPage;
  y = CONTENT_TOP;
  readonly contentWidth = PAGE_W - MARGIN * 2;

  private constructor(doc: PDFDocument, assets: BrandAssets, lang: BrandLang) {
    this.doc = doc;
    this.assets = assets;
    this.lang = lang;
  }

  static async create(opts: { title: string; lang?: BrandLang; subject?: string }) {
    const doc = await PDFDocument.create();
    doc.setTitle(opts.title);
    doc.setAuthor(ORG.name);
    doc.setCreator(`${ORG.name} · ${ORG.web}`);
    doc.setProducer('Pupen');
    if (opts.subject) doc.setSubject(opts.subject);
    const assets = await loadBrandAssets(doc);
    const b = new BrandDocument(doc, assets, opts.lang ?? 'cs');
    b.addPage();
    return b;
  }

  get font() {
    return this.assets.font;
  }
  get fontBold() {
    return this.assets.fontBold;
  }

  addPage() {
    this.page = this.doc.addPage(A4);
    drawBrandHeader(this.page, this.assets, { lang: this.lang, compact: this.doc.getPageCount() > 1 });
    this.y = CONTENT_TOP;
    return this.page;
  }

  ensure(h: number) {
    if (this.y - h < CONTENT_BOTTOM) {
      this.addPage();
      return true;
    }
    return false;
  }

  gap(h = 10) {
    this.y -= h;
  }

  /** Nadpis dokumentu s volitelným horním štítkem a podtitulkem. */
  title(o: { title: string; subtitle?: string; eyebrow?: string }) {
    if (o.eyebrow) {
      const t = o.eyebrow.toUpperCase();
      const w = textWidth(this.fontBold, t, 7.5) + 16;
      drawRoundedRect(this.page, { x: MARGIN, y: this.y - 6, width: w, height: 16, radius: 8, color: BRAND.wheatSoft });
      drawSafeText(this.page, this.fontBold, t, { x: MARGIN + 8, y: this.y - 1, size: 7.5, color: hex('#92400e') });
      this.y -= 32;
    }
    for (const line of wrapText(this.fontBold, o.title, 22, this.contentWidth)) {
      drawSafeText(this.page, this.fontBold, line, { x: MARGIN, y: this.y, size: 22, color: BRAND.ink });
      this.y -= 27;
    }
    if (o.subtitle) {
      for (const line of wrapText(this.font, o.subtitle, 10.5, this.contentWidth)) {
        drawSafeText(this.page, this.font, line, { x: MARGIN, y: this.y + 4, size: 10.5, color: BRAND.muted });
        this.y -= 15;
      }
    }
    this.y -= 8;
  }

  /** Podbarvený zaoblený box s metadaty (2–3 sloupce). */
  metaBox(items: BrandMeta[], columns = 3) {
    const list = items.filter((i) => i.value);
    if (!list.length) return;
    const cols = Math.max(1, Math.min(columns, list.length));
    const colW = (this.contentWidth - 24) / cols;
    const rows: BrandMeta[][] = [];
    for (let i = 0; i < list.length; i += cols) rows.push(list.slice(i, i + cols));
    const rowHeights = rows.map((r) => 16 + Math.max(...r.map((m) => Math.min(2, wrapText(this.fontBold, m.value, 10, colW - 10).length))) * 13);
    const h = rowHeights.reduce((a, b) => a + b, 0) + 16;
    this.ensure(h + 8);
    const top = this.y;
    drawRoundedRect(this.page, { x: MARGIN, y: top - h, width: this.contentWidth, height: h, radius: 10, color: BRAND.greenTint, borderColor: BRAND.greenSoft });
    this.page.drawRectangle({ x: MARGIN, y: top - h + 10, width: 3, height: h - 20, color: BRAND.green });
    let ry = top - 12;
    rows.forEach((r, ri) => {
      r.forEach((m, ci) => {
        const x = MARGIN + 14 + ci * colW;
        drawSafeText(this.page, this.fontBold, m.label.toUpperCase(), { x, y: ry - 8, size: 6.8, color: BRAND.muted });
        wrapText(this.fontBold, m.value, 10, colW - 10)
          .slice(0, 2)
          .forEach((l, li) => drawSafeText(this.page, this.fontBold, l, { x, y: ry - 22 - li * 13, size: 10, color: BRAND.ink }));
      });
      ry -= rowHeights[ri];
    });
    this.y = top - h - 16;
  }

  /** Lišta souhrnných karet. */
  cards(cards: BrandCard[]) {
    if (!cards.length) return;
    const gapX = 10;
    const w = (this.contentWidth - gapX * (cards.length - 1)) / cards.length;
    const h = 66;
    this.ensure(h + 10);
    const top = this.y;
    cards.forEach((c, i) => {
      const x = MARGIN + i * (w + gapX);
      const tone = c.tone ?? 'neutral';
      const bg = tone === 'green' ? BRAND.greenTint : tone === 'wheat' ? BRAND.wheatSoft : BRAND.paper;
      const accent = tone === 'wheat' ? BRAND.wheat : tone === 'green' ? BRAND.green : BRAND.muted;
      drawRoundedRect(this.page, { x, y: top - h, width: w, height: h, radius: 10, color: bg, borderColor: BRAND.line });
      this.page.drawRectangle({ x: x + 12, y: top - 12, width: 18, height: 2.5, color: accent });
      drawSafeText(this.page, this.fontBold, c.label.toUpperCase(), { x: x + 12, y: top - 24, size: 6.8, color: BRAND.muted });
      const v = wrapText(this.fontBold, c.value, 15, w - 24)[0] || '';
      drawSafeText(this.page, this.fontBold, v, { x: x + 12, y: top - 43, size: 15, color: BRAND.ink });
      if (c.hint) {
        const hint = wrapText(this.font, c.hint, 7.5, w - 24)[0] || '';
        drawSafeText(this.page, this.font, hint, { x: x + 12, y: top - 56, size: 7.5, color: BRAND.muted });
      }
    });
    this.y = top - h - 18;
  }

  section(title: string, note?: string) {
    this.ensure(40);
    this.page.drawRectangle({ x: MARGIN, y: this.y - 2, width: 4, height: 14, color: BRAND.green });
    drawSafeText(this.page, this.fontBold, title, { x: MARGIN + 11, y: this.y, size: 12.5, color: BRAND.greenDark });
    if (note) drawSafeText(this.page, this.font, note, { x: MARGIN, y: this.y, size: 8.5, color: BRAND.muted, align: 'right', width: this.contentWidth });
    this.y -= 20;
  }

  paragraph(text: string, o: { size?: number; color?: RGB; bold?: boolean; indent?: number; lineGap?: number } = {}) {
    const size = o.size ?? 10.5;
    const f = o.bold ? this.fontBold : this.font;
    const lh = size + (o.lineGap ?? 5);
    for (const line of wrapText(f, text, size, this.contentWidth - (o.indent ?? 0))) {
      this.ensure(lh);
      drawSafeText(this.page, f, line, { x: MARGIN + (o.indent ?? 0), y: this.y, size, color: o.color ?? BRAND.text });
      this.y -= lh;
    }
  }

  /** Řádky popisek → hodnota. */
  keyValues(items: BrandMeta[], labelWidth = 150) {
    for (const it of items) {
      const lines = wrapText(this.font, it.value || '–', 10, this.contentWidth - labelWidth);
      const h = Math.max(16, lines.length * 13 + 4);
      this.ensure(h);
      drawSafeText(this.page, this.fontBold, it.label, { x: MARGIN, y: this.y, size: 8.5, color: BRAND.muted });
      lines.forEach((l, i) => drawSafeText(this.page, this.font, l, { x: MARGIN + labelWidth, y: this.y - i * 13, size: 10, color: BRAND.ink }));
      this.y -= h;
      this.page.drawLine({ start: { x: MARGIN, y: this.y + 8 }, end: { x: MARGIN + this.contentWidth, y: this.y + 8 }, thickness: 0.4, color: BRAND.line });
    }
    this.y -= 4;
  }

  /** Čistý prázdný stav (podbarvený box místo holé věty). */
  emptyState(title: string, hint?: string) {
    const h = hint ? 46 : 34;
    this.ensure(h + 8);
    drawRoundedRect(this.page, { x: MARGIN, y: this.y - h, width: this.contentWidth, height: h, radius: 8, color: BRAND.paper, borderColor: BRAND.line });
    drawSafeText(this.page, this.fontBold, title, { x: MARGIN, y: this.y - 20, size: 9.5, color: BRAND.muted, align: 'center', width: this.contentWidth });
    if (hint) drawSafeText(this.page, this.font, hint, { x: MARGIN, y: this.y - 34, size: 8, color: BRAND.muted, align: 'center', width: this.contentWidth });
    this.y -= h + 14;
  }

  /** Tabulka se zeleným záhlavím a střídavým podbarvením (záhlaví se opakuje na nové straně). */
  table(columns: BrandColumn[], rows: string[][], o: { emptyTitle?: string; emptyHint?: string; size?: number } = {}) {
    if (!rows.length) {
      this.emptyState(o.emptyTitle ?? (this.lang === 'en' ? 'No records' : 'Žádné záznamy'), o.emptyHint);
      return;
    }
    const size = o.size ?? 9;
    const total = columns.reduce((a, c) => a + c.width, 0);
    const widths = columns.map((c) => (c.width / total) * this.contentWidth);
    const pad = 7;
    const header = () => {
      const h = 22;
      this.ensure(h + 20);
      drawRoundedRect(this.page, { x: MARGIN, y: this.y - h, width: this.contentWidth, height: h, radius: 6, color: BRAND.greenSoft });
      let x = MARGIN;
      columns.forEach((c, i) => {
        drawSafeText(this.page, this.fontBold, c.header.toUpperCase(), { x: x + pad, y: this.y - 14.5, size: 7, color: BRAND.greenDark, align: c.align, width: widths[i] - pad * 2 });
        x += widths[i];
      });
      this.y -= h;
    };
    header();
    rows.forEach((row, ri) => {
      const cells = row.map((v, i) => wrapText(columns[i]?.bold ? this.fontBold : this.font, v ?? '', size, widths[i] - pad * 2));
      const lines = Math.max(1, ...cells.map((c) => c.length));
      const h = lines * (size + 3.5) + 10;
      if (this.y - h < CONTENT_BOTTOM) {
        this.addPage();
        header();
      }
      if (ri % 2 === 1) this.page.drawRectangle({ x: MARGIN, y: this.y - h, width: this.contentWidth, height: h, color: BRAND.paper });
      let x = MARGIN;
      cells.forEach((c, i) => {
        const f = columns[i]?.bold ? this.fontBold : this.font;
        c.forEach((l, li) =>
          drawSafeText(this.page, f, l, { x: x + pad, y: this.y - 6 - size - li * (size + 3.5) + 2, size, color: BRAND.text, align: columns[i]?.align, width: widths[i] - pad * 2 }),
        );
        x += widths[i];
      });
      this.y -= h;
      this.page.drawLine({ start: { x: MARGIN, y: this.y }, end: { x: MARGIN + this.contentWidth, y: this.y }, thickness: 0.4, color: BRAND.line });
    });
    this.y -= 16;
  }

  /** Zvýrazněný výrok (např. výsledek hlasování). */
  callout(text: string, tone: 'green' | 'red' | 'wheat' = 'green') {
    const lines = wrapText(this.fontBold, text, 11.5, this.contentWidth - 32);
    const h = lines.length * 16 + 18;
    this.ensure(h + 8);
    const bg = tone === 'red' ? hex('#fef2f2') : tone === 'wheat' ? BRAND.wheatSoft : BRAND.greenTint;
    const fg = tone === 'red' ? BRAND.red : tone === 'wheat' ? hex('#92400e') : BRAND.greenDark;
    drawRoundedRect(this.page, { x: MARGIN, y: this.y - h, width: this.contentWidth, height: h, radius: 10, color: bg });
    this.page.drawRectangle({ x: MARGIN, y: this.y - h + 8, width: 3.5, height: h - 16, color: fg });
    lines.forEach((l, i) => drawSafeText(this.page, this.fontBold, l, { x: MARGIN + 16, y: this.y - 20 - i * 16, size: 11.5, color: fg }));
    this.y -= h + 14;
  }

  /** Podpisová / ověřovací zóna: místo pro razítko a podpis + ověřovací kód a datum. */
  /** Vloží PNG (razítko, podpis) do dokumentu; nevalidní data vrací null. */
  async embedPng(bytes: Uint8Array | null | undefined): Promise<PDFImage | null> {
    if (!bytes || !bytes.length) return null;
    try {
      return await this.doc.embedPng(bytes);
    } catch {
      return null;
    }
  }

  signatureBlock(o: { code?: string; issuedAt?: Date | string; signer?: string; note?: string; leftLabel?: string; rightLabel?: string; stamp?: PDFImage | null; signature?: PDFImage | null; leftSignature?: PDFImage | null }) {
    const h = 104;
    this.ensure(h + 10);
    const top = this.y;
    const half = (this.contentWidth - 14) / 2;
    const en = this.lang === 'en';
    drawRoundedRect(this.page, { x: MARGIN, y: top - h, width: half, height: h, radius: 10, color: BRAND.paper, borderColor: BRAND.line });
    drawSafeText(this.page, this.fontBold, (o.leftLabel ?? (en ? 'Document verification' : 'Ověření dokumentu')).toUpperCase(), { x: MARGIN + 14, y: top - 20, size: 7, color: BRAND.muted });
    if (o.code) drawSafeText(this.page, this.fontBold, o.code, { x: MARGIN + 14, y: top - 40, size: 13, color: BRAND.greenDark });
    if (o.issuedAt) drawSafeText(this.page, this.font, `${en ? 'Issued on' : 'Datum vystavení'}: ${fmtDate(o.issuedAt, this.lang)}`, { x: MARGIN + 14, y: top - 58, size: 9, color: BRAND.text });
    if (o.leftSignature) {
      const k = Math.min((half - 28) / o.leftSignature.width, 40 / o.leftSignature.height, 1);
      this.page.drawImage(o.leftSignature, { x: MARGIN + 14, y: top - h + 10, width: o.leftSignature.width * k, height: o.leftSignature.height * k });
    } else {
      wrapText(this.font, o.note ?? (en ? `Authenticity can be verified at ${ORG.email}.` : `Pravost lze ověřit na ${ORG.email}.`), 7.5, half - 28)
        .slice(0, 3)
        .forEach((l, i) => drawSafeText(this.page, this.font, l, { x: MARGIN + 14, y: top - 74 - i * 10, size: 7.5, color: BRAND.muted }));
    }

    const rx = MARGIN + half + 14;
    drawRoundedRect(this.page, { x: rx, y: top - h, width: half, height: h, radius: 10, color: BRAND.white, borderColor: BRAND.line });
    drawSafeText(this.page, this.fontBold, (o.rightLabel ?? (en ? 'Stamp and signature' : 'Razítko a podpis')).toUpperCase(), { x: rx + 14, y: top - 20, size: 7, color: BRAND.muted });
    // Razítko vpravo, podpis přes podpisovou linku (obojí s průhledností, poměr stran zachován).
    const fit = (img: PDFImage, maxW: number, maxH: number) => {
      const k = Math.min(maxW / img.width, maxH / img.height, 1);
      return { width: img.width * k, height: img.height * k };
    };
    if (o.stamp) {
      const d = fit(o.stamp, 74, 74);
      this.page.drawImage(o.stamp, { x: rx + half - 14 - d.width, y: top - 16 - d.height, ...d, opacity: 0.92 });
    }
    if (o.signature) {
      const d = fit(o.signature, half * 0.55, 42);
      this.page.drawImage(o.signature, { x: rx + 18, y: top - h + 31, ...d });
    }
    this.page.drawLine({ start: { x: rx + 14, y: top - h + 30 }, end: { x: rx + half - 14, y: top - h + 30 }, thickness: 0.8, color: BRAND.muted, dashArray: [2, 2] });
    drawSafeText(this.page, this.font, o.signer ?? (en ? 'On behalf of the association board' : 'Za výbor spolku'), { x: rx + 14, y: top - h + 16, size: 8, color: BRAND.muted });
    this.y = top - h - 16;
  }

  async save(footer: BrandFooterOptions = {}) {
    finalizeBrandDocument(this.doc, this.assets, { lang: this.lang, ...footer });
    return this.doc.save();
  }
}
