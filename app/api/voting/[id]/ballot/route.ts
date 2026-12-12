import { NextResponse } from 'next/server';
import { requireMember } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { readOnlyGuardResponse } from '@/lib/security/read-only';
import { getClientIp, rateLimit } from '@/lib/rate-limit';
import { buildReceiptHash, hashIp } from '@/lib/voting/votes';
import { votingErrorResponse } from '@/lib/voting/member-api';
import { moduleApiGuard } from '@/lib/site/modules-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const clean = (v: unknown) => String(v || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 32);

/**
 * POST { option } | { options: [] } | { ranked: [] } | { abstain: true }
 * Tajné hlasování: účast a lístek se ukládají odděleně, volič dostane receipt hash.
 * Veřejné: jmenovitý lístek (změnitelný do uzavření, pokud to hlasování povoluje).
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const moduleBlocked = await moduleApiGuard(req, 'hlasovani');
  if (moduleBlocked) return moduleBlocked;
  const blocked = await readOnlyGuardResponse(req);
  if (blocked) return blocked;
  try {
    const { user } = await requireMember(req);
    const rl = await rateLimit({ bucket: 'formal_vote_cast', key: user.id, windowMs: 60_000, max: 10 });
    if (!rl.ok) return NextResponse.json({ error: 'RATE_LIMITED' }, { status: 429 });
    const { id } = await ctx.params;
    const body = (await req.json().catch(() => ({}))) as { option?: unknown; options?: unknown; ranked?: unknown; abstain?: unknown };
    const abstain = body.abstain === true;
    const options = Array.isArray(body.options) ? body.options.map(clean).filter(Boolean).slice(0, 20) : body.option ? [clean(body.option)].filter(Boolean) : [];
    const ranked = Array.isArray(body.ranked) ? body.ranked.map(clean).filter(Boolean).slice(0, 20) : [];
    if (!abstain && !options.length && !ranked.length) return NextResponse.json({ error: 'VOTE_INVALID_OPTION' }, { status: 400 });
    const receipt = buildReceiptHash(id, { options, ranked, abstain });
    const res = await getServerSupabase().rpc('formal_vote_cast_v2', {
      p_vote_id: id,
      p_voter_id: user.id,
      p_option_keys: options,
      p_ranked: ranked,
      p_abstain: abstain,
      p_receipt_hash: receipt,
      p_ip_hash: hashIp(getClientIp(req)),
      p_user_agent: req.headers.get('user-agent'),
    });
    if (res.error) throw res.error;
    return NextResponse.json({ ok: true, ...(res.data as Record<string, unknown>) });
  } catch (error) {
    return votingErrorResponse(error);
  }
}
