import { isValidPhone } from '@/lib/cz-validation';
import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import sharp from 'sharp';
import { z } from 'zod';
import { NO_STORE_HEADERS, jsonError } from '@/lib/auth';
import { readJson } from '@/lib/admin-content-server';
import { getClientIp } from '@/lib/client-ip';
import { mailApplication } from '@/lib/community-server';
import type { SiteModule } from '@/lib/content';
import { verifyTurnstile } from '@/lib/turnstile';
import { getModuleAccess } from '@/lib/public-content';
import { isNamePart } from '@/lib/real-name';
import { rateLimit } from '@/lib/rate-limit';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const schema = z.object({
  first_name: z.string().trim().max(60).refine(isNamePart),
  last_name: z.string().trim().max(60).refine(isNamePart),
  membership_type: z.enum(['regular', 'external']),
  phone: z.string().trim().max(30).refine((v) => v === '' || isValidPhone(v)),
  university_email: z.string().trim().toLowerCase().max(200).refine((v) => v === '' || /^[^@\s]+@[^@\s]*czu\.cz$/.test(v)),
  signature: z.string().max(700_000).startsWith('data:image/png;base64,'),
  bylaws_consent: z.literal(true),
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
    if (b.membership_type === 'regular' && !b.university_email) return jsonError('invalid', 400);
    // Podpis: PNG do 400 kB, ověřený přes sharp (ne prázdné plátno), uložený v privátním bucketu.
    const png = Buffer.from(b.signature.slice('data:image/png;base64,'.length), 'base64');
    if (png.length < 200 || png.length > 400_000) return jsonError('invalid', 400);
    const meta = await sharp(png, { limitInputPixels: 4_000_000 }).metadata().catch(() => null);
    if (meta?.format !== 'png') return jsonError('invalid', 400);
    // Prázdné plátno (vše průhledné) se nepřijímá: hledá se aspoň jeden neprůhledný pixel.
    const raw = await sharp(png).ensureAlpha().raw().toBuffer();
    let inked = false;
    for (let i = 3; i < raw.length; i += 4) {
      if (raw[i] > 0) {
        inked = true;
        break;
      }
    }
    if (!inked) return jsonError('invalid', 400);
    const id = randomUUID();
    const full_name = `${b.first_name} ${b.last_name}`;
    const { error } = await db.from('member_applications').insert({ id, full_name, first_name: b.first_name, last_name: b.last_name, membership_type: b.membership_type, phone: b.phone, university_email: b.membership_type === 'regular' ? b.university_email : '', signature_path: `${id}.png`, email: b.email, study_program: b.study_program, faculty: b.faculty, motivation: b.motivation, lang: b.lang, referrer_id: referrer ?? null });
    // Otevřená přihláška na stejný e-mail (MEM-044): odpověď je stejná, ať nejde zjišťovat, kdo se hlásil.
    if (error && error.code !== '23505') throw error;
    if (!error) {
      const up = await db.storage.from('application-signatures').upload(`${id}.png`, png, { contentType: 'image/png', upsert: false });
      if (up.error) {
        await db.from('member_applications').delete().eq('id', id);
        throw up.error;
      }
      await mailApplication('received', { ...b, full_name });
    }
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    console.error('[public/application]', error instanceof Error ? error.message : error);
    return jsonError('server_error', 500);
  }
}
