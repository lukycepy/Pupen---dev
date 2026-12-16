import { inflateRawSync } from 'node:zlib';

/** Převod .docx na Markdown (AUT-046): nadpisy, odrážky, tučné písmo a odstavce. Bez externí knihovny. */
const MAX_XML = 5 * 1024 * 1024;

export function readZipEntry(zip: Buffer, wanted: string): Buffer | null {
  let end = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 65557); i--) if (zip.readUInt32LE(i) === 0x06054b50) { end = i; break; }
  if (end < 0) return null;
  let at = zip.readUInt32LE(end + 16);
  for (let n = zip.readUInt16LE(end + 10); n > 0 && at + 46 <= zip.length; n--) {
    const method = zip.readUInt16LE(at + 10);
    const size = zip.readUInt32LE(at + 20);
    const nameLength = zip.readUInt16LE(at + 28);
    const local = zip.readUInt32LE(at + 42);
    if (zip.toString('utf8', at + 46, at + 46 + nameLength) === wanted) {
      const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
      const data = zip.subarray(start, start + size);
      if (method === 0) return data.length <= MAX_XML ? data : null;
      return method === 8 ? inflateRawSync(data, { maxOutputLength: MAX_XML }) : null;
    }
    at += 46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
  }
  return null;
}

const unescapeXml = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

export function docxToMarkdown(file: Buffer): string | null {
  const xml = readZipEntry(file, 'word/document.xml')?.toString('utf8');
  if (!xml) return null;
  const out: string[] = [];
  for (const [p] of xml.matchAll(/<w:p[ >][\s\S]*?<\/w:p>/g)) {
    let text = '';
    for (const [run] of p.matchAll(/<w:r[ >][\s\S]*?<\/w:r>/g)) {
      const part = unescapeXml([...run.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>|<w:(tab|br)\/>/g)].map((m) => m[1] ?? (m[2] === 'br' ? '\n' : ' ')).join(''));
      text += /<w:b(?: w:val="(?:true|1)")?\/>/.test(run) && part.trim() ? `**${part}**` : part;
    }
    text = text.replace(/\*\*\*\*/g, '').trim();
    if (!text) continue;
    const heading = p.match(/<w:pStyle w:val="(?:Heading|Nadpis)(\d)"/)?.[1];
    if (heading) out.push(`${'#'.repeat(Math.min(Number(heading) + 1, 4))} ${text.replace(/\*\*/g, '')}`);
    else if (p.includes('<w:numPr>')) out.push(`- ${text}`);
    else out.push(text);
  }
  return out.join('\n\n').replace(/^(- .*)\n\n(?=- )/gm, '$1\n');
}
