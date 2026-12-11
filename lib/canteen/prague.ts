const TZ = 'Europe/Prague';

/** Dnešní datum (YYYY-MM-DD) v Europe/Prague. */
export function pragueToday(now: Date = new Date()): string {
  return now.toLocaleDateString('sv-SE', { timeZone: TZ });
}

/** Je v Europe/Prague sobota nebo neděle? */
export function isPragueWeekend(now: Date = new Date()): boolean {
  const d = new Intl.DateTimeFormat('en-US', { timeZone: TZ, weekday: 'short' }).format(now);
  return d === 'Sat' || d === 'Sun';
}
