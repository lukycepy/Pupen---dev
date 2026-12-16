import { readFile } from 'node:fs/promises';
import path from 'node:path';

export type DeployDay = { date: string; areas: string[]; migrations: string[] };

/** Čte soubor generovaný před buildem (scripts/deploy-changelog.mjs); chybějící soubor = prázdný seznam. */
export async function readDeployChangelog(): Promise<DeployDay[]> {
  try {
    const data = JSON.parse(await readFile(path.join(process.cwd(), 'data', 'deploy-changelog.json'), 'utf8'));
    return Array.isArray(data) ? (data as DeployDay[]) : [];
  } catch {
    return [];
  }
}
