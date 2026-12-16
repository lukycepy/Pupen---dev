import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, jsonError } from '@/lib/auth';
import { readJson } from '@/lib/admin-content-server';
import { getClientIp } from '@/lib/client-ip';
import type { SiteModule } from '@/lib/content';
import { SEGMENTS } from '@/lib/newsletter';
import { subscribe } from '@/lib/newsletter-server';
import { getModuleAccess } from '@/lib/public-content';
import { rateLimit } from '@/lib/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Body = z.object({ email: z.string().trim().email().max(200), name: z.string().trim().max(120).optional(), segments: z.array(z.enum(SEGMENTS)).max(5).optional(), lang: z.enum(['cs', 'en']), consent: z.literal(true), website: z.string().max(0).optional() }).strict();

/** Přihlášení k odběru (COM-002/008): vědomá výjimka z pravidla 7, honeypot a rate limit, odpověď neprozradí, zda adresa existuje. */
export async function POST(req: Request) {
  if (!rateLimit(`nl-sub:${getClientIp(req.headers) ?? 'unknown'}`, 5, 60 * 60_000).ok) return jsonError('rate_limited', 429);
  try {
    if ((await getModuleAccess('newsletter' as SiteModule)) !== 'ok') return jsonError('not_found', 404);
    const parsed = Body.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const { email, name, segments, lang } = parsed.data;
    // Segment „členové“ si nelze zvolit sám.
    await subscribe({ email, name, segments: segments?.filter((s) => s !== 'members'), lang, source: 'web' });
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    console.error('[newsletter/subscribe]', error instanceof Error ? error.message : error);
    return jsonError('server_error', 500);
  }
}
