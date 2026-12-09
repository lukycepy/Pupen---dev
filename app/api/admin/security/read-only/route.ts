import { NextResponse } from 'next/server';
import { requireSuperadmin } from '@/lib/server-auth';
import { writeAdminAudit } from '@/lib/admin-audit';
import { writeServerLog } from '@/lib/logs/server-logger';
import { getReadOnlyStatus, syncReadOnlyScheduleAudit } from '@/lib/security/read-only';
import { applyReadOnlyChange, parseReadOnlyAction, ReadOnlyInputError } from '@/lib/security/read-only-admin';

export const dynamic = 'force-dynamic';

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'Error';
}

function errorResponse(error: unknown) {
  if (error instanceof ReadOnlyInputError) return NextResponse.json({ error: error.message }, { status: 400 });
  const message = getErrorMessage(error);
  const status = message === 'Unauthorized' ? 401 : message === 'Forbidden' ? 403 : 500;
  return NextResponse.json({ error: message }, { status });
}

/** Plný stav Read-Only režimu (jen superadmin). */
export async function GET(req: Request) {
  try {
    await requireSuperadmin(req);
    const status = await getReadOnlyStatus({ fresh: true });
    // Superadmin vidí stav → případný automatický přechod rovnou zalogujeme (idempotentní, právě jednou).
    if (typeof status.last_logged_active === 'boolean' && status.last_logged_active !== status.active) {
      await syncReadOnlyScheduleAudit().catch(() => null);
    }
    return NextResponse.json({ ok: true, status }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error: unknown) {
    return errorResponse(error);
  }
}

/**
 * Zapnutí / naplánování / vypnutí režimu. Tento endpoint je v proxy výjimkou z blokace,
 * aby šel režim vypnout i když je aktivní.
 * Body: { action: 'enable' | 'schedule' | 'disable', reason_cs?, reason_en?, auto_enable_at?, auto_disable_at? }
 */
export async function POST(req: Request) {
  try {
    const { user } = await requireSuperadmin(req);
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const action = parseReadOnlyAction(body.action);
    if (!action) return NextResponse.json({ error: 'Invalid action' }, { status: 400 });

    const actor = user.email || user.id;
    const { before, after } = await applyReadOnlyChange({
      action,
      reasonCs: body.reason_cs,
      reasonEn: body.reason_en,
      autoEnableAt: body.auto_enable_at,
      autoDisableAt: body.auto_disable_at,
      actor,
      source: 'manual',
    });

    await writeAdminAudit({
      adminEmail: user.email || 'admin',
      adminName: String(user.user_metadata?.full_name || user.email || 'admin'),
      action: `READ_ONLY_${action.toUpperCase()}`,
      targetId: 'site_public_config:read_only',
      details: { before: before.active, after: after.active, reason_cs: after.reason_cs, reason_en: after.reason_en, auto_enable_at: after.auto_enable_at, auto_disable_at: after.auto_disable_at },
    });
    await writeServerLog({
      level: action === 'disable' ? 'info' : 'warn',
      category: 'security',
      message: `Read-only mode ${action} by ${actor}`,
      data: { active: after.active, source: 'manual' },
      userId: user.id,
      req,
    }).catch(() => {});

    return NextResponse.json({ ok: true, status: after });
  } catch (error: unknown) {
    return errorResponse(error);
  }
}
