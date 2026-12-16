import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, jsonError } from '@/lib/auth';
import { readJson } from '@/lib/admin-content-server';
import { getClientIp } from '@/lib/client-ip';
import { SLUG_RE } from '@/lib/content';
import { questionsOpen } from '@/lib/event-extras';
import { readEventExtras } from '@/lib/event-extras-server';
import { getEvent, getModuleAccess } from '@/lib/public-content';
import { rateLimit } from '@/lib/rate-limit';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Body = z.object({ question: z.string().trim().min(5).max(500), author_name: z.string().trim().max(80).default(''), website: z.string().optional() }).strict();

/**
 * Dotaz pro hosta akce předem (EVT-044). Viditelnost modulu i akce jako u detailu, honeypot, rate limit,
 * neukládá se IP ani účet. Zápis service role bez přihlášení je vědomá výjimka z pravidla 7 (jako /api/contact).
 */
export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!SLUG_RE.test(slug) || (await getModuleAccess('events')) !== 'ok') return jsonError('not_found', 404);
  if (!rateLimit(`event-question:${getClientIp(req.headers) ?? 'unknown'}`, 5, 10 * 60_000).ok) return jsonError('rate_limited', 429);
  const parsed = Body.safeParse(await readJson(req));
  if (!parsed.success) return jsonError('invalid_input', 400);
  if (parsed.data.website) return NextResponse.json({ ok: true }, { status: 201, headers: NO_STORE_HEADERS });
  try {
    const event = await getEvent(slug);
    if (!event) return jsonError('not_found', 404);
    const extras = (await readEventExtras([event.id])).get(event.id);
    if (!extras || !questionsOpen(extras, event.starts_at)) return jsonError('not_found', 404);
    const { error } = await getServerSupabase().from('event_questions').insert({ event_id: event.id, question: parsed.data.question, author_name: parsed.data.author_name });
    if (error) throw error;
    return NextResponse.json({ ok: true }, { status: 201, headers: NO_STORE_HEADERS });
  } catch (error) {
    console.error('[events/questions]', error instanceof Error ? error.message : error);
    return jsonError('server_error', 500);
  }
}
