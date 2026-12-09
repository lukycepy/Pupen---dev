import { NextResponse } from 'next/server';
import { requireCronRequest } from '@/lib/cron-auth';
import { rateLimit, getClientIp } from '@/lib/rate-limit';
import { writeServerLog } from '@/lib/logs/server-logger';
import { applyReadOnlyChange, parseReadOnlyAction, ReadOnlyInputError } from '@/lib/security/read-only-admin';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * Nouzové / automatické přepnutí Read-Only režimu (monitoring, systémový cron, incident runbook).
 * Autorizace: CRON_SECRET v hlavičce `x-cron-secret` nebo `Authorization: Bearer`.
 * Body: { action: 'enable' | 'disable', reason_cs?, reason_en?, auto_disable_at? }
 */
export async function POST(req: Request) {
  const ip = getClientIp(req) || 'unknown';
  const rl = await rateLimit({ bucket: 'read_only_emergency', key: ip, windowMs: 60_000, max: 10 });
  if (!rl.ok) return NextResponse.json({ error: 'Too many requests' }, { status: 429 });

  if (!(await requireCronRequest(req))) {
    await writeServerLog({ level: 'warn', category: 'security', message: 'Read-only emergency endpoint: unauthorized attempt', data: { ip }, req }).catch(() => {});
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const action = parseReadOnlyAction(body.action);
    if (action !== 'enable' && action !== 'disable') return NextResponse.json({ error: 'Invalid action' }, { status: 400 });

    const { before, after } = await applyReadOnlyChange({
      action,
      reasonCs: body.reason_cs,
      reasonEn: body.reason_en,
      autoDisableAt: body.auto_disable_at,
      actor: 'automation',
      source: 'automation',
    });

    await writeServerLog({
      level: 'warn',
      category: 'security',
      message: `Read-only mode ${action} via emergency endpoint`,
      data: { before: before.active, after: after.active, ip },
      req,
    }).catch(() => {});

    return NextResponse.json({ ok: true, status: after });
  } catch (error: unknown) {
    if (error instanceof ReadOnlyInputError) return NextResponse.json({ error: error.message }, { status: 400 });
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Error' }, { status: 500 });
  }
}
