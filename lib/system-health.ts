import { statfs } from 'node:fs/promises';
import os from 'node:os';

export type SystemHealth = { diskUsedPct: number | null; ramUsedPct: number; state: 'ok' | 'warn' };
export const RESOURCE_WARN_PCT = 80;

/** Čistá logika: varování při využití disku nebo RAM nad 80 %. */
export function resourceState(diskUsedPct: number | null, ramUsedPct: number): SystemHealth['state'] {
  return (diskUsedPct ?? 0) > RESOURCE_WARN_PCT || ramUsedPct > RESOURCE_WARN_PCT ? 'warn' : 'ok';
}

/** Využití disku (oddíl s aplikací) a RAM serveru v procentech; žádné cesty ani názvy se nevracejí. */
export async function readSystemHealth(): Promise<SystemHealth> {
  let disk: number | null = null;
  try {
    const fs = await statfs(process.cwd());
    disk = Math.round((1 - fs.bavail / fs.blocks) * 100);
  } catch {
    disk = null;
  }
  const ram = Math.round((1 - os.freemem() / os.totalmem()) * 100);
  return { diskUsedPct: disk, ramUsedPct: ram, state: resourceState(disk, ram) };
}
