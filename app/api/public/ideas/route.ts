import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, jsonError } from '@/lib/auth';
import { readJson } from '@/lib/admin-content-server';
import { getClientIp } from '@/lib/client-ip';
import { rateLimit } from '@/lib/rate-limit';
import { visibleShowcase } from '@/lib/showcase-server';
import { getServerSupabase } from '@/lib/supabase-server';
import { verifyTurnstile } from '@/lib/turnstile';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const schema = z.object({ title: z.string().trim().min(3).max(160), body: z.string().trim().max(2000), author: z.string().trim().max(120), website: z.string().max(0).optional() });

/** Veřejný návrh akce nebo nápadu (WEB-044): anonymní, honeypot a limit. */
export async function POST(req: Request) {
  try {
    if (!(await visibleShowcase())) return jsonError('not_found', 404);
    const json = await readJson(req);
    const parsed = schema.safeParse(json);
    if (!parsed.success) return jsonError('invalid', 400);
    const ip = getClientIp(req.headers) ?? 'unknown';
    if (!rateLimit(`idea:${ip}`, 3, 600_000).ok || !rateLimit('idea:total', 60, 3_600_000).ok) return jsonError('rate_limited', 429);
    if (!(await verifyTurnstile((json as { turnstile?: unknown }).turnstile, ip === 'unknown' ? null : ip))) return jsonError('invalid', 400);
    const { title, body, author } = parsed.data;
    const { error } = await getServerSupabase().from('ideas').insert({ title, body, author });
    if (error) throw error;
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    console.error('[public/ideas]', error instanceof Error ? error.message : error);
    return jsonError('server_error', 500);
  }
}
