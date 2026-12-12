import { NextResponse } from 'next/server';
import { requireMember } from '@/lib/server-auth';
import { routeError } from '@/lib/http/route-error';
import { getLeaderboard, type LeaderboardPeriod } from '@/lib/gamification/leaderboard';
import { moduleApiGuard } from '@/lib/site/modules-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const PERIODS: LeaderboardPeriod[] = ['semester', 'year', 'all'];

/** GET ?period=semester|year|all – žebříček členů podle získaných bodů + moje pořadí. */
export async function GET(req: Request) {
  const moduleBlocked = await moduleApiGuard(req, 'gamifikace');
  if (moduleBlocked) return moduleBlocked;

  try {
    const { user } = await requireMember(req);
    const raw = new URL(req.url).searchParams.get('period') as LeaderboardPeriod | null;
    const period = raw && PERIODS.includes(raw) ? raw : 'semester';
    const board = await getLeaderboard(user.id, period, 20);
    // userId ostatních členů ven neposíláme.
    const strip = <T extends { userId: string }>(e: T) => {
      const { userId: _omit, ...rest } = e;
      void _omit;
      return rest;
    };
    return NextResponse.json(
      { ok: true, period: board.period, since: board.since, participants: board.participants, entries: board.entries.map(strip), me: board.me ? strip(board.me) : null },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (e) {
    return routeError(e);
  }
}
