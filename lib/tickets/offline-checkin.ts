'use client';

import { parseTicketCode } from './token';
import { OFFLINE_HASH_PREFIX, type OfflineManifest, type OfflineManifestTicket, type OfflineScanInput } from './offline-checkin-shared';

/**
 * Offline check-in pro organizátory (např. sál bez signálu). Seznam vstupenek akce a fronta
 * odbavení se drží v IndexedDB (fallback localStorage). Duplicitní sken stejné vstupenky se
 * zablokuje lokálně i bez připojení; fronta se po obnovení spojení odešle na server.
 */

const DB_NAME = 'pupen-checkin';
const STORE = 'kv';
const LS_PREFIX = 'pupen_checkin_v1:';

function openDb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    try {
      if (typeof indexedDB === 'undefined') return resolve(null);
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function kvGet<T>(key: string): Promise<T | null> {
  const db = await openDb();
  if (db) {
    const v = await new Promise<T | null>((resolve) => {
      const tx = db.transaction(STORE, 'readonly');
      const r = tx.objectStore(STORE).get(key);
      r.onsuccess = () => resolve((r.result as T) ?? null);
      r.onerror = () => resolve(null);
    });
    db.close();
    return v;
  }
  try {
    const raw = window.localStorage.getItem(LS_PREFIX + key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

async function kvSet(key: string, value: unknown) {
  const db = await openDb();
  if (db) {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
    db.close();
    return;
  }
  try {
    window.localStorage.setItem(LS_PREFIX + key, JSON.stringify(value));
  } catch {}
}

export type QueuedScan = OfflineScanInput & { name: string; synced?: boolean; syncStatus?: string };

const manifestKey = (eventId: string) => `manifest:${eventId}`;
const queueKey = (eventId: string) => `queue:${eventId}`;

export async function saveManifest(m: OfflineManifest) {
  await kvSet(manifestKey(m.eventId), m);
}

export async function loadManifest(eventId: string) {
  return kvGet<OfflineManifest>(manifestKey(eventId));
}

export async function loadQueue(eventId: string) {
  return (await kvGet<QueuedScan[]>(queueKey(eventId))) || [];
}

export async function saveQueue(eventId: string, q: QueuedScan[]) {
  await kvSet(queueKey(eventId), q.slice(-5000));
}

export function getDeviceId() {
  try {
    let id = window.localStorage.getItem('pupen_checkin_device');
    if (!id) {
      id = (crypto.randomUUID?.() || `${Date.now()}-${Math.random()}`).slice(0, 36);
      window.localStorage.setItem('pupen_checkin_device', id);
    }
    return id;
  } catch {
    return 'unknown';
  }
}

export async function hashTokenForOffline(raw: string) {
  const { token } = parseTicketCode(raw);
  if (!token || typeof crypto === 'undefined' || !crypto.subtle) return null;
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${OFFLINE_HASH_PREFIX}${token}`));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

export type OfflineVerdict =
  | { kind: 'ok'; ticket: OfflineManifestTicket }
  | { kind: 'duplicate'; ticket: OfflineManifestTicket; firstAt: string | null; firstBy: string | null }
  | { kind: 'blocked'; ticket: OfflineManifestTicket; status: string }
  | { kind: 'transferred' }
  | { kind: 'unknown' };

/** Lokální ověření vstupenky proti staženému seznamu + frontě (duplicitní sken = červené varování). */
export function verifyOffline(m: OfflineManifest, queue: QueuedScan[], hash: string | null, rsvpId?: string): OfflineVerdict {
  const ticket = rsvpId ? m.tickets.find((t) => t.rsvpId === rsvpId) : hash ? m.tickets.find((t) => t.hashes.includes(hash)) : undefined;
  if (!ticket) return hash && m.revokedHashes.includes(hash) ? { kind: 'transferred' } : { kind: 'unknown' };
  const queued = queue.find((q) => q.rsvpId === ticket.rsvpId);
  if (ticket.checkedInAt || queued) {
    return { kind: 'duplicate', ticket, firstAt: ticket.checkedInAt || queued?.scannedAt || null, firstBy: ticket.checkedInAt ? ticket.checkedInBy : 'offline' };
  }
  if (ticket.status !== 'confirmed' && ticket.status !== 'paid') return { kind: 'blocked', ticket, status: ticket.status };
  return { kind: 'ok', ticket };
}

export function searchManifest(m: OfflineManifest | null, q: string) {
  const needle = q.trim().toLowerCase();
  if (!m || needle.length < 2) return [];
  return m.tickets.filter((t) => t.name.toLowerCase().includes(needle) || t.email.toLowerCase().includes(needle)).slice(0, 20);
}
