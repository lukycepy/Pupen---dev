import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, getUserScopedSupabase, jsonError, requireUser } from '@/lib/auth';
import { readJson } from '@/lib/admin-content-server';
import { ModuleHidden, assertMemberModule } from '@/lib/members-server';
import { rateLimit } from '@/lib/rate-limit';
import { voteErrorCode } from '@/lib/voting-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Body = z
  .object({
    question_id: z.string().uuid(),
    selected: z.array(z.string().regex(/^[a-z0-9]{2,16}$/)).min(1).max(20),
    /** VOT-023: hlas za zmocnitele. */
    on_behalf: z.string().uuid().optional(),
  })
  .strict();

const STATUS: Record<string, number> = {
  not_member: 403,
  not_eligible: 403,
  no_proxy: 403,
  proxy_granted: 409,
  module_hidden: 404,
  question_not_found: 404,
  question_not_open: 409,
  session_paused: 409,
  invalid_selection: 400,
  already_voted: 409,
  unauthorized: 401,
};

/**
 * Odevzdání hlasu. Zapisuje výhradně SQL funkce cast_vote() s JWT člena (auth.uid()): v jedné transakci ověří
 * členství, otevřený bod a jednorázovost hlasu, zapíše účast a hlas (u tajného hlasování bez vazby na člena).
 * Server tu nic nezapisuje service rolí a hlas neloguje (CUST-002).
 */
export async function POST(req: Request) {
  try {
    const ctx = await requireUser(req);
    await assertMemberModule(ctx, 'voting');
    if (!rateLimit(`voting-vote:${ctx.user.id}`, 30, 60_000).ok) return jsonError('rate_limited', 429);
    const parsed = Body.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);

    const { data, error } = await getUserScopedSupabase(req).rpc('cast_vote', {
      p_question_id: parsed.data.question_id,
      p_selected_options: parsed.data.selected,
      ...(parsed.data.on_behalf ? { p_on_behalf: parsed.data.on_behalf } : {}),
    });
    if (error) {
      const code = voteErrorCode(error.message);
      if (code === 'server_error') {
        console.error('[voting/vote]', error.message);
        return jsonError('server_error', 500);
      }
      return jsonError(code === 'module_hidden' ? 'not_found' : code, STATUS[code] ?? 400);
    }
    // VOT-027: kód potvrzení dostane jen hlasující, server ho nikam neukládá ani neloguje (DB má jen jeho hash).
    const result = (data && typeof data === 'object' ? data : {}) as { receipt?: unknown; changed?: unknown };
    return NextResponse.json(
      { ok: true, receipt: typeof result.receipt === 'string' ? result.receipt : null, changed: result.changed === true },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    if (error instanceof ModuleHidden) return jsonError('not_found', 404);
    return authErrorResponse(error, 'voting/vote');
  }
}
