// Sestaví PDF z textového zdroje: node build-manual.mjs [vstup.txt] [výstup.pdf] (výchozí docs/manual-cs.txt → public/cs/manual.pdf) (# název, ## kapitola, "- " odrážka, ostatní odstavec).
import { readFile, writeFile } from 'node:fs/promises';
import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, rgb } from 'pdf-lib';

const [IN = 'docs/manual-cs.txt', OUT = 'public/cs/manual.pdf'] = process.argv.slice(2);
const [W, H, M] = [595.28, 841.89, 56];
const doc = await PDFDocument.create();
doc.registerFontkit(fontkit);
const reg = await doc.embedFont(await readFile('assets/fonts/LiberationSans-Regular.ttf'), { subset: true });
const bold = await doc.embedFont(await readFile('assets/fonts/LiberationSans-Bold.ttf'), { subset: true });
const logo = await readFile('public/logo.png').then((b) => doc.embedPng(b)).catch(() => null);
let page, y;
const fresh = () => { page = doc.addPage([W, H]); y = H - M; };
const wrap = (text, font, size, width) => {
  const out = []; let line = '';
  for (const w of text.split(/\s+/)) {
    const t = line ? `${line} ${w}` : w;
    if (font.widthOfTextAtSize(t, size) > width && line) { out.push(line); line = w; } else line = t;
  }
  return line ? [...out, line] : out;
};
const draw = (text, { font = reg, size = 10.5, indent = 0, gap = 4, color = rgb(0, 0, 0), before = 0 } = {}) => {
  y -= before;
  for (const l of wrap(text, font, size, W - 2 * M - indent)) {
    if (y < M + 20) fresh();
    page.drawText(l, { x: M + indent, y: y - size, size, font, color });
    y -= size * 1.4;
  }
  y -= gap;
};
fresh();
if (logo) page.drawImage(logo, { x: M, y: y - 40, ...logo.scaleToFit(44, 44) });
y -= 56;
for (const raw of (await readFile(IN, 'utf8')).split('\n')) {
  const l = raw.trimEnd();
  if (!l) continue;
  if (l.startsWith('## ')) draw(l.slice(3), { font: bold, size: 14, before: 10, color: rgb(0.02, 0.45, 0.25) });
  else if (l.startsWith('# ')) draw(l.slice(2), { font: bold, size: 22, gap: 8 });
  else if (l.startsWith('- ')) { if (y < M + 20) fresh(); page.drawText('•', { x: M + 4, y: y - 10.5, size: 10.5, font: reg }); draw(l.slice(2), { indent: 16 }); }
  else draw(l);
}
doc.getPages().forEach((p, i, a) => p.drawText(`Pupen · ${i + 1}/${a.length}`, { x: M, y: 28, size: 8, font: reg, color: rgb(0.4, 0.4, 0.4) }));
doc.setTitle('Manuál webu Pupen');
await writeFile(OUT, await doc.save());
console.log('OK', OUT, doc.getPageCount(), 'stran');
