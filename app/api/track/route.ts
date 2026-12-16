import { z } from 'zod';
import { jsonError } from '@/lib/auth';
import { readJson } from '@/lib/admin-content-server';
import { TRACK_KINDS, trackablePath, utmLabel } from '@/lib/analytics';
import { todayPrague } from '@/lib/calendar';
import { getClientIp } from '@/lib/client-ip';
import type { SiteModule } from '@/lib/content';
import { getModuleAccess } from '@/lib/public-content';
import { rateLimit } from '@/lib/rate-limit';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Body = z.object({ kind: z.enum(TRACK_KINDS), path: z.string().max(300), source: z.string().max(80).optional(), campaign: z.string().max(120).optional(), value: z.number().min(0).max(120_000).optional() }).strict();

/** Anonymní měření (DEV-004): jen denní součty, žádné cookies, IP slouží pouze k omezení četnosti v paměti. */
export async function POST(req: Request) {
  const empty = new Response(null, { status: 204 });
  if (!rateLimit(`track:${getClientIp(req.headers) ?? 'unknown'}`, 120, 60_000).ok) return jsonError('rate_limited', 429);
  if (req.headers.get('dnt') === '1' || req.headers.get('sec-gpc') === '1') return empty;
  try {
    if ((await getModuleAccess('analytics' as SiteModule)) !== 'ok') return jsonError('not_found', 404);
    const parsed = Body.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const path = trackablePath(parsed.data.path);
    if (!path) return empty;
    await getServerSupabase().rpc('web_hit', { p_day: todayPrague(), p_kind: parsed.data.kind, p_path: path, p_source: utmLabel(parsed.data.source), p_campaign: utmLabel(parsed.data.campaign), p_value: parsed.data.value ?? 0 });
    return empty;
  } catch (error) {
    console.error('[track]', error instanceof Error ? error.message : error);
    return empty;
  }
}
