import { NextResponse } from 'next/server';
import { moduleApiGuard } from '@/lib/site/modules-server';
import { getClientIp, rateLimit } from '@/lib/rate-limit';
import { getBearerToken } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { answerQuestion, sanitizeHistory } from '@/lib/ai/pi';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** POST { q, lang, history? } – dotaz na Pupen Inteligenci (max. 500 znaků, 15 dotazů / 10 min na uživatele nebo IP). */
export async function POST(req: Request) {
  const blocked = await moduleApiGuard(req, 'ai_assistant');
  if (blocked) return blocked;
  let who = `ip:${getClientIp(req) || 'unknown'}`;
  const bearer = getBearerToken(req);
  if (bearer) {
    const u = await getServerSupabase().auth.getUser(bearer).catch(() => null);
    if (u?.data.user?.id) who = `u:${u.data.user.id}`;
  }
  const rl = await rateLimit({ bucket: 'pi_chat', key: who, windowMs: 10 * 60_000, max: 15 });
  if (!rl.ok) {
    return NextResponse.json({ ok: false, error: 'RATE_LIMIT' }, { status: 429, headers: { 'Retry-After': String(Math.ceil(rl.retryAfterMs / 1000)) } });
  }
  const body = (await req.json().catch(() => ({}))) as { q?: unknown; lang?: unknown; history?: unknown };
  const q = String(body.q || '').replace(/[\u0000-\u001F\u007F]/g, ' ').trim();
  if (q.length < 2) return NextResponse.json({ ok: false, error: 'TOO_SHORT' }, { status: 400 });
  if (q.length > 500) return NextResponse.json({ ok: false, error: 'TOO_LONG' }, { status: 400 });
  try {
    const result = await answerQuestion(q, body.lang === 'en' ? 'en' : 'cs', sanitizeHistory(body.history));
    return NextResponse.json({ ok: true, ...result }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    console.error('[pi]', e instanceof Error ? e.message : e);
    return NextResponse.json({ ok: false, error: 'PI_ERROR' }, { status: 500 });
  }
}
