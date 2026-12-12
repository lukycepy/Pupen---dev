import { NextResponse } from 'next/server';
import { requireMember } from '@/lib/server-auth';
import { readOnlyGuardResponse } from '@/lib/security/read-only';
import { isUuid, routeError } from '@/lib/http/route-error';
import { currentSemester, loadMemberChallenges, logCompletion } from '@/lib/gamification/challenges';
import { rateLimit } from '@/lib/rate-limit';
import { moduleApiGuard } from '@/lib/site/modules-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET → aktivní semestrální výzvy s mým postupem. */
export async function GET(req: Request) {
  const moduleBlocked = await moduleApiGuard(req, 'gamifikace');
  if (moduleBlocked) return moduleBlocked;

  try {
    const { user } = await requireMember(req);
    return NextResponse.json({ ok: true, semester: currentSemester(), challenges: await loadMemberChallenges(user.id) });
  } catch (e) {
    return routeError(e);
  }
}

/** POST { challengeId, note?, proof_url? } → přihlášení splnění. */
export async function POST(req: Request) {
  const moduleBlocked = await moduleApiGuard(req, 'gamifikace');
  if (moduleBlocked) return moduleBlocked;

  try {
    const { user } = await requireMember(req);
    const ro = await readOnlyGuardResponse(req);
    if (ro) return ro;
    const rl = await rateLimit({ bucket: 'challenge_log', key: user.id, windowMs: 60 * 60_000, max: 30 });
    if (!rl.ok) return NextResponse.json({ error: 'TOO_MANY' }, { status: 429 });
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    if (!isUuid(b.challengeId)) return NextResponse.json({ error: 'INVALID_INPUT' }, { status: 400 });
    const note = String(b.note ?? '').trim().slice(0, 500) || null;
    const proofRaw = String(b.proof_url ?? '').trim().slice(0, 500);
    const proof = /^https?:\/\//i.test(proofRaw) ? proofRaw : null;
    return NextResponse.json({ ok: true, ...(await logCompletion(user.id, b.challengeId, note, proof)) });
  } catch (e) {
    return routeError(e);
  }
}
