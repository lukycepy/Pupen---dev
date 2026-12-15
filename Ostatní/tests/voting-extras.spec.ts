import { test, expect } from '@playwright/test';
import { computeResult, normalizeAttachments, normalizeQuestion, tiebreakChoices, type Tally } from '../../lib/voting';
import { VOTING_TEMPLATES, VOTING_TEMPLATE_KEYS, applyVotingTemplate } from '../../lib/voting-templates';

/** VOT-024/036/037/038: čisté funkce a zabezpečení API. */

const yn = { question_type: 'yes_no_abstain' as const, options: [] };
const tally = (counts: Record<string, number>, participants = 10): Tally => ({ participants, ballots: Object.values(counts).reduce((a, b) => a + b, 0), counts });

test.describe('Rozhodující hlas předsedy (VOT-037)', () => {
  test('rovnost Pro a Proti označí bod jako rovný, bez rozhodnutí platí běžné pravidlo', () => {
    const r = computeResult(yn, tally({ yes: 4, no: 4, abstain: 2 }), 0);
    expect(r.tied).toBe(true);
    expect(r.verdict).toBe('rejected');
    expect(tiebreakChoices(yn, r)).toEqual(['yes', 'no']);
  });

  test('rozhodnutí předsedy určí výsledek a je označeno', () => {
    const yes = computeResult({ ...yn, tiebreak_option: 'yes' }, tally({ yes: 4, no: 4 }), 0);
    expect(yes).toMatchObject({ verdict: 'approved', winners: ['yes'], chairDecided: true });
    expect(yes.tied).toBeUndefined();
    expect(computeResult({ ...yn, tiebreak_option: 'no' }, tally({ yes: 4, no: 4 }), 0)).toMatchObject({ verdict: 'rejected', chairDecided: true });
  });

  test('rovnost bez hlasů Pro nebo bez shody se nepovažuje za remízu', () => {
    expect(computeResult(yn, tally({ yes: 0, no: 0, abstain: 5 }), 0).tied).toBeUndefined();
    expect(computeResult(yn, tally({ yes: 5, no: 3 }), 0).verdict).toBe('approved');
  });

  test('volba z možností: rozhodnout lze jen mezi vítězi', () => {
    const q = { question_type: 'single_choice' as const, options: [{ id: 'aaaa', label_cs: 'A', label_en: '' }, { id: 'bbbb', label_cs: 'B', label_en: '' }, { id: 'cccc', label_cs: 'C', label_en: '' }] };
    const t = tally({ aaaa: 3, bbbb: 3, cccc: 1 });
    const open = computeResult(q, t, 0);
    expect(open).toMatchObject({ verdict: 'tie', tied: true });
    expect(tiebreakChoices(q, open)).toEqual(['aaaa', 'bbbb']);
    expect(computeResult({ ...q, tiebreak_option: 'bbbb' }, t, 0)).toMatchObject({ verdict: 'decided', winners: ['bbbb'], chairDecided: true });
    expect(computeResult({ ...q, tiebreak_option: 'cccc' }, t, 0).verdict).toBe('tie');
  });

  test('neusnášeníschopný bod rozhodnutí nepřijímá', () => {
    expect(computeResult({ ...yn, tiebreak_option: 'yes' }, tally({ yes: 1, no: 1 }, 2), 5).verdict).toBe('inquorate');
  });
});

test.describe('Šablony a přílohy (VOT-038, VOT-024)', () => {
  test('každá šablona má texty v obou jazycích a platný typ', () => {
    for (const key of VOTING_TEMPLATE_KEYS) {
      const t = VOTING_TEMPLATES[key];
      expect(t.title_cs.length).toBeGreaterThan(5);
      expect(t.title_en.length).toBeGreaterThan(5);
      expect(['yes_no_abstain', 'single_choice', 'multiple_choice']).toContain(t.question_type);
    }
  });

  test('volba do výboru je tajná a má prázdné možnosti s unikátními id', () => {
    const f = applyVotingTemplate('committee_election');
    expect(f.is_secret).toBe(true);
    expect(f.options).toHaveLength(3);
    expect(new Set(f.options.map((o) => o.id)).size).toBe(3);
    expect(applyVotingTemplate('approve_expense').is_secret).toBe(false);
  });

  test('přílohy: jen platná uuid, bez duplicit, max 10', () => {
    const id = '11111111-1111-4111-8111-111111111111';
    expect(normalizeAttachments([{ document_id: id }, { document_id: id }, { document_id: 'x' }, null])).toEqual([{ document_id: id }]);
    expect(normalizeAttachments(Array.from({ length: 20 }, (_, i) => ({ document_id: `00000000-0000-4000-8000-0000000000${String(i).padStart(2, '0')}` })))).toHaveLength(10);
    expect(normalizeQuestion({ options: [], max_choices: 1, attachments: 'nesmysl', tiebreak_option: 5 }).attachments).toEqual([]);
  });
});

test.describe('API bez přihlášení', () => {
  const id = '00000000-0000-4000-8000-000000000000';
  test('rozhodnutí předsedy → 401', async ({ request }) => {
    expect((await request.post(`/api/admin/voting/questions/${id}/tiebreak`, { data: { option: 'yes' } })).status()).toBe(401);
  });

  test('archiv hlasování přesměruje na přihlášení nebo je skrytý', async ({ request }) => {
    const res = await request.get('/cs/clen/hlasovani/archiv', { maxRedirects: 0 });
    expect([307, 308, 302, 404]).toContain(res.status());
  });
});
