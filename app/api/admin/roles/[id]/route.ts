import { NextResponse } from 'next/server';
import { requireSuperadmin } from '@/lib/server-auth';
import { writeAdminAudit } from '@/lib/admin-audit';
import { getServerSupabase } from '@/lib/supabase-server';
import { withSchemaCacheRetry } from '@/lib/schema-cache-retry';
import { readOnlyGuardResponse } from '@/lib/security/read-only';

function isSchemaCacheMissingTable(error: unknown) {
  const msg = error instanceof Error ? error.message : '';
  return msg.includes("Could not find the table") && msg.includes("in the schema cache");
}

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'Error';
}

export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const readOnlyBlocked = await readOnlyGuardResponse(req);
  if (readOnlyBlocked) return readOnlyBlocked;
  try {
    const { user } = await requireSuperadmin(req);
    const { id } = await ctx.params;
    const supabase = getServerSupabase();
    const holders = await supabase.from('app_user_roles').select('user_id', { count: 'exact', head: true }).eq('role_id', id);
    if (!holders.error && (holders.count || 0) > 0) {
      return NextResponse.json(
        { error: `Roli nelze smazat: je přiřazena ${holders.count} uživatelům. Nejdřív ji odeberte. / Role is still assigned.` },
        { status: 409 },
      );
    }
    const roleRow = await supabase.from('app_roles').select('name, permissions').eq('id', id).maybeSingle();
    if (roleRow.error) throw roleRow.error;
    if (!roleRow.data) return NextResponse.json({ error: 'Not found' }, { status: 404 });

    // Dvoustupňové potvrzení: klient musí poslat přesný název role (opsaný v 2. kroku).
    const url = new URL(req.url);
    const confirmName = String(url.searchParams.get('confirm') || '').trim();
    const roleName = String(roleRow.data.name || '').trim();
    if (!confirmName || confirmName !== roleName) {
      await writeAdminAudit({
        adminEmail: user.email || 'admin',
        adminName: String(user.user_metadata?.full_name || user.email || 'admin'),
        action: 'ROLE_DELETE_REJECTED',
        targetId: String(id),
        details: { name: roleName, reason: 'confirmation_mismatch' },
      });
      return NextResponse.json({ error: 'Smazání role vyžaduje potvrzení názvem role. / Confirmation required.' }, { status: 428 });
    }
    const permsRecord = (roleRow.data.permissions || {}) as Record<string, unknown>;
    const del = await withSchemaCacheRetry(supabase, () => supabase.from('app_roles').delete().eq('id', id));
    if (del.error) throw del.error;

    await writeAdminAudit({
      adminEmail: user.email || 'admin',
      adminName: String(user.user_metadata?.full_name || user.email || 'admin'),
      action: 'ROLE_DELETE',
      targetId: String(id),
      details: { name: roleName, permissions: permsRecord, critical: true, superadmin_role: permsRecord.can_manage_admins === true, confirmed_two_step: true },
    });

    return NextResponse.json({ ok: true });
  } catch (error: unknown) {
    if (isSchemaCacheMissingTable(error)) {
      return NextResponse.json(
        {
          error:
            "Role nejsou v DB vytvořené. Spusť migraci `supabase/migrations/20260414174635_26_app_roles.sql` v Supabase (SQL editor) a případně restartuj API, aby se obnovil schema cache.",
        },
        { status: 501 },
      );
    }
    const message = getErrorMessage(error);
    const status = message === 'Unauthorized' ? 401 : message === 'Forbidden' ? 403 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
