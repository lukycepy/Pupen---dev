/**
 * Bezpečný Markdown-podobný formát textů z adminu (WEB-042). Nikdy nevzniká HTML: parser vrací strom bloků,
 * React ho vykreslí a escapuje. Podporuje: `## ` / `### ` nadpisy, odrážky `- `, číslované `1. `, citaci `> `,
 * oddělovač `---`, **tučné**, *kurzívu*, `kód`, odkazy [text](https://…), obrázky ![popis](https://…)
 * (více za sebou = galerie), tlačítko [[Text|https://…]] a upozornění `:::info` / `:::warning` / `:::success` … `:::`.
 */
export type Inline =
  | { t: 'text'; v: string }
  | { t: 'bold' | 'italic' | 'code'; v: string }
  | { t: 'link'; v: string; href: string };

export type Block =
  | { t: 'h2' | 'h3'; id: string; inline: Inline[] }
  | { t: 'p'; lines: Inline[][] }
  | { t: 'ul' | 'ol'; items: Inline[][] }
  | { t: 'quote'; lines: Inline[][] }
  | { t: 'hr' }
  | { t: 'button'; label: string; href: string }
  | { t: 'gallery'; images: Array<{ alt: string; src: string }> }
  | { t: 'callout'; tone: 'info' | 'warning' | 'success'; blocks: Block[] };

const SAFE_HREF = '(?:https:\\/\\/|mailto:|\\/)[^\\s)\\]|]{1,500}';
const INLINE_RE = new RegExp(
  `\\[([^\\]]{1,200})\\]\\((${SAFE_HREF})\\)|\\*\\*([^*]{1,300})\\*\\*|\\*([^*\\s][^*]{0,298})\\*|\`([^\`]{1,200})\``,
  'g',
);
const IMAGE_RE = /^!\[([^\]]{0,200})\]\((https:\/\/[^\s)]{1,500})\)$/;
const BUTTON_RE = new RegExp(`^\\[\\[([^\\]|]{1,100})\\|(${SAFE_HREF})\\]\\]$`);
const CALLOUT_RE = /^:::(info|warning|success)[ \t]*\n([\s\S]*?)\n:::[ \t]*$/gm;

export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  let last = 0;
  for (const m of text.matchAll(INLINE_RE)) {
    const start = m.index ?? 0;
    if (start > last) out.push({ t: 'text', v: text.slice(last, start) });
    if (m[1] !== undefined) out.push({ t: 'link', v: m[1], href: m[2] });
    else if (m[3] !== undefined) out.push({ t: 'bold', v: m[3] });
    else if (m[4] !== undefined) out.push({ t: 'italic', v: m[4] });
    else out.push({ t: 'code', v: m[5] });
    last = start + m[0].length;
  }
  if (last < text.length) out.push({ t: 'text', v: text.slice(last) });
  return out;
}

export function slugifyHeading(text: string): string {
  return (
    text
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'sekce'
  );
}

/** Prostý text bez značek (doba čtení, náhledy). */
export function stripMarkup(text: string): string {
  return text
    .replace(/^:::\w*[ \t]*$/gm, '')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[\[([^\]|]*)\|[^\]]*\]\]/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^#{2,3} /gm, '')
    .replace(/^(?:[-*] |\d+\. |> )/gm, '')
    .replace(/(\*\*|\*|`)/g, '')
    .replace(/^---$/gm, '');
}

export function readingMinutes(text: string, wordsPerMinute = 200): number {
  const words = stripMarkup(text).split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / wordsPerMinute));
}

type Counter = Map<string, number>;

function headingId(text: string, counter: Counter): string {
  const base = slugifyHeading(text);
  const n = counter.get(base) ?? 0;
  counter.set(base, n + 1);
  return n ? `${base}-${n + 1}` : base;
}

function parseChunk(chunk: string, counter: Counter): Block[] {
  const blocks: Block[] = [];
  for (const raw of chunk.replace(/\r\n/g, '\n').split(/\n{2,}/)) {
    const block = raw.trim();
    if (!block) continue;
    if (block === '---') {
      blocks.push({ t: 'hr' });
      continue;
    }
    const heading = /^(#{2,3}) (.+)$/.exec(block);
    if (heading && !block.includes('\n')) {
      const text = heading[2].trim();
      blocks.push({ t: heading[1].length === 2 ? 'h2' : 'h3', id: headingId(stripMarkup(text), counter), inline: parseInline(text) });
      continue;
    }
    const button = BUTTON_RE.exec(block);
    if (button) {
      blocks.push({ t: 'button', label: button[1].trim(), href: button[2] });
      continue;
    }
    const lines = block.split('\n');
    if (lines.every((l) => IMAGE_RE.test(l.trim()))) {
      blocks.push({ t: 'gallery', images: lines.map((l) => ({ alt: (IMAGE_RE.exec(l.trim()) as RegExpExecArray)[1], src: (IMAGE_RE.exec(l.trim()) as RegExpExecArray)[2] })) });
      continue;
    }
    if (lines.every((l) => /^[-*] /.test(l))) {
      blocks.push({ t: 'ul', items: lines.map((l) => parseInline(l.slice(2))) });
      continue;
    }
    if (lines.every((l) => /^\d{1,3}\. /.test(l))) {
      blocks.push({ t: 'ol', items: lines.map((l) => parseInline(l.replace(/^\d{1,3}\. /, ''))) });
      continue;
    }
    if (lines.every((l) => l.startsWith('>'))) {
      blocks.push({ t: 'quote', lines: lines.map((l) => parseInline(l.replace(/^>\s?/, ''))) });
      continue;
    }
    blocks.push({ t: 'p', lines: lines.map(parseInline) });
  }
  return blocks;
}

export function parseBlocks(text: string): Block[] {
  const counter: Counter = new Map();
  const source = text.replace(/\r\n/g, '\n');
  const blocks: Block[] = [];
  let last = 0;
  for (const m of source.matchAll(CALLOUT_RE)) {
    const start = m.index ?? 0;
    blocks.push(...parseChunk(source.slice(last, start), counter));
    blocks.push({ t: 'callout', tone: m[1] as 'info' | 'warning' | 'success', blocks: parseChunk(m[2], counter) });
    last = start + m[0].length;
  }
  blocks.push(...parseChunk(source.slice(last), counter));
  return blocks;
}

export type Heading = { id: string; text: string };

/** Nadpisy 2. úrovně pro obsah (TOC). */
export function headingsOf(blocks: Block[]): Heading[] {
  const out: Heading[] = [];
  const walk = (list: Block[]) => {
    for (const b of list) {
      if (b.t === 'h2') out.push({ id: b.id, text: b.inline.map((i) => i.v).join('') });
      else if (b.t === 'callout') walk(b.blocks);
    }
  };
  walk(blocks);
  return out;
}

export const TOC_MIN_HEADINGS = 3;
