import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, requireUser } from '@/lib/auth';
import { ModuleHidden, assertMemberModule, loadMemberProfile } from '@/lib/members-server';
import { rateLimit } from '@/lib/rate-limit';
import { buildMemberPayload } from '@/lib/voting-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Hlasovací kabina člena (VOT-001/012): aktivní schůze, body, můj stav hlasování, výsledky uzavřených bodů.
 * Klient se ptá každé 3 s (CUST-005: polling místo placených služeb). Skrytý modul voting → 404.
 */
export async function GET(req: Request) {
  try {
    const ctx = await requireUser(req);
    await assertMemberModule(ctx, 'voting');
    if (!rateLimit(`voting-current:${ctx.user.id}`, 120, 60_000).ok) return jsonError('rate_limited', 429);
    const member = await loadMemberProfile(ctx.user.id);
    const payload = await buildMemberPayload(ctx.user.id, member.is_member && ctx.profile.is_active);
    return NextResponse.json(payload, { headers: NO_STORE_HEADERS });
  } catch (error) {
    if (error instanceof ModuleHidden) return jsonError('not_found', 404);
    return authErrorResponse(error, 'voting/current');
  }
}
