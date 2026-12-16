import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, jsonError } from '@/lib/auth';
import { readJson } from '@/lib/admin-content-server';
import { boardOn } from '@/lib/board-server';
import { getClientIp } from '@/lib/client-ip';
import { rateLimit } from '@/lib/rate-limit';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function room(code: string) {
  if (!/^[a-z0-9]{6}$/.test(code) || !(await boardOn())) return null;
  return (await getServerSupabase().from('qa_rooms').select('id, title, open, kind').eq('code', code).maybeSingle()).data;
}

/** Schválené dotazy pro plátno i publikum. */
export async function GET(req: Request, { params }: { params: Promise<{ code: string }> }) {
  if (!rateLimit(`live:${getClientIp(req.headers) ?? 'unknown'}`, 6000, 60_000).ok) return jsonError('rate_limited', 429);
  const r = await room((await params).code);
  if (!r) return jsonError('not_found', 404);
  const { data } = await getServerSupabase().from('qa_questions').select('id, body, status').eq('room_id', r.id).in('status', ['approved', 'answered']).order('created_at').limit(200);
  const votes = r.kind === 'songs' && data?.length ? ((await getServerSupabase().from('qa_votes').select('question_id').in('question_id', data.map((q) => q.id)).limit(10000)).data ?? []) : [];
  const questions = (data ?? []).map((q) => ({ ...q, votes: votes.filter((v) => v.question_id === q.id).length }));
  if (r.kind === 'songs') questions.sort((a, b) => b.votes - a.votes);
  return NextResponse.json({ title: r.title, open: r.open, songs: r.kind === 'songs', questions }, { headers: NO_STORE_HEADERS });
}

/** Anonymní dotaz; zobrazí se až po schválení moderátorem (VOT-021). */
export async function POST(req: Request, { params }: { params: Promise<{ code: string }> }) {
  const r = await room((await params).code);
  if (!r || !r.open) return jsonError('not_found', 404);
  const json = await readJson(req);
  // Hlas pro písničku: jeden na zařízení.
  const vote = z.object({ vote: z.string().uuid(), device: z.string().min(16).max(64) }).safeParse(json);
  if (vote.success) {
    if (r.kind !== 'songs') return jsonError('invalid', 400);
    if (!rateLimit(`qav:${getClientIp(req.headers) ?? 'unknown'}`, 600, 600_000).ok) return jsonError('rate_limited', 429);
    const db = getServerSupabase();
    const song = (await db.from('qa_questions').select('id').eq('id', vote.data.vote).eq('room_id', r.id).eq('status', 'approved').maybeSingle()).data;
    if (!song) return jsonError('not_found', 404);
    await db.from('qa_votes').upsert({ question_id: song.id, device: vote.data.device });
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  }
  const parsed = z.object({ body: z.string().trim().min(3).max(500) }).safeParse(json);
  if (!parsed.success) return jsonError('invalid', 400);
  // Celý sál bývá za jednou adresou, limit je proto volnější.
  if (!rateLimit(`qa:${getClientIp(req.headers) ?? 'unknown'}`, 60, 600_000).ok || !rateLimit(`qa:room:${r.id}`, 300, 600_000).ok) return jsonError('rate_limited', 429);
  const { error } = await getServerSupabase().from('qa_questions').insert({ room_id: r.id, body: parsed.data.body });
  if (error) return jsonError('server_error', 500);
  return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
}
