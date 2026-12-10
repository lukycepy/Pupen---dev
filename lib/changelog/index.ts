import fs from 'node:fs/promises';
import path from 'node:path';

/**
 * Changelog webu: `data/changelog.json` (verzované, kurátorované) + volitelně `data/changelog.auto.json`
 * (generuje `scripts/sync-changelog.mjs --auto` při nasazení; v .gitignore, aby nešpinil pracovní strom).
 */

export const CHANGE_TYPES = ['added', 'changed', 'fixed', 'removed'] as const;
export type ChangeType = (typeof CHANGE_TYPES)[number];

export const CHANGE_AREAS = ['web', 'events', 'tickets', 'membership', 'finance', 'newsletter', 'trustbox', 'email', 'security', 'admin', 'system'] as const;
export type ChangeArea = (typeof CHANGE_AREAS)[number];

export type ChangeAccess = 'public' | 'member' | 'admin';

export type ChangelogItem = {
  type: ChangeType;
  area: ChangeArea;
  access: ChangeAccess;
  href?: string;
  text: { cs: string; en: string };
};

export type ChangelogRelease = {
  version: string;
  date: string;
  title: { cs: string; en: string };
  items: ChangelogItem[];
  auto?: boolean;
};

export type ChangelogData = {
  meta: { lastCommit?: string | null; updatedAt?: string | null };
  releases: ChangelogRelease[];
};

const asRecord = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const asText = (v: unknown) => {
  const r = asRecord(v);
  const cs = String(r.cs ?? (typeof v === 'string' ? v : '') ?? '').trim();
  const en = String(r.en ?? '').trim() || cs;
  return { cs, en };
};

function normalizeHref(raw: unknown): string | undefined {
  const href = String(raw || '').trim();
  // Jen interní cesty (bez protokolu) → žádné open-redirect / javascript: odkazy.
  if (!href.startsWith('/') || href.startsWith('//')) return undefined;
  return href.slice(0, 200);
}

export function normalizeChangelog(input: unknown): ChangelogData {
  const root = asRecord(input);
  const meta = asRecord(root.meta);
  const releases = (Array.isArray(root.releases) ? root.releases : [])
    .map((rel) => {
      const r = asRecord(rel);
      const version = String(r.version || '').trim();
      const date = String(r.date || '').trim();
      if (!/^v\d+\.\d+\.\d+$/.test(version) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
      const items = (Array.isArray(r.items) ? r.items : [])
        .map((it) => {
          const i = asRecord(it);
          const type = String(i.type) as ChangeType;
          if (!CHANGE_TYPES.includes(type)) return null;
          const area = (CHANGE_AREAS as readonly string[]).includes(String(i.area)) ? (String(i.area) as ChangeArea) : 'web';
          const access: ChangeAccess = i.access === 'admin' || i.access === 'member' ? i.access : 'public';
          const text = asText(i.text);
          if (!text.cs) return null;
          return { type, area, access, href: normalizeHref(i.href), text } satisfies ChangelogItem;
        })
        .filter(Boolean) as ChangelogItem[];
      return { version, date, title: asText(r.title), items, auto: r.auto === true } satisfies ChangelogRelease;
    })
    .filter(Boolean) as ChangelogRelease[];
  return {
    meta: { lastCommit: meta.lastCommit ? String(meta.lastCommit) : null, updatedAt: meta.updatedAt ? String(meta.updatedAt) : null },
    releases,
  };
}

export function compareVersions(a: string, b: string) {
  const pa = a.replace(/^v/, '').split('.').map(Number);
  const pb = b.replace(/^v/, '').split('.').map(Number);
  for (let i = 0; i < 3; i += 1) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  return 0;
}

async function readJson(file: string) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch {
    return null;
  }
}

/** Sloučený changelog seřazený od nejnovější verze (verze v changelog.json mají přednost před auto). */
export async function loadChangelog(): Promise<ChangelogData> {
  const dir = path.join(process.cwd(), 'data');
  const main = normalizeChangelog(await readJson(path.join(dir, 'changelog.json')));
  const auto = normalizeChangelog(await readJson(path.join(dir, 'changelog.auto.json')));
  const known = new Set(main.releases.map((r) => r.version));
  const releases = [...main.releases, ...auto.releases.filter((r) => !known.has(r.version)).map((r) => ({ ...r, auto: true }))].sort(
    (a, b) => compareVersions(b.version, a.version) || b.date.localeCompare(a.date),
  );
  return { meta: auto.meta.lastCommit && auto.releases.length ? auto.meta : main.meta, releases };
}
