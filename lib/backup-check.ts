import { readFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';

export type BackupHealth = {
  /** none = žádný záznam, ok = čerstvá a v pořádku, stale = starší než limit, failed = poslední běh selhal, small = podezřele malá. */
  state: 'none' | 'ok' | 'stale' | 'failed' | 'small';
  ageHours: number | null;
  sizeBytes: number | null;
  lastAt: string | null;
};

export const BACKUP_MAX_AGE_HOURS = 26;
export const BACKUP_MIN_BYTES = 10_000;

/** Čistá logika stavu (testovatelná): z posledního záznamu logu, velikosti a stáří. */
export function evaluateBackup(entry: { at: string; ok: boolean } | null, sizeBytes: number | null, now = Date.now()): BackupHealth {
  if (!entry) return { state: 'none', ageHours: null, sizeBytes, lastAt: null };
  const ageHours = Math.max(0, Math.round(((now - Date.parse(entry.at)) / 3_600_000) * 10) / 10);
  const state = !entry.ok ? 'failed' : ageHours > BACKUP_MAX_AGE_HOURS ? 'stale' : sizeBytes !== null && sizeBytes < BACKUP_MIN_BYTES ? 'small' : 'ok';
  return { state, ageHours, sizeBytes, lastAt: entry.at };
}

/** Čte `backup-log.jsonl` (výstup `npm run backup:run`) a velikost nejnovějšího souboru v BACKUP_DIR. Chyba čtení = 'none'. */
export async function checkBackup(): Promise<BackupHealth> {
  const dir = process.env.BACKUP_DIR || path.join(process.cwd(), 'ops', 'backup-artifacts');
  try {
    const lines = (await readFile(path.join(dir, 'backup-log.jsonl'), 'utf8')).trim().split('\n').filter(Boolean).slice(-50);
    let entry: { at: string; ok: boolean } | null = null;
    for (const line of lines.reverse()) {
      try {
        const o = JSON.parse(line) as { at?: string; ok?: boolean; type?: string };
        if (o.type === 'backup_run' && typeof o.at === 'string' && Number.isFinite(Date.parse(o.at))) {
          entry = { at: o.at, ok: o.ok === true };
          break;
        }
      } catch {
        /* poškozený řádek se přeskočí */
      }
    }
    let size: number | null = null;
    let newest = 0;
    for (const name of await readdir(dir)) {
      if (name === 'backup-log.jsonl') continue;
      const s = await stat(path.join(dir, name));
      if (s.isFile() && s.mtimeMs > newest) {
        newest = s.mtimeMs;
        size = s.size;
      }
    }
    return evaluateBackup(entry, size);
  } catch {
    return evaluateBackup(null, null);
  }
}
