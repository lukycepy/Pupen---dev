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
  return (await getServerSupabase().from('qa_rooms').select('id, title, open').eq('code', code).maybeSingle()).data;
}

/** Schválené dotazy pro plátno i publikum. */
export async function GET(req: Request, { params }: { params: Promise<{ code: string }> }) {
  if (!rateLimit(`live:${getClientIp(req.headers) ?? 'unknown'}`, 6000, 60_000).ok) return jsonError('rate_limited', 429);
  const r = await room((await params).code);
  if (!r) return jsonError('not_found', 404);
  const { data } = await getServerSupabase().from('qa_questions').select('id, body, status').eq('room_id', r.id).in('status', ['approved', 'answered']).order('created_at').limit(200);
  return NextResponse.json({ title: r.title, open: r.open, questions: data ?? [] }, { headers: NO_STORE_HEADERS });
}

/** Anonymní dotaz; zobrazí se až po schválení moderátorem (VOT-021). */
export async function POST(req: Request, { params }: { params: Promise<{ code: string }> }) {
  const r = await room((await params).code);
  if (!r || !r.open) return jsonError('not_found', 404);
  const parsed = z.object({ body: z.string().trim().min(3).max(500) }).safeParse(await readJson(req));
  if (!parsed.success) return jsonError('invalid', 400);
  // Celý sál bývá za jednou adresou, limit je proto volnější.
  if (!rateLimit(`qa:${getClientIp(req.headers) ?? 'unknown'}`, 60, 600_000).ok || !rateLimit(`qa:room:${r.id}`, 300, 600_000).ok) return jsonError('rate_limited', 429);
  const { error } = await getServerSupabase().from('qa_questions').insert({ room_id: r.id, body: parsed.data.body });
  if (error) return jsonError('server_error', 500);
  return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
}
