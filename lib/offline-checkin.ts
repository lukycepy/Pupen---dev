import type { CheckInResult, CustomAnswers, RegistrationStatus } from '@/lib/registrations';

/** Offline režim čtečky (EVT-012): seznam a fronta odbavení uložené v prohlížeči, bez e-mailů a tokenů (jen SHA-256). */
export type OfflineRow = {
  id: string;
  full_name: string;
  status: RegistrationStatus;
  variable_symbol: string | null;
  custom_answers: CustomAnswers;
  checked_in_at: string | null;
  token_hash: string;
};
export type QueuedCheckIn = { registration_id: string; at: string };
export type OfflineStore = { savedAt: string; rows: OfflineRow[]; queue: QueuedCheckIn[] };

export const OFFLINE_MAX_AGE_MS = 48 * 3600_000;

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Stejné vyhodnocení jako server, jen nad uloženým seznamem. Platný vstup se zařadí do fronty. */
export function offlineCheckIn(store: OfflineStore, match: { id: string } | { hash: string }, now = new Date()): { result: CheckInResult; row: OfflineRow | null; store: OfflineStore } {
  const row = store.rows.find((r) => ('id' in match ? r.id === match.id : r.token_hash === match.hash)) ?? null;
  if (!row) return { result: 'invalid', row: null, store };
  if (row.checked_in_at) return { result: 'already', row, store };
  if (row.status !== 'confirmed') {
    const result: CheckInResult = row.status === 'pending_payment' ? 'unpaid' : row.status === 'waitlist' ? 'waitlist' : 'cancelled';
    return { result, row, store };
  }
  const at = now.toISOString();
  const updated = { ...row, checked_in_at: at };
  return {
    result: 'ok',
    row: updated,
    store: { ...store, rows: store.rows.map((r) => (r.id === row.id ? updated : r)), queue: [...store.queue, { registration_id: row.id, at }] },
  };
}

const key = (eventId: string) => `pupen_checkin_${eventId}`;

export function loadOffline(eventId: string): OfflineStore | null {
  try {
    const store = JSON.parse(localStorage.getItem(key(eventId)) || 'null') as OfflineStore | null;
    if (!store || !Array.isArray(store.rows) || !Array.isArray(store.queue)) return null;
    // Prošlý seznam bez neodeslaných odbavení se v zařízení nenechává.
    if (!store.queue.length && Date.now() - Date.parse(store.savedAt) > OFFLINE_MAX_AGE_MS) {
      localStorage.removeItem(key(eventId));
      return null;
    }
    return store;
  } catch {
    return null;
  }
}

export function saveOffline(eventId: string, store: OfflineStore): void {
  try {
    localStorage.setItem(key(eventId), JSON.stringify(store));
  } catch {
    // Plné nebo zakázané úložiště: čtečka funguje dál online.
  }
}
