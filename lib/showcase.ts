/** Web spolku: sekce rozcestníku a sdílené typy (bez 'use client'). */
export const ENTRY_KINDS = ['project', 'position', 'timeline', 'glossary', 'place', 'page', 'perk'] as const;
export type EntryKind = (typeof ENTRY_KINDS)[number];

/** Adresa sekce → druh záznamů, u textových stránek jejich slug. */
export const SECTIONS = {
  prvaci: { kind: 'page', slug: 'prvaci' },
  slovnicek: { kind: 'glossary' },
  mapa: { kind: 'place' },
  historie: { kind: 'timeline' },
  projekty: { kind: 'project' },
  vyhody: { kind: 'perk', members: true },
  'zapoj-se': { kind: 'position' },
  esport: { kind: 'page', slug: 'esport' },
  senat: { kind: 'page', slug: 'senat' },
  schranka: { kind: 'page', slug: 'schranka' },
} as const satisfies Record<string, { kind: EntryKind; slug?: string; members?: boolean }>;
export type SectionKey = keyof typeof SECTIONS;
export const isSection = (value: string): value is SectionKey => Object.hasOwn(SECTIONS, value);

export type Entry = { id: string; kind: EntryKind; slug: string; title_cs: string; title_en: string; body_cs: string; body_en: string; meta: string; position: number; published: boolean };

export const SEASONS = ['none', 'christmas', 'semester', 'april'] as const;
export type ShowcaseConfig = { season: (typeof SEASONS)[number]; finance_public: boolean; embed: boolean };
export const DEFAULT_SHOWCASE: ShowcaseConfig = { season: 'none', finance_public: false, embed: false };

/** Roční součty po kategoriích; storna se vyruší sama (opačné znaménko). */
export function summarizeFinance(rows: { amount: number | string; category: string }[]) {
  const by = new Map<string, number>();
  for (const r of rows) by.set(r.category, (by.get(r.category) ?? 0) + Math.round(Number(r.amount) * 100));
  const list = [...by].filter(([, v]) => v !== 0).map(([category, v]) => ({ category, amount: v / 100 }));
  return {
    income: list.filter((x) => x.amount > 0).sort((a, b) => b.amount - a.amount),
    expense: list.filter((x) => x.amount < 0).map((x) => ({ ...x, amount: -x.amount })).sort((a, b) => b.amount - a.amount),
  };
}
