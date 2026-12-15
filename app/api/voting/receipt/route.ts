import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, getUserScopedSupabase, jsonError, requireUser } from '@/lib/auth';
import { readJson } from '@/lib/admin-content-server';
import { ModuleHidden, assertMemberModule } from '@/lib/members-server';
import { rateLimit } from '@/lib/rate-limit';
import { RECEIPT_RE } from '@/lib/voting';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Body = z.object({ question_id: z.string().uuid(), receipt: z.string().trim().toLowerCase().regex(RECEIPT_RE) }).strict();

/**
 * Ověření potvrzení o hlasu (VOT-027). Odpověď je jen „započteno ano/ne“, nikdy obsah hlasu, takže potvrzení
 * nejde použít jako důkaz, jak člen hlasoval. Ověřuje DB funkce voting_verify_receipt() s JWT člena.
 * Rate limit brání zkoušení kódů naslepo (prostor 2^244 to stejně vylučuje).
 */
export async function POST(req: Request) {
  try {
    const ctx = await requireUser(req);
    await assertMemberModule(ctx, 'voting');
    if (!rateLimit(`voting-receipt:${ctx.user.id}`, 20, 60_000).ok) return jsonError('rate_limited', 429);
    const parsed = Body.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const { data, error } = await getUserScopedSupabase(req).rpc('voting_verify_receipt', {
      p_question_id: parsed.data.question_id,
      p_receipt: parsed.data.receipt,
    });
    if (error) {
      if (error.message?.includes('not_member')) return jsonError('not_member', 403);
      throw error;
    }
    return NextResponse.json({ counted: data === true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    if (error instanceof ModuleHidden) return jsonError('not_found', 404);
    return authErrorResponse(error, 'voting/receipt');
  }
}
