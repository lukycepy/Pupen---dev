import { NextResponse } from 'next/server';
import { getBearerToken, requireSuperadmin } from '@/lib/server-auth';
import { badRequest, routeError } from '@/lib/http/route-error';
import { readOnlyGuardResponse } from '@/lib/security/read-only';
import { writeAdminAudit } from '@/lib/admin-audit';
import { getSecuritySettings, parseEmailList, updateSecuritySettings } from '@/lib/security/site-settings';
import { tokenAal } from '@/lib/security/admin-mfa';
import { AUDIT_RETENTION_DAYS } from '@/lib/audit/retention';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    await requireSuperadmin(req);
    const s = await getSecuritySettings(true);
    return NextResponse.json({
      ok: true,
      requireAdmin2fa: s.require_admin_2fa,
      auditBackupEmails: s.audit_backup_emails,
      auditRetentionDays: AUDIT_RETENTION_DAYS,
      auditRetentionLastRunAt: s.audit_retention_last_run_at,
      auditRetentionLastError: s.audit_retention_last_error,
      currentAal: tokenAal(getBearerToken(req)),
    });
  } catch (e) {
    return routeError(e);
  }
}

/** PUT { requireAdmin2fa?, auditBackupEmails? } */
export async function PUT(req: Request) {
  const blocked = await readOnlyGuardResponse(req);
  if (blocked) return blocked;
  try {
    const { user } = await requireSuperadmin(req);
    const b = (await req.json().catch(() => ({}))) as { requireAdmin2fa?: unknown; auditBackupEmails?: unknown };
    const before = await getSecuritySettings(true);
    const patch: Record<string, unknown> = {};
    if (typeof b.requireAdmin2fa === 'boolean') {
      // Pojistka proti zamčení: zapnout lze jen ze session ověřené 2FA (AAL2).
      if (b.requireAdmin2fa && tokenAal(getBearerToken(req)) !== 'aal2') return badRequest('OWN_2FA_REQUIRED');
      patch.require_admin_2fa = b.requireAdmin2fa;
    }
    if (b.auditBackupEmails !== undefined) patch.audit_backup_emails = parseEmailList(b.auditBackupEmails);
    if (!Object.keys(patch).length) return badRequest('NOTHING_TO_SAVE');
    await updateSecuritySettings(patch, user.email || null);
    await writeAdminAudit({
      adminEmail: user.email,
      action: 'SECURITY_SETTINGS_UPDATE',
      targetId: 'site_settings',
      details: { entity_type: 'site_settings', before: { require_admin_2fa: before.require_admin_2fa, audit_backup_count: before.audit_backup_emails.length }, after: { require_admin_2fa: patch.require_admin_2fa ?? before.require_admin_2fa, audit_backup_count: Array.isArray(patch.audit_backup_emails) ? patch.audit_backup_emails.length : before.audit_backup_emails.length } },
    });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return routeError(e);
  }
}
