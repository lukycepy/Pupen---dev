/**
 * Export CSV čitelný v českém Excelu (i LibreOffice / Google Sheets).
 *
 * - UTF-8 BOM (`\uFEFF`) → Excel pozná UTF-8 a diakritika se nerozbije
 *   (bez BOM čte Excel soubor jako Windows-1250/1252: „Lukáš Čepelák“ → „LukÃ¡Å¡ ÄŒepelÃ¡k“).
 * - Oddělovač `;` → český Excel má jako oddělovač seznamu středník, sloupce se rozdělí samy.
 * - ZÁMĚRNĚ bez řádku `sep=;`: Excel při něm ignoruje BOM a diakritika by se znovu rozbila.
 * - Řádky CRLF, KAŽDÁ hodnota v uvozovkách (`"` → `""`) – čárky, středníky a nové řádky v chybových
 *   zprávách / stack trace tak nemohou posunout sloupce; řídicí znaky se odstraní, buňka se zkrátí na limit Excelu.
 * - Ochrana proti CSV/formula injection: text začínající `=`, `+`, `-`, `@`, TAB nebo CR dostane prefix `'`
 *   (čísla jako `-5` nebo `+420…` se nechávají beze změny, pokud jde o čisté číslo).
 *
 * Bez závislostí na serveru → lze použít v klientských komponentách i v route handlerech.
 */

export const CSV_BOM = '\uFEFF';
export const CSV_DELIMITER = ';';
export const CSV_MIME = 'text/csv;charset=utf-8';

export type CsvCell = string | number | boolean | null | undefined | Date | Record<string, unknown> | unknown[];

function cellToString(value: CsvCell): string {
  if (value == null) return '';
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? '' : value.toISOString();
  if (typeof value === 'boolean') return value ? '1' : '0';
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  }
  return String(value);
}

/** Excel má limit 32 767 znaků na buňku – delší obsah (stack trace, JSON detaily) by „přetekl“ do dalších řádků. */
export const CSV_MAX_CELL_LENGTH = 32_000;

export function escapeCsvCell(value: CsvCell, delimiter: string = CSV_DELIMITER): string {
  void delimiter; // každé pole se uzavírá do uvozovek, oddělovač uvnitř hodnoty je tak vždy bezpečný
  let s = cellToString(value)
    .normalize('NFC')
    // NUL a ostatní řídicí znaky (kromě TAB/CR/LF) Excel zobrazuje jako smetí nebo kvůli nim usekne řádek.
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    // Jednotné konce řádků uvnitř buňky (Excel v uvozovkách zvládne LF; samotné CR rozbíjí řádky).
    .replace(/\r\n?/g, '\n');
  if (s.length > CSV_MAX_CELL_LENGTH) s = `${s.slice(0, CSV_MAX_CELL_LENGTH)}… [zkráceno, ${s.length} znaků]`;
  if (/^[=+\-@\t\r]/.test(s) && !/^[+-]?\d+([.,]\d+)?$/.test(s.trim())) s = `'${s}`;
  // Vždy v uvozovkách: čárky, středníky, uvozovky a nové řádky ve zprávách/stack trace nikdy neposunou sloupce.
  return `"${s.replaceAll('"', '""')}"`;
}

/** Sestaví CSV text (s BOM) z pole řádků. První řádek = záhlaví. */
export function buildCsv(rows: CsvCell[][], opts?: { delimiter?: string; bom?: boolean }): string {
  const delimiter = opts?.delimiter ?? CSV_DELIMITER;
  const body = rows.map((r) => r.map((c) => escapeCsvCell(c, delimiter)).join(delimiter)).join('\r\n');
  return (opts?.bom === false ? '' : CSV_BOM) + body + '\r\n';
}

/** Sestaví CSV z objektů; `columns` určuje pořadí a čitelné názvy sloupců. */
export function buildCsvFromObjects<T extends Record<string, unknown>>(
  items: T[],
  columns: Array<{ key: keyof T & string; label?: string }> | Array<keyof T & string>,
  opts?: { delimiter?: string; bom?: boolean },
): string {
  const cols = (columns as Array<{ key: string; label?: string } | string>).map((c) => (typeof c === 'string' ? { key: c, label: c } : { key: c.key, label: c.label || c.key }));
  return buildCsv([cols.map((c) => c.label), ...items.map((it) => cols.map((c) => it[c.key] as CsvCell))], opts);
}

/** Bezpečný název souboru: odstraní znaky zakázané ve Windows/macOS a doplní příponu .csv. */
export function safeCsvFilename(name: string) {
  const base = String(name || 'export').replace(/[\\/:*?"<>|\r\n]+/g, '_').trim() || 'export';
  return base.toLowerCase().endsWith('.csv') ? base : `${base}.csv`;
}

/** Klientské stažení CSV (prohlížeč). */
export function downloadCsv(filename: string, csv: string) {
  const content = csv.startsWith(CSV_BOM) ? csv : CSV_BOM + csv;
  const blob = new Blob([content], { type: CSV_MIME });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = safeCsvFilename(filename);
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
