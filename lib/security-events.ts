/** SEC-028 / AUT-039: čisté funkce pro bezpečnostní události (bez DB). */
export const SECURITY_EVENT_KINDS = ['login_failed', 'login_alert'] as const;
export type SecurityEventKind = (typeof SECURITY_EVENT_KINDS)[number];

/** Počet neúspěšných pokusů v okně, po kterém se pošle upozornění majiteli účtu. */
export const LOGIN_ALERT_THRESHOLD = 10;
export const LOGIN_ALERT_WINDOW_MS = 15 * 60 * 1000;
/** Nejvýše jedno upozornění na účet za tuto dobu. */
export const LOGIN_ALERT_COOLDOWN_MS = 60 * 60 * 1000;
export const SECURITY_RETENTION_DAYS = 365;

export function shouldAlert(failuresInWindow: number, lastAlertAt: string | null, now = Date.now()): boolean {
  if (failuresInWindow < LOGIN_ALERT_THRESHOLD) return false;
  if (!lastAlertAt) return true;
  return now - Date.parse(lastAlertAt) >= LOGIN_ALERT_COOLDOWN_MS;
}

export type SecurityEventSummary = { failed24h: number; failed7d: number; alerts7d: number; recent: { id: string; kind: SecurityEventKind; created_at: string }[] };
