import { NextResponse } from 'next/server';
import { requireMember } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { readOnlyGuardResponse } from '@/lib/security/read-only';
import { getClientIp, rateLimit } from '@/lib/rate-limit';
import { hashIp } from '@/lib/voting/votes';
import { votingErrorResponse } from '@/lib/voting/member-api';
import { moduleApiGuard } from '@/lib/site/modules-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** POST { option } – odevzdání hlasu (konečné; váha = 1 + zastoupení podle platných plných mocí). */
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
    const body = (await req.json().catch(() => ({}))) as { option?: unknown };
    const option = String(body.option || '').trim().slice(0, 32);
    if (!option) return NextResponse.json({ error: 'VOTE_INVALID_OPTION' }, { status: 400 });
    const res = await getServerSupabase().rpc('formal_vote_cast', {
      p_vote_id: id,
      p_voter_id: user.id,
      p_option_key: option,
      p_ip_hash: hashIp(getClientIp(req)),
      p_user_agent: req.headers.get('user-agent'),
    });
    if (res.error) throw res.error;
    return NextResponse.json({ ok: true, ...(res.data as Record<string, unknown>) });
  } catch (error) {
    return votingErrorResponse(error);
  }
}
