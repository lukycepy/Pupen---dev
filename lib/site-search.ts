/**
 * Globální vyhledávání (WEB-003, jen přes Ctrl+K): čisté funkce. Data dodává `/api/search` z RLS čtení Modulu 2
 * (skryté moduly se nehledají), takže návštěvník najde jen to, co smí vidět.
 */
export type SearchKind = 'news' | 'events' | 'documents' | 'faq';
export type SearchHit = { kind: SearchKind; title: string; snippet: string; href: string; external?: boolean };
export type SearchCandidate = { kind: SearchKind; title: string; text: string; href: string; external?: boolean };

export const SEARCH_MIN_LENGTH = 2;
export const SEARCH_PER_KIND = 6;

/** Bez diakritiky a velikosti písmen, ať „zpravy“ najde „Zprávy“. */
export function normalizeText(value: string): string {
  return value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

function snippet(text: string, q: string): string {
  const plain = text.replace(/\s+/g, ' ').trim();
  const idx = normalizeText(plain).indexOf(q);
  if (idx < 0) return plain.slice(0, 120);
  const start = Math.max(0, idx - 40);
  return `${start > 0 ? '…' : ''}${plain.slice(start, start + 140)}${start + 140 < plain.length ? '…' : ''}`;
}

/** Shoda v názvu má přednost před shodou v textu; vrací nejvýš SEARCH_PER_KIND výsledků na druh. */
export function matchCandidates(candidates: SearchCandidate[], query: string): SearchHit[] {
  const q = normalizeText(query);
  if (q.length < SEARCH_MIN_LENGTH) return [];
  const scored: { hit: SearchHit; score: number }[] = [];
  for (const c of candidates) {
    const inTitle = normalizeText(c.title).includes(q);
    const inText = !inTitle && normalizeText(c.text).includes(q);
    if (!inTitle && !inText) continue;
    scored.push({ score: inTitle ? 2 : 1, hit: { kind: c.kind, title: c.title, snippet: inTitle ? c.text.replace(/\s+/g, ' ').trim().slice(0, 120) : snippet(c.text, q), href: c.href, external: c.external } });
  }
  scored.sort((a, b) => b.score - a.score);
  const perKind = new Map<SearchKind, number>();
  return scored
    .filter(({ hit }) => {
      const n = perKind.get(hit.kind) ?? 0;
      perKind.set(hit.kind, n + 1);
      return n < SEARCH_PER_KIND;
    })
    .map((s) => s.hit);
}
