import fs from 'node:fs/promises';
import path from 'node:path';
import { getServerSupabase } from '@/lib/supabase-server';

/**
 * Changelog webu: `data/changelog.json` (verzované, kurátorované) + volitelně `data/changelog.auto.json`
 * (generuje `scripts/sync-changelog.mjs --auto` při nasazení; v .gitignore, aby nešpinil pracovní strom)
 * + dynamické záznamy z DB tabulky `changelog_entries` (např. dokončené položky roadmapy).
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
  /** Vydání složené jen z DB záznamů (changelog_entries). */
  dynamic?: boolean;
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

type DbEntry = {
  entry_date: string;
  version: string | null;
  type: string;
  area: string;
  access: string;
  text_cs: string;
  text_en: string;
  href: string | null;
  created_at: string;
};

const DB_CACHE_TTL_MS = 30_000;
let dbCache: { atMs: number; entries: DbEntry[] } | null = null;

/** Po zápisu do changelog_entries (admin API) – další načtení jde rovnou do DB. */
export function invalidateChangelogCache() {
  dbCache = null;
}

/** Publikované DB záznamy; při nedostupné DB (build bez DB, výpadek) prázdný seznam. */
async function loadDbEntries(): Promise<DbEntry[]> {
  if (dbCache && Date.now() - dbCache.atMs < DB_CACHE_TTL_MS) return dbCache.entries;
  try {
    const res = await getServerSupabase()
      .from('changelog_entries')
      .select('entry_date, version, type, area, access, text_cs, text_en, href, created_at')
      .eq('is_published', true)
      .order('entry_date', { ascending: true })
      .order('created_at', { ascending: true })
      .limit(1000)
      .abortSignal(AbortSignal.timeout(4000));
    if (res.error) throw res.error;
    dbCache = { atMs: Date.now(), entries: (res.data || []) as DbEntry[] };
  } catch (error) {
    console.warn('[changelog] DB entries unavailable:', error instanceof Error ? error.message : error);
    dbCache = { atMs: Date.now(), entries: [] };
  }
  return dbCache.entries;
}

function bumpPatch(version: string) {
  const [a, b, c] = version.replace(/^v/, '').split('.').map(Number);
  return `v${a || 0}.${b || 0}.${(c || 0) + 1}`;
}

const formatTitle = (ymd: string) => {
  const [y, m, d] = ymd.split('-').map(Number);
  return { cs: `Aktualizace ${d}. ${m}. ${y}`, en: `Update ${ymd}` };
};

/**
 * Sloučení DB záznamů do vydání ze souborů:
 *  - záznam s verzí → do vydání té verze (existuje-li),
 *  - jinak do vydání se stejným datem,
 *  - jinak nové „dynamické“ vydání pro dané datum s verzí odvozenou z posledního starší vydání (+1 patch).
 */
export function mergeDbEntries(releases: ChangelogRelease[], entries: DbEntry[]): ChangelogRelease[] {
  const out = releases.map((r) => ({ ...r, items: [...r.items] }));
  const pending = new Map<string, { date: string; version: string | null; items: ChangelogItem[] }>();
  for (const e of entries) {
    const normalized = normalizeChangelog({
      releases: [{ version: 'v0.0.0', date: e.entry_date, items: [{ type: e.type, area: e.area, access: e.access, href: e.href, text: { cs: e.text_cs, en: e.text_en } }] }],
    }).releases[0]?.items[0];
    if (!normalized) continue;
    const target = (e.version && out.find((r) => r.version === e.version)) || (!e.version ? out.find((r) => r.date === e.entry_date) : undefined);
    if (target) {
      target.items.push(normalized);
      continue;
    }
    const key = e.version || e.entry_date;
    const bucket = pending.get(key) || { date: e.entry_date, version: e.version, items: [] };
    bucket.items.push(normalized);
    pending.set(key, bucket);
  }
  const used = new Set(out.map((r) => r.version));
  for (const b of Array.from(pending.values()).sort((x, y) => x.date.localeCompare(y.date))) {
    let version = b.version;
    if (!version) {
      const older = [...out].filter((r) => r.date <= b.date).sort((x, y) => compareVersions(y.version, x.version))[0];
      version = bumpPatch(older?.version || 'v0.0.0');
      while (used.has(version)) version = bumpPatch(version);
    }
    used.add(version);
    out.push({ version, date: b.date, title: formatTitle(b.date), items: b.items, dynamic: true });
  }
  return out.sort((a, b) => b.date.localeCompare(a.date) || compareVersions(b.version, a.version));
}

/** Sloučený changelog seřazený od nejnovějšího vydání (verze v changelog.json mají přednost před auto). */
export async function loadChangelog(): Promise<ChangelogData> {
  const dir = path.join(process.cwd(), 'data');
  const main = normalizeChangelog(await readJson(path.join(dir, 'changelog.json')));
  const auto = normalizeChangelog(await readJson(path.join(dir, 'changelog.auto.json')));
  const known = new Set(main.releases.map((r) => r.version));
  const fileReleases = [...main.releases, ...auto.releases.filter((r) => !known.has(r.version)).map((r) => ({ ...r, auto: true }))];
  const releases = mergeDbEntries(fileReleases, await loadDbEntries());
  return { meta: auto.meta.lastCommit && auto.releases.length ? auto.meta : main.meta, releases };
}
