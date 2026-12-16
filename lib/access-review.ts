/** SEC-038: semestrální revize oprávnění v administraci. Čisté funkce, záznam o poslední revizi je v `site_settings`. */
export const ACCESS_REVIEW_KEY = 'security.access_review';
/** Po kolika měsících se revize považuje za zpožděnou (semestr). */
export const ACCESS_REVIEW_MONTHS = 6;

export type AccessReviewRecord = { at: string | null; by: string | null; reviewed: number };

export function parseAccessReview(value: unknown): AccessReviewRecord {
  const o = value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  const at = typeof o.at === 'string' && !Number.isNaN(Date.parse(o.at)) ? new Date(o.at).toISOString() : null;
  return { at, by: typeof o.by === 'string' ? o.by : null, reviewed: typeof o.reviewed === 'number' ? o.reviewed : 0 };
}

/** Revize je splatná, pokud nikdy neproběhla nebo je starší než ACCESS_REVIEW_MONTHS. */
export function accessReviewDue(at: string | null, now = Date.now()): boolean {
  if (!at) return true;
  const due = new Date(at);
  due.setMonth(due.getMonth() + ACCESS_REVIEW_MONTHS);
  return now >= due.getTime();
}

/** Dní od posledního přihlášení (null = nikdy). */
export function daysSince(iso: string | null | undefined, now = Date.now()): number | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? null : Math.max(0, Math.floor((now - t) / 86_400_000));
}

/** Účet ke zvážení odebrání přístupu: neaktivní nebo bez přihlášení déle než `staleDays`. */
export function isStaleAccess(lastSignInDays: number | null, isActive: boolean, staleDays = 90): boolean {
  return !isActive || lastSignInDays === null || lastSignInDays > staleDays;
}
