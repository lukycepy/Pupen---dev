import { createHmac } from 'node:crypto';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, requireUser } from '@/lib/auth';
import { readJson } from '@/lib/admin-content-server';
import { getClientIp } from '@/lib/client-ip';
import { BYLAWS_VERSION } from '@/lib/members';
import { ModuleHidden, assertMemberModule } from '@/lib/members-server';
import { pollSecret } from '@/lib/polls-server';
import { rateLimit } from '@/lib/rate-limit';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Body = z.object({ document_type: z.literal('bylaws'), version: z.literal(BYLAWS_VERSION) }).strict();

/**
 * Souhlas se stanovami (MEM-054): verze dokumentu, čas a HMAC otisk IP jako důkaz (samotná IP se neukládá).
 * Jeden souhlas na verzi, opakované potvrzení je no-op. Service role až po requireUser.
 */
export async function POST(req: Request) {
  try {
    const ctx = await requireUser(req);
    await assertMemberModule(ctx, 'members');
    if (!rateLimit(`members-consent:${ctx.user.id}`, 10, 60_000).ok) return jsonError('rate_limited', 429);
    const parsed = Body.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const secret = pollSecret();
    if (!secret) return jsonError('not_configured', 503);
    const ip = getClientIp(req.headers) || 'unknown';
    const ipProof = createHmac('sha256', secret).update(`consent:${ip}`).digest('hex').slice(0, 32);
    const { error } = await getServerSupabase()
      .from('user_consents')
      .upsert(
        { user_id: ctx.user.id, document_type: parsed.data.document_type, document_version: parsed.data.version, metadata: { source: 'member_portal', ip_proof: ipProof } },
        { onConflict: 'user_id,document_type,document_version', ignoreDuplicates: true },
      );
    if (error) throw error;
    return NextResponse.json({ ok: true, version: parsed.data.version }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    if (error instanceof ModuleHidden) return jsonError('not_found', 404);
    return authErrorResponse(error, 'members/consent');
  }
}
