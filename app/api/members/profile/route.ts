import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, requireUser } from '@/lib/auth';
import { readJson } from '@/lib/admin-content-server';
import { MEMBER_LIMITS, MEMBER_PHONE_RE, MEMBER_PROFILE_COLUMNS, SKILLS_MAX, SKILL_MAX_LENGTH, TSHIRT_SIZES, normalizeSkills, toMemberProfile } from '@/lib/members';
import { ModuleHidden, assertMemberModule } from '@/lib/members-server';
import { rateLimit } from '@/lib/rate-limit';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v ? v : null))
    .nullable();

const Body = z
  .object({
    study_program: optionalText(MEMBER_LIMITS.studyProgram),
    study_year: z.number().int().min(MEMBER_LIMITS.studyYearMin).max(MEMBER_LIMITS.studyYearMax).nullable(),
    phone: optionalText(MEMBER_LIMITS.phone).refine((v) => v === null || MEMBER_PHONE_RE.test(v)),
    faculty: optionalText(120),
    dietary: optionalText(300),
    tshirt_size: z.enum(TSHIRT_SIZES).nullable(),
    skills: z.array(z.string().trim().max(SKILL_MAX_LENGTH)).max(SKILLS_MAX),
    directory_visible: z.boolean(),
    directory_share_email: z.boolean(),
    directory_share_phone: z.boolean(),
    bio: optionalText(500).optional(),
  })
  .strict();

/**
 * Samoobslužná úprava členského profilu (MEM-010/012). Uživatel mění jen studijní údaje, fakultu, dovednosti, alergie, velikost trička (MEM-013/036/037), telefon a opt-in
 * přepínače adresáře; členství, funkci a datum členství mění jen správce. Service role až po requireUser.
 */
export async function PATCH(req: Request) {
  try {
    const ctx = await requireUser(req);
    await assertMemberModule(ctx, 'members');
    if (!rateLimit(`members-profile:${ctx.user.id}`, 20, 60_000).ok) return jsonError('rate_limited', 429);
    const parsed = Body.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const update = { ...parsed.data, skills: normalizeSkills(parsed.data.skills) };
    // Sdílet telefon bez vyplněného telefonu nedává smysl.
    if (!update.phone) update.directory_share_phone = false;
    const { data, error } = await getServerSupabase().from('profiles').update(update).eq('id', ctx.user.id).select(MEMBER_PROFILE_COLUMNS).single();
    if (error) throw error;
    return NextResponse.json({ profile: toMemberProfile(data as Record<string, unknown>) }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    if (error instanceof ModuleHidden) return jsonError('not_found', 404);
    return authErrorResponse(error, 'members/profile');
  }
}
