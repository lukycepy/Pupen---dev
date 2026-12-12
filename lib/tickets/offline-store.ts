/**
 * Offline úložiště vstupenek v zařízení (localStorage). Ukládá jen vlastní vstupenky
 * přihlášeného člena: název akce, token, podepsaný obsah QR a hotový QR obrázek (data URL),
 * aby šla vstupenka u vstupu otevřít i bez signálu (stránka /offline, kterou předkešuje SW).
 */
export const OFFLINE_TICKETS_KEY = 'pupen_offline_tickets_v1';
const MAX_TICKETS = 10;
/** Vstupenky s vypršelou platností držíme ještě 2 dny (akce přes půlnoc apod.). */
const GRACE_MS = 2 * 86_400_000;

export type OfflineTicket = {
  token: string;
  title: string;
  status: string | null;
  expiresAt: string | null;
  payload: string;
  qrDataUrl: string;
  savedAt: string;
};

const isTicket = (v: unknown): v is OfflineTicket => {
  const t = v as OfflineTicket;
  return !!t && typeof t.token === 'string' && typeof t.qrDataUrl === 'string' && t.qrDataUrl.startsWith('data:image/');
};

const notExpired = (t: OfflineTicket, now = Date.now()) => {
  if (!t.expiresAt) return true;
  const ms = Date.parse(t.expiresAt);
  return !Number.isFinite(ms) || ms + GRACE_MS > now;
};

export function listOfflineTickets(): OfflineTicket[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(OFFLINE_TICKETS_KEY);
    const arr = raw ? (JSON.parse(raw) as unknown[]) : [];
    return Array.isArray(arr) ? arr.filter(isTicket).filter((t) => notExpired(t)) : [];
  } catch {
    return [];
  }
}

export function getOfflineTicket(token: string): OfflineTicket | null {
  return listOfflineTickets().find((t) => t.token === token) || null;
}

export function saveOfflineTicket(ticket: Omit<OfflineTicket, 'savedAt'>): boolean {
  if (typeof window === 'undefined' || !isTicket({ ...ticket, savedAt: '' })) return false;
  // Zrušené vstupenky do zařízení neukládáme a případnou starou kopii odstraníme.
  if (ticket.status === 'cancelled') {
    removeOfflineTicket(ticket.token);
    return false;
  }
  try {
    const rest = listOfflineTickets().filter((t) => t.token !== ticket.token);
    const next = [{ ...ticket, savedAt: new Date().toISOString() }, ...rest].slice(0, MAX_TICKETS);
    window.localStorage.setItem(OFFLINE_TICKETS_KEY, JSON.stringify(next));
    return true;
  } catch {
    return false; // plné úložiště / anonymní režim
  }
}

export function removeOfflineTicket(token: string) {
  if (typeof window === 'undefined') return;
  try {
    const next = listOfflineTickets().filter((t) => t.token !== token);
    window.localStorage.setItem(OFFLINE_TICKETS_KEY, JSON.stringify(next));
  } catch {}
}
