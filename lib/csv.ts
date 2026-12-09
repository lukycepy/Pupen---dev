/**
 * Export CSV čitelný v českém Excelu (i LibreOffice / Google Sheets).
 *
 * - UTF-8 BOM (`﻿`) → Excel pozná UTF-8 a diakritika se nerozbije
 *   (bez BOM čte Excel soubor jako Windows-1250/1252: „Lukáš Čepelák“ → „LukÃ¡Å¡ ÄŒepelÃ¡k“).
 * - Oddělovač `;` → český Excel má jako oddělovač seznamu středník, sloupce se rozdělí samy.
 * - ZÁMĚRNĚ bez řádku `sep=;`: Excel při něm ignoruje BOM a diakritika by se znovu rozbila.
 * - Řádky CRLF, každá hodnota s `;`, `"`, CR/LF nebo okrajovou mezerou v uvozovkách (`"` → `""`).
 * - Ochrana proti CSV/formula injection: text začínající `=`, `+`, `-`, `@`, TAB nebo CR dostane prefix `'`
 *   (čísla jako `-5` nebo `+420…` se nechávají beze změny, pokud jde o čisté číslo).
 *
 * Bez závislostí na serveru → lze použít v klientských komponentách i v route handlerech.
 */

export const CSV_BOM = '﻿';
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

export function escapeCsvCell(value: CsvCell, delimiter: string = CSV_DELIMITER): string {
  let s = cellToString(value).normalize('NFC');
  if (/^[=+\-@\t\r]/.test(s) && !/^[+-]?\d+([.,]\d+)?$/.test(s.trim())) s = `'${s}`;
  const needsQuotes = s.includes(delimiter) || /["\r\n]/.test(s) || /^\s|\s$/.test(s);
  return needsQuotes ? `"${s.replaceAll('"', '""')}"` : s;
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
