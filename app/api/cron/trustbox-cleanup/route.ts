import { NextResponse } from 'next/server';
import { requireCronRequest } from '@/lib/cron-auth';
import { purgeExpiredAnonVerifications, runAnonSlaCheck } from '@/lib/trustbox/anon';
import { isAnonTrustBoxConfigured } from '@/lib/trustbox/anon-crypto';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Spouštět každých 5 minut: tvrdě maže nedokončená anonymní ověření (> 5 min) a hlídá SLA 48 h. */
export async function GET(req: Request) {
  if (!(await requireCronRequest(req))) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  try {
    const purged = await purgeExpiredAnonVerifications();
    const sla = isAnonTrustBoxConfigured() ? await runAnonSlaCheck() : { overdue: 0, notified: 0 };
    // Výsledek bez jakéhokoli obsahu nebo identifikátorů podnětů.
    return NextResponse.json({ ok: true, purged, sla });
  } catch {
    return NextResponse.json({ error: 'Internal error' }, { status: 500 });
  }
}
