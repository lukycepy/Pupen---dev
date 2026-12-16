import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, jsonError } from '@/lib/auth';
import { readJson } from '@/lib/admin-content-server';
import { getClientIp } from '@/lib/client-ip';
import { mailApplication } from '@/lib/community-server';
import type { SiteModule } from '@/lib/content';
import { verifyTurnstile } from '@/lib/turnstile';
import { getModuleAccess } from '@/lib/public-content';
import { rateLimit } from '@/lib/rate-limit';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const schema = z.object({
  full_name: z.string().trim().min(2).max(120),
  email: z.string().trim().toLowerCase().email().max(200),
  study_program: z.string().trim().max(120),
  faculty: z.string().trim().max(60),
  motivation: z.string().trim().max(1500),
  ref: z.string().regex(/^[a-f0-9]{10}$/).optional(),
  lang: z.enum(['cs', 'en']),
  gdpr_consent: z.literal(true),
  website: z.string().max(0).optional(),
});

/** Přihláška za člena (MEM-003). Zápis service role bez účtu: honeypot, limit na IP a e-mail. */
export async function POST(req: Request) {
  try {
    if ((await getModuleAccess('community' as SiteModule)) !== 'ok') return jsonError('not_found', 404);
    const body = await readJson(req);
    const parsed = schema.safeParse(body);
    if (!parsed.success) return jsonError('invalid', 400);
    const b = parsed.data;
    const ip = getClientIp(req.headers) ?? 'unknown';
    if (!rateLimit(`application:${ip}`, 3, 600_000).ok || !rateLimit(`application:${b.email}`, 2, 3_600_000).ok || !rateLimit('application:total', 60, 3_600_000).ok) return jsonError('rate_limited', 429);
    if (!(await verifyTurnstile((body as { turnstile?: unknown }).turnstile, ip === 'unknown' ? null : ip))) return jsonError('invalid', 400);
    const db = getServerSupabase();
    const referrer = b.ref ? (await db.from('member_prefs').select('user_id').eq('referral_code', b.ref).maybeSingle()).data?.user_id : null;
    const { error } = await db.from('member_applications').insert({ full_name: b.full_name, email: b.email, study_program: b.study_program, faculty: b.faculty, motivation: b.motivation, lang: b.lang, referrer_id: referrer ?? null });
    // Otevřená přihláška na stejný e-mail (MEM-044): odpověď je stejná, ať nejde zjišťovat, kdo se hlásil.
    if (error && error.code !== '23505') throw error;
    if (!error) await mailApplication('received', b);
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    console.error('[public/application]', error instanceof Error ? error.message : error);
    return jsonError('server_error', 500);
  }
}
