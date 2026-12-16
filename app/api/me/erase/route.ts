import { getServerSupabase } from '@/lib/supabase-server';
import { AVATAR_BUCKET, avatarPath } from '@/lib/avatars-server';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logSystemAction, requireUser } from '@/lib/auth';
import { readJson } from '@/lib/admin-content-server';
import { ERASE_BLOCKED_ROLES, erasePersonalData } from '@/lib/gdpr-server';
import { ERASE_CONFIRM_PHRASE } from '@/lib/legal';
import { rateLimit } from '@/lib/rate-limit';
import { loadPublicSiteSettings } from '@/lib/site-settings-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Body = z.object({ confirm: z.literal(ERASE_CONFIRM_PHRASE) }).strict();

/**
 * Právo být zapomenut (SEC-014, čl. 17 GDPR). Jen vlastní účet, jen se zapnutou samoobsluhou (CUST-001),
 * ne pro role admin a superadmin (ty musí nejdřív odebrat jiný správce). Audit log nese jen id účtu a počty,
 * žádné osobní údaje. Účetní údaje registrací (částka, VS) zůstávají anonymně kvůli zákonné archivaci.
 */
export async function POST(req: Request) {
  try {
    const ctx = await requireUser(req);
    const settings = await loadPublicSiteSettings();
    if (!settings.gdpr_self_service.erase) return jsonError('not_found', 404);
    if (!rateLimit(`me-erase:${ctx.user.id}`, 3, 3600_000).ok) return jsonError('rate_limited', 429);
    if (ERASE_BLOCKED_ROLES.has(ctx.profile.role)) return jsonError('erase_role_blocked', 409);
    const parsed = Body.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const summary = await erasePersonalData(ctx);
    // Profilová fotka (MEM-010) leží ve storage, kaskáda účtu ji nesmaže.
    const { error: avatarError } = await getServerSupabase().storage.from(AVATAR_BUCKET).remove([avatarPath(ctx.user.id)]);
    if (avatarError) console.error('[me/erase] fotka:', avatarError.message);
    await logSystemAction({ action: 'gdpr.account_erased', targetType: 'profile', targetId: ctx.user.id, details: summary });
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'me/erase');
  }
}
