import { NextResponse } from 'next/server';
import { requireSuperadmin } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { recomputeProfilePermissions, getRoleGrantedKeys } from '@/lib/rbac/recompute';
import { writeAdminAudit } from '@/lib/admin-audit';
import { recordSecurityEvent } from '@/lib/security/security-events';
import { withSchemaCacheRetry } from '@/lib/schema-cache-retry';

interface ProfileIdRow {
  id?: string | null;
}

interface AppRoleRow {
  name?: string | null;
}

function isSchemaCacheMissingTable(error: unknown) {
  const msg = error instanceof Error ? error.message : '';
  return msg.includes("Could not find the table") && msg.includes("in the schema cache");
}

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'Error';
}

type RecomputeResult = Awaited<ReturnType<typeof recomputeProfilePermissions>>;

async function afterRoleChange(opts: {
  req: Request;
  actor: { email?: string | null; user_metadata?: Record<string, unknown> | null };
  userId: string;
  email: string | null;
  action: 'ROLE_ASSIGN' | 'ROLE_UNASSIGN' | 'ROLE_CLEAR';
  roleId: string | null;
  roleName: string | null;
  result: RecomputeResult;
}) {
  const { actor, userId, result } = opts;
  await writeAdminAudit({
    adminEmail: actor.email || 'admin',
    adminName: String(actor.user_metadata?.full_name || actor.email || 'admin'),
    action: opts.action,
    targetId: userId,
    details: {
      email: opts.email,
      role_id: opts.roleId,
      role_name: opts.roleName,
      permissionKeys: result.enabledKeys,
      added: result.added,
      removed: result.removed,
    },
  });

  const actionCs = opts.action === 'ROLE_ASSIGN' ? 'přiřazena role' : opts.action === 'ROLE_UNASSIGN' ? 'odebrána role' : 'odebrány všechny role';
  const actionEn = opts.action === 'ROLE_ASSIGN' ? 'role assigned' : opts.action === 'ROLE_UNASSIGN' ? 'role removed' : 'all roles removed';
  await recordSecurityEvent({
    userId,
    email: opts.email,
    event: 'ADMIN_ROLE_CHANGED',
    req: opts.req,
    details: { action: opts.action, role_id: opts.roleId, role_name: opts.roleName, added: result.added, removed: result.removed, by: actor.email || null },
    detailCs: `${actionCs}${opts.roleName ? ` „${opts.roleName}“` : ''} (provedl ${actor.email || 'admin'})`,
    detailEn: `${actionEn}${opts.roleName ? ` "${opts.roleName}"` : ''} (by ${actor.email || 'admin'})`,
  });
}

export async function POST(req: Request) {
  try {
    const { user } = await requireSuperadmin(req);
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const action = String(body.action || '').trim().toLowerCase();
    let userId = String(body.userId || '').trim();
    const email = body.email ? String(body.email).trim().toLowerCase() : '';
    const roleId = body.roleId ? String(body.roleId) : '';

    const supabase = getServerSupabase();
    if (!userId && email) {
      const p = await withSchemaCacheRetry(supabase, () => supabase.from('profiles').select('id').eq('email', email).maybeSingle<ProfileIdRow>());
      if (p.error) throw p.error;
      userId = p.data?.id ? String(p.data.id) : '';
    }
    if (!userId) return NextResponse.json({ error: 'Missing userId' }, { status: 400 });

    // Snapshot grantů z rolí PŘED změnou (pro rozlišení ručních grantů v profiles).
    const prior = await getRoleGrantedKeys(supabase, userId);

    if (action === 'unassign' && roleId) {
      const roleNameRes = await supabase.from('app_roles').select('name').eq('id', roleId).maybeSingle<AppRoleRow>();
      await withSchemaCacheRetry(supabase, () =>
        supabase.from('app_user_roles').delete().eq('user_id', userId).eq('role_id', roleId).throwOnError(),
      );
      const result = await recomputeProfilePermissions(supabase, userId, prior.keys);
      await afterRoleChange({ req, actor: user, userId, email: email || null, action: 'ROLE_UNASSIGN', roleId, roleName: roleNameRes.data?.name || null, result });
      return NextResponse.json({ ok: true, computed: result.computed, enabledKeys: result.enabledKeys });
    }

    if (!roleId) {
      await withSchemaCacheRetry(supabase, () => supabase.from('app_user_roles').delete().eq('user_id', userId).throwOnError());
      const result = await recomputeProfilePermissions(supabase, userId, prior.keys);
      await afterRoleChange({ req, actor: user, userId, email: email || null, action: 'ROLE_CLEAR', roleId: null, roleName: null, result });
      return NextResponse.json({ ok: true, computed: result.computed, enabledKeys: result.enabledKeys });
    }

    const roleRes = await withSchemaCacheRetry(supabase, () => supabase.from('app_roles').select('id,name,permissions').eq('id', roleId).single<AppRoleRow>());
    if (roleRes.error) throw roleRes.error;
    const role = roleRes.data;

    await withSchemaCacheRetry(supabase, () =>
      supabase
        .from('app_user_roles')
        .upsert(
          [{ user_id: userId, role_id: roleId, assigned_at: new Date().toISOString(), assigned_by_email: user.email || null }],
          { onConflict: 'user_id,role_id' },
        )
        .throwOnError(),
    );

    const result = await recomputeProfilePermissions(supabase, userId, prior.keys);
    await afterRoleChange({ req, actor: user, userId, email: email || null, action: 'ROLE_ASSIGN', roleId, roleName: role?.name || null, result });

    return NextResponse.json({ ok: true, computed: result.computed, enabledKeys: result.enabledKeys });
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
