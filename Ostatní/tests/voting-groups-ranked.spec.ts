import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { computeResult, instantRunoff, normalizeTally, questionQuorum } from '../../lib/voting';

const options = ['aaaa', 'bbbb', 'cccc'].map((id) => ({ id, label_cs: id, label_en: id }));
const ranked = { question_type: 'ranked' as const, options };

test('pořadové hlasování přesune hlasy vyřazené volby', () => {
  const ballots = [['aaaa'], ['aaaa'], ['bbbb'], ['bbbb'], ['cccc', 'bbbb']];
  expect(instantRunoff(ballots)).toMatchObject({ winners: ['bbbb'], rounds: 2 });
  const tally = normalizeTally({ participants: 6, ballots: 6, counts: {}, rankings: [...ballots, ['abstain']] });
  expect(tally.counts).toEqual({ aaaa: 2, bbbb: 3, abstain: 1 });
  expect(computeResult(ranked, tally, 0)).toMatchObject({ verdict: 'decided', winners: ['bbbb'] });
});

test('pořadové hlasování: remíza a prázdná urna', () => {
  expect(computeResult(ranked, normalizeTally({ participants: 2, ballots: 2, rankings: [['aaaa'], ['bbbb']] }), 0)).toMatchObject({ verdict: 'tie', tied: true });
  expect(computeResult(ranked, normalizeTally({ participants: 0, ballots: 0, rankings: [] }), 0).verdict).toBe('no_votes');
});

test('kvórum omezeného okruhu se počítá z okruhu', () => {
  expect(questionQuorum({ audience_group: null }, 10)).toBe(10);
  expect(questionQuorum({ audience_group: 'committee', eligible_snapshot: 5 }, 10)).toBe(3);
  expect(questionQuorum({ audience_group: 'committee', eligible_snapshot: 5 }, 0)).toBe(0);
});

test('migrace 029 vynucuje okruh v DB a nové tabulky nejsou čitelné klientem', () => {
  const sql = readFileSync(path.join(process.cwd(), 'supabase/migrations/029_voting_extensions.sql'), 'utf8');
  expect(sql).toContain("raise exception 'not_eligible'");
  expect(sql.match(/enable row level security/g)).toHaveLength(2);
  expect(sql).toContain('revoke all on public.voting_comments from anon, authenticated');
});

test('nové endpointy nejsou veřejné', async ({ request }) => {
  for (const url of ['/api/admin/voting/groups', '/api/voting/comments?question=00000000-0000-0000-0000-000000000000']) {
    // 404 jen dokud není nasazený nový build.
    expect([401, 404], url).toContain((await request.get(url)).status());
  }
});
