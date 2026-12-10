/**
 * Klasifikace klientských chybových hlášení (sdílené: ErrorReporter, /api/log/error, LogsTab).
 * Bez závislostí → lze importovat na klientu i na serveru.
 */

/** Neškodný šum prohlížeče – nejde o chybu aplikace, neukládá se / v UI se skrývá. */
const BROWSER_NOISE_PATTERNS: RegExp[] = [
  // View Transitions API: přechod přeskočen (nová navigace) nebo přerušen (skrytý panel / „Document hidden“).
  /Transition was skipped/i,
  /Transition was aborted because of invalid state/i,
  /ViewTransition.*(skipped|aborted)/i,
  /^(InvalidStateError|AbortError):.*(ViewTransition|Document hidden)/i,
  // ResizeObserver: prohlížeč jen odložil notifikace do dalšího snímku (specifikací povolené chování).
  /ResizeObserver loop (limit exceeded|completed with undelivered notifications)/i,
  // Chyby skriptů z cizího originu bez detailu (rozšíření prohlížeče, reklamní/měřicí skripty).
  /^Script error\.?$/i,
];

export function isBrowserNoiseMessage(message: unknown) {
  const m = String(message || '').trim();
  if (!m) return false;
  return BROWSER_NOISE_PATTERNS.some((re) => re.test(m));
}

/**
 * Obnovitelná chyba hydratace Reactu (#418/#423/#425 = server HTML ≠ klient).
 * React ji sám opraví překreslením na klientu – stránka funguje dál. Typicky vzniká při nasazení
 * (build přepisuje `.next`, zatímco běží starý proces) nebo když rozšíření prohlížeče upraví DOM
 * před hydratací (správci hesel na přihlašovacím formuláři, překladače).
 */
export function isRecoverableHydrationError(message: unknown) {
  const m = String(message || '');
  return /Minified React error #(418|423|425)\b/.test(m) || /Hydration failed|hydrat(ion|ing).*(mismatch|didn't match)/i.test(m);
}
