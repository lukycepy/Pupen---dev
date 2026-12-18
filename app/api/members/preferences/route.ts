import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, requireUser } from '@/lib/auth';
import { readJson } from '@/lib/admin-content-server';
import { isHttpsUrl } from '@/lib/content';
import { MEMBER_PHONE_RE } from '@/lib/members';
import { INTEREST_KEYS, NOTIFY_KEYS, normalizeInterests, normalizeNotify, normalizeSocials, SOCIAL_KEYS } from '@/lib/profile-prefs';
import { isRealName } from '@/lib/real-name';
import { rateLimit } from '@/lib/rate-limit';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const COLUMNS = 'full_name, nickname, phone, bio, socials, preferred_lang, notify_prefs, interests';

const url = z.string().trim().max(300).refine((v) => v === '' || isHttpsUrl(v));
const Body = z
  .object({
    full_name: z.string().trim().max(120).refine(isRealName),
    nickname: z.string().trim().max(40).refine((v) => v === '' || v.length >= 2),
    phone: z.string().trim().max(30).refine((v) => v === '' || MEMBER_PHONE_RE.test(v)),
    bio: z.string().trim().max(500),
    socials: z.object(Object.fromEntries(SOCIAL_KEYS.map((k) => [k, url])) as Record<(typeof SOCIAL_KEYS)[number], typeof url>).strict(),
    preferred_lang: z.enum(['cs', 'en']),
    interests: z.array(z.enum(INTEREST_KEYS)).max(INTEREST_KEYS.length),
    notify: z.object(Object.fromEntries(NOTIFY_KEYS.map((k) => [k, z.boolean()])) as Record<(typeof NOTIFY_KEYS)[number], z.ZodBoolean>).strict(),
  })
  .strict();

/** Nastavení vlastního profilu: jméno, přezdívka, telefon, bio, sociální sítě, jazyk, e-mailová upozornění. */
export async function GET(req: Request) {
  try {
    const ctx = await requireUser(req);
    const { data, error } = await getServerSupabase().from('profiles').select(COLUMNS).eq('id', ctx.user.id).single();
    if (error) throw error;
    return NextResponse.json(
      { full_name: data.full_name ?? '', nickname: data.nickname ?? '', phone: data.phone ?? '', bio: data.bio ?? '', socials: normalizeSocials(data.socials), preferred_lang: data.preferred_lang === 'en' ? 'en' : 'cs', notify: normalizeNotify(data.notify_prefs), interests: normalizeInterests(data.interests) },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    return authErrorResponse(error, 'members/preferences');
  }
}

export async function PATCH(req: Request) {
  try {
    const ctx = await requireUser(req);
    if (!rateLimit(`members-prefs:${ctx.user.id}`, 20, 60_000).ok) return jsonError('rate_limited', 429);
    const parsed = Body.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const b = parsed.data;
    const { error } = await getServerSupabase()
      .from('profiles')
      .update({ full_name: b.full_name, nickname: b.nickname || null, phone: b.phone || null, bio: b.bio || null, socials: normalizeSocials(b.socials), preferred_lang: b.preferred_lang, notify_prefs: normalizeNotify(b.notify), interests: normalizeInterests(b.interests) })
      .eq('id', ctx.user.id);
    if (error) throw error;
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'members/preferences');
  }
}
