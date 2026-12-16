import { randomBytes } from 'node:crypto';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, jsonError } from '@/lib/auth';
import { readJson } from '@/lib/admin-content-server';
import { quizScores, type QuizQuestion } from '@/lib/board';
import { boardOn, tokenHash } from '@/lib/board-server';
import { getClientIp } from '@/lib/client-ip';
import { rateLimit } from '@/lib/rate-limit';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function game(code: string) {
  if (!/^[a-z0-9]{6}$/.test(code) || !(await boardOn())) return null;
  return (await getServerSupabase().from('quiz_games').select('id, title, questions, current, revealed').eq('code', code).maybeSingle()).data;
}

/** Stav hry. Správná odpověď a pořadí se posílají až po odhalení. */
export async function GET(req: Request, { params }: { params: Promise<{ code: string }> }) {
  if (!rateLimit(`live:${getClientIp(req.headers) ?? 'unknown'}`, 6000, 60_000).ok) return jsonError('rate_limited', 429);
  const g = await game((await params).code);
  if (!g) return jsonError('not_found', 404);
  const db = getServerSupabase();
  const questions = g.questions as QuizQuestion[];
  const players = (await db.from('quiz_players').select('id, name, token_hash').eq('game_id', g.id).limit(500)).data ?? [];
  const token = req.headers.get('x-quiz-token');
  const me = token ? players.find((p) => p.token_hash === tokenHash(token)) : undefined;
  const finished = g.current >= questions.length;
  const q = !finished && g.current >= 0 ? questions[g.current] : null;
  let top: { name: string; score: number }[] = [];
  let mine: number | null = null;
  if (g.revealed || finished) {
    const answers = players.length ? ((await db.from('quiz_answers').select('player_id, question, choice').in('player_id', players.map((p) => p.id)).limit(25000)).data ?? []) : [];
    top = quizScores(questions, g.current, g.revealed || finished, players, answers).slice(0, 10).map(({ name, score }) => ({ name, score }));
  }
  if (me && q) mine = (await db.from('quiz_answers').select('choice').eq('player_id', me.id).eq('question', g.current).maybeSingle()).data?.choice ?? null;
  return NextResponse.json(
    { title: g.title, current: g.current, total: questions.length, finished, revealed: g.revealed, players: players.length, joined: me?.name ?? null, question: q ? { q: q.q, options: q.options, correct: g.revealed ? q.correct : null } : null, mine, top },
    { headers: NO_STORE_HEADERS },
  );
}

const schema = z.union([z.object({ name: z.string().trim().min(1).max(40) }), z.object({ token: z.string().length(32), choice: z.number().int().min(0).max(5) })]);

export async function POST(req: Request, { params }: { params: Promise<{ code: string }> }) {
  const g = await game((await params).code);
  if (!g) return jsonError('not_found', 404);
  const parsed = schema.safeParse(await readJson(req));
  if (!parsed.success) return jsonError('invalid', 400);
  if (!rateLimit(`quiz:${getClientIp(req.headers) ?? 'unknown'}`, 2000, 600_000).ok) return jsonError('rate_limited', 429);
  const db = getServerSupabase();
  if ('name' in parsed.data) {
    const count = (await db.from('quiz_players').select('id', { count: 'exact', head: true }).eq('game_id', g.id)).count ?? 0;
    if (count >= 500) return jsonError('rate_limited', 429);
    const token = randomBytes(16).toString('hex');
    const { error } = await db.from('quiz_players').insert({ game_id: g.id, name: parsed.data.name, token_hash: tokenHash(token) });
    if (error) return jsonError(error.code === '23505' ? 'conflict' : 'server_error', error.code === '23505' ? 409 : 500);
    return NextResponse.json({ token }, { headers: NO_STORE_HEADERS });
  }
  const { token, choice } = parsed.data;
  const me = (await db.from('quiz_players').select('id').eq('game_id', g.id).eq('token_hash', tokenHash(token)).maybeSingle()).data;
  const q = (g.questions as QuizQuestion[])[g.current];
  if (!me || !q || g.revealed || choice >= q.options.length) return jsonError('conflict', 409);
  const { error } = await db.from('quiz_answers').insert({ player_id: me.id, question: g.current, choice });
  if (error) return jsonError('conflict', 409);
  return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
}
