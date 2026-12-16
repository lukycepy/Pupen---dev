import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, jsonError } from '@/lib/auth';
import { readJson } from '@/lib/admin-content-server';
import { trackablePath } from '@/lib/analytics';
import { getClientIp } from '@/lib/client-ip';
import type { SiteModule } from '@/lib/content';
import { getModuleAccess } from '@/lib/public-content';
import { rateLimit } from '@/lib/rate-limit';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Body = z.object({ rating: z.number().int().min(1).max(5), body: z.string().trim().max(1000), path: z.string().max(300) }).strict();

/** „Jak se ti líbí nový web?“ (DEV-033); anonymně, bez kontaktu. */
export async function POST(req: Request) {
  if (!rateLimit(`web-feedback:${getClientIp(req.headers) ?? 'unknown'}`, 5, 60 * 60_000).ok) return jsonError('rate_limited', 429);
  try {
    if ((await getModuleAccess('analytics' as SiteModule)) !== 'ok') return jsonError('not_found', 404);
    const parsed = Body.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const { error } = await getServerSupabase().from('web_feedback').insert({ rating: parsed.data.rating, body: parsed.data.body, path: trackablePath(parsed.data.path) ?? '' });
    if (error) throw error;
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    console.error('[feedback/web]', error instanceof Error ? error.message : error);
    return jsonError('server_error', 500);
  }
}
