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
    // Uzavřené výpůjčky se anonymizují; běžící si jméno nechávají, dokud se věci nevrátí.
    const { error: loanError } = await getServerSupabase().from('inv_loans').update({ borrower_name: '—', borrower_email: null, note: '' }).eq('user_id', ctx.user.id).in('status', ['returned', 'rejected', 'cancelled']);
    if (loanError) console.error('[me/erase] výpůjčky:', loanError.message);
    await getServerSupabase().from('push_subscriptions').delete().eq('user_id', ctx.user.id);
    // Přihlášky do spolku pod e-mailem účtu (ostatní evidence Spolkového života maže kaskáda s účtem).
    if (ctx.user.email) await getServerSupabase().from('member_applications').delete().eq('email', ctx.user.email.toLowerCase());
    // Odběr newsletteru podle e-mailu účtu.
    if (ctx.user.email) await getServerSupabase().from('nl_subscribers').delete().eq('email', ctx.user.email.toLowerCase());
    // Vystavená potvrzení: smazat PDF a anonymizovat jméno (číslo a stav ověření zůstávají).
    const issued = await getServerSupabase().from('doc_issued').select('path').eq('user_id', ctx.user.id).not('path', 'is', null);
    if (issued.data?.length) await getServerSupabase().storage.from('office').remove(issued.data.map((d) => d.path as string));
    const { error: docError } = await getServerSupabase().from('doc_issued').update({ recipient_name: '—', path: null }).eq('user_id', ctx.user.id);
    if (docError) console.error('[me/erase] potvrzení:', docError.message);
    // Zrušené objednávky e-shopu se anonymizují; zaplacené zůstávají jako doklad.
    const { error: orderError } = await getServerSupabase().from('shop_orders').update({ name: '—', email: '', note: '' }).eq('user_id', ctx.user.id).eq('status', 'cancelled');
    if (orderError) console.error('[me/erase] objednávky:', orderError.message);
    // Profilová fotka (MEM-010) leží ve storage, kaskáda účtu ji nesmaže.
    const { error: avatarError } = await getServerSupabase().storage.from(AVATAR_BUCKET).remove([avatarPath(ctx.user.id)]);
    if (avatarError) console.error('[me/erase] fotka:', avatarError.message);
    await logSystemAction({ action: 'gdpr.account_erased', targetType: 'profile', targetId: ctx.user.id, details: summary });
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'me/erase');
  }
}
