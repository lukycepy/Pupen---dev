import { getDocumentProxy } from 'unpdf';

/**
 * Text z PDF harmonogramu po řádcích (CAL-006). Lokálně přes unpdf (pdf.js), bez externí služby (CUST-005).
 * Řádky se skládají podle polohy textu (stejná výška = jeden řádek, zleva doprava), takže i tabulka
 * „datum | událost“ dá jeden řádek s datem i názvem. Skenované PDF bez textové vrstvy vrátí prázdné stránky.
 */
export const PDF_MAX_PAGES = 60;

type TextItem = { str: string; transform: number[]; width?: number };

export async function pdfToLines(buffer: Buffer): Promise<string[]> {
  const pdf = await getDocumentProxy(new Uint8Array(buffer));
  const pages: string[] = [];
  const count = Math.min(pdf.numPages, PDF_MAX_PAGES);
  for (let n = 1; n <= count; n += 1) {
    const page = await pdf.getPage(n);
    const content = await page.getTextContent();
    const rows: Array<{ y: number; items: Array<{ x: number; text: string }> }> = [];
    for (const raw of content.items as unknown[]) {
      const item = raw as TextItem;
      if (typeof item.str !== 'string' || !item.str.trim() || !Array.isArray(item.transform)) continue;
      const x = item.transform[4] ?? 0;
      const y = item.transform[5] ?? 0;
      let row = rows.find((r) => Math.abs(r.y - y) <= 2.5);
      if (!row) {
        row = { y, items: [] };
        rows.push(row);
      }
      row.items.push({ x, text: item.str });
    }
    rows.sort((a, b) => b.y - a.y);
    pages.push(
      rows
        .map((r) =>
          r.items
            .sort((a, b) => a.x - b.x)
            .map((i) => i.text.trim())
            .join(' ')
            .replace(/\s+/g, ' ')
            .trim(),
        )
        .filter(Boolean)
        .join('\n'),
    );
  }
  return pages;
}
