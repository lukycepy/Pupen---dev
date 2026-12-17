import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { parsePhoneCsv, parseQuiz, quizScores } from '../../lib/board';
import { expectNotPublic } from './not-public';

test('kvíz: bloky otázek s jednou správnou odpovědí', () => {
  expect(parseQuiz('Kolik je 1+1?\n*2\n3\n\nBarva trávy?\nrudá\n*zelená')).toEqual([{ q: 'Kolik je 1+1?', options: ['2', '3'], correct: 0 }, { q: 'Barva trávy?', options: ['rudá', 'zelená'], correct: 1 }]);
  for (const bad of ['', 'Bez správné\na\nb', 'Dvě správné\n*a\n*b', 'Jedna možnost\n*a']) expect(parseQuiz(bad), bad).toBeNull();
});

test('kvíz: skóre nepočítá neodhalenou otázku', () => {
  const q = parseQuiz('A?\n*x\ny\n\nB?\nx\n*y')!;
  const players = [{ id: '1', name: 'Alfa' }, { id: '2', name: 'Beta' }];
  const answers = [{ player_id: '2', question: 0, choice: 0 }, { player_id: '1', question: 1, choice: 1 }];
  expect(quizScores(q, 1, false, players, answers).map((p) => [p.name, p.score])).toEqual([['Beta', 1], ['Alfa', 0]]);
  expect(quizScores(q, 1, true, players, answers).map((p) => p.score)).toEqual([1, 1]);
});

test('import telefonního seznamu z CSV', () => {
  expect(parsePhoneCsv('﻿Jméno;Oddělení;Klapka;E-mail\n"Novák; Jan";Děkanát;1234;j@example.invalid\n;x;;')).toEqual([{ name: 'Novák; Jan', department: 'Děkanát', room: '', extension: '1234', phone: '', email: 'j@example.invalid' }]);
  expect(parsePhoneCsv('klapka;email\n1;a')).toBeNull();
});

test('skrytý modul: stránky 404 a API chráněné', async ({ request }) => {
  const sql = readFileSync(path.join(process.cwd(), 'supabase/migrations/045_board.sql'), 'utf8');
  expect(sql).toContain("values ('board', 'hidden')");
  for (const url of ['/cs/nastenka', '/cs/linka', '/cs/qa/abcdef', '/cs/kviz/abcdef', '/api/board?kind=idea', '/api/board/qa/abcdef', '/api/board/quiz/abcdef']) { const r = await request.get(url); expectNotPublic(r.status(), r.url(), url); }
  for (const url of ['/api/admin/board', '/api/board/comments', '/api/board/phone?q=ab']) expect([401, 404], url).toContain((await request.get(url)).status());
  for (const url of ['/api/admin/board', '/api/board', '/api/board/support', '/api/board/comments']) expect([401, 404], url).toContain((await request.post(url, { data: {} })).status());
});
