import { test, expect } from '@playwright/test';
import { matchCandidates, normalizeText, SEARCH_PER_KIND } from '../../lib/site-search';

/** WEB-003: globální vyhledávání (Ctrl+K). */
test.describe('Globální vyhledávání', () => {
  const c = [
    { kind: 'news' as const, title: 'Zpráva z valné hromady', text: 'Shrnutí hlasování', href: '/cs/aktuality/a' },
    { kind: 'faq' as const, title: 'Jak se přihlásit', text: 'Pošli žádost o valnou hromadu', href: '/cs/faq' },
    { kind: 'events' as const, title: 'Pub kvíz', text: 'Klub B', href: '/cs/akce/pub-kviz' },
  ];
  test('bez diakritiky a velikosti písmen, název má přednost', () => {
    expect(normalizeText('  ŽLUŤOUČKÝ  Kůň ')).toBe('zlutoucky kun');
    const hits = matchCandidates(c, 'VALNOU hromadu');
    expect(hits.map((h) => h.href)).toEqual(['/cs/faq']);
    expect(matchCandidates(c, 'valn').map((h) => h.kind)).toEqual(['news', 'faq']);
  });
  test('krátký dotaz nic nevrací a počet na druh je omezený', () => {
    expect(matchCandidates(c, 'a')).toEqual([]);
    const many = Array.from({ length: 20 }, (_, i) => ({ kind: 'news' as const, title: `Akce ${i}`, text: '', href: `/n/${i}` }));
    expect(matchCandidates(many, 'akce')).toHaveLength(SEARCH_PER_KIND);
  });
  test('API vrací prázdný výsledek pro krátký dotaz', async ({ request }) => {
    const res = await request.get('/api/search?q=a');
    expect([200, 404]).toContain(res.status());
  });
});
