import { NextResponse } from 'next/server';
import { requireCronRequest } from '@/lib/cron-auth';
import { runAuditRetention } from '@/lib/audit/retention';
import { purgeExpiredTrash } from '@/lib/trash';
import { logSystemAudit } from '@/lib/audit/audit-log';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Denní údržba: 90denní retence audit logu (záloha JSON + CSV e-mailem → smazání) a vysypání koše (30 dní). */
export async function GET(req: Request) {
  if (!(await requireCronRequest(req))) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  const out: Record<string, unknown> = {};
  try {
    out.audit = await runAuditRetention();
  } catch (e) {
    out.audit = { error: e instanceof Error ? e.message : 'Error' };
  }
  try {
    out.trash = await purgeExpiredTrash();
  } catch (e) {
    out.trash = { error: e instanceof Error ? e.message : 'Error' };
  }
  await logSystemAudit({ actorType: 'cron', action: 'CRON_RESULT', entityType: 'cron', entityId: 'audit-retention', details: out });
  return NextResponse.json({ ok: true, ...out });
}
