import { NextResponse } from 'next/server';
import { requireSuperadmin } from '@/lib/server-auth';
import { writeAdminAudit } from '@/lib/admin-audit';
import { getRoleGrantedKeys, recomputeProfilePermissions } from '@/lib/rbac/recompute';
import { recordSecurityEvent } from '@/lib/security/security-events';
import { getServerSupabase } from '@/lib/supabase-server';
import { PROFILE_PERMISSION_KEYS_SET, RBAC_MODULE_CATEGORIES, RBAC_ROLE_TEMPLATES, diffPermissions } from '@/lib/rbac/registry';
import { readOnlyGuardResponse } from '@/lib/security/read-only';
import { withSchemaCacheRetry } from '@/lib/schema-cache-retry';

interface RoleRow {
  id?: string | null;
  name?: string | null;
  permissions?: Record<string, unknown> | null;
  color_hex?: string | null;
  description?: string | null;
  updated_at?: string | null;
  created_at?: string | null;
}

interface AssignmentRow {
  user_id?: string | null;
  role_id?: string | null;
  assigned_at?: string | null;
  assigned_by_email?: string | null;
}

interface ProfileListRow {
  id?: string | null;
  email?: string | null;
  first_name?: string | null;
  last_name?: string | null;
}

type PermissionsMap = Record<string, boolean>;

function toRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function isSchemaCacheMissingTable(error: unknown) {
  const msg = error instanceof Error ? error.message : '';
  return msg.includes("Could not find the table") && msg.includes("in the schema cache");
}

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'Error';
}

const ALLOWED_PROFILE_FIELDS = new Set([...PROFILE_PERMISSION_KEYS_SET, 'trustbox_admin']);

function pickPermissions(input: unknown): PermissionsMap {
  const out: PermissionsMap = {};
  for (const [k, v] of Object.entries(toRecord(input))) {
    if (!ALLOWED_PROFILE_FIELDS.has(k)) continue;
    out[k] = !!v;
  }
  return out;
}

export async function GET(req: Request) {
  try {
    await requireSuperadmin(req);
    const supabase = getServerSupabase();
    const roles = await withSchemaCacheRetry(supabase, () =>
      supabase.from('app_roles').select('id,name,description,permissions,color_hex,updated_at,created_at').order('name', { ascending: true }),
    );
    if (roles.error) throw roles.error;

    const assignmentsRes = await withSchemaCacheRetry(supabase, () =>
      supabase.from('app_user_roles').select('user_id, role_id, assigned_at, assigned_by_email').order('assigned_at', { ascending: false }),
    );
    if (assignmentsRes.error) throw assignmentsRes.error;
    const assignments = assignmentsRes.data || [] as AssignmentRow[];

    const userIds = Array.from(new Set(assignments.map((a) => String(a.user_id)).filter(Boolean)));
    let profilesById: Record<string, ProfileListRow> = {};
    if (userIds.length) {
      const profRes = await withSchemaCacheRetry(supabase, () => supabase.from('profiles').select('id,email,first_name,last_name').in('id', userIds));
      if (profRes.error) throw profRes.error;
      profilesById = Object.fromEntries(((profRes.data || []) as ProfileListRow[]).map((p) => [String(p.id), p]));
    }
    const assignmentsWithProfiles = assignments.map((a) => ({ ...a, profiles: profilesById[String(a.user_id)] || null }));

    // Auditní stopa změn rolí (best-effort; chybějící tabulka nesmí shodit správu rolí).
    let audit: unknown[] = [];
    try {
      const auditRes = await supabase
        .from('admin_logs')
        .select('id, created_at, admin_email, admin_name, action, target_id, details')
        .or('action.like.ROLE_*,action.eq.USER_PERMISSIONS_UPDATE')
        .order('created_at', { ascending: false })
        .limit(40);
      if (!auditRes.error) audit = auditRes.data || [];
    } catch {}

    return NextResponse.json({
      ok: true,
      roles: roles.data || [],
      assignments: assignmentsWithProfiles,
      permissionKeys: Array.from(ALLOWED_PROFILE_FIELDS),
      categories: RBAC_MODULE_CATEGORIES,
      templates: RBAC_ROLE_TEMPLATES,
      audit,
    });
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

export async function POST(req: Request) {
  const readOnlyBlocked = await readOnlyGuardResponse(req);
  if (readOnlyBlocked) return readOnlyBlocked;
  try {
    const { user } = await requireSuperadmin(req);
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const roleId = body.id ? String(body.id) : null;
    const name = String(body.name || '').trim();
    const colorHex = String(body.color_hex || body.colorHex || '').trim() || '#16a34a';
    const permissions = pickPermissions(body.permissions);
    const description = body.description == null ? null : String(body.description).trim().slice(0, 500) || null;
    const confirmCritical = body.confirmCritical === true;
    if (!name || name.length < 2) return NextResponse.json({ error: 'Missing name' }, { status: 400 });

    if (!/^#[0-9a-f]{6}$/i.test(colorHex)) return NextResponse.json({ error: 'Invalid color' }, { status: 400 });

    const supabase = getServerSupabase();
    const now = new Date().toISOString();

    // Stav před změnou: původní oprávnění role + granty držitelů role (kvůli diffu a přepočtu cache).
    let previousPermissions: PermissionsMap = {};
    const priorByUser = new Map<string, Set<string>>();
    if (roleId) {
      const prev = await supabase.from('app_roles').select('permissions').eq('id', roleId).maybeSingle<RoleRow>();
      if (prev.error) throw prev.error;
      previousPermissions = pickPermissions(prev.data?.permissions);
      const holders = await supabase.from('app_user_roles').select('user_id').eq('role_id', roleId);
      if (holders.error) throw holders.error;
      for (const h of (holders.data || []) as AssignmentRow[]) {
        const uid = String(h.user_id || '');
        if (uid && !priorByUser.has(uid)) priorByUser.set(uid, (await getRoleGrantedKeys(supabase, uid)).keys);
      }
    }

    // Změna oprávnění SuperAdmin je kritická: klient musí projít dvoustupňovým potvrzením.
    const preDiff = diffPermissions(previousPermissions, permissions);
    if (preDiff.critical.length && !confirmCritical) {
      return NextResponse.json(
        { error: 'Změna oprávnění SuperAdmin vyžaduje dvoustupňové potvrzení. / Critical change requires confirmation.', critical: preDiff.critical },
        { status: 428 },
      );
    }

    const up = await withSchemaCacheRetry(supabase, () =>
      roleId
        ? supabase
            .from('app_roles')
            .update({ name, description, permissions, color_hex: colorHex, updated_at: now })
            .eq('id', roleId)
            .select('id,name,description,permissions,color_hex,updated_at,created_at')
            .single<RoleRow>()
        : supabase
            .from('app_roles')
            .insert([{ name, description, permissions, color_hex: colorHex, updated_at: now }])
            .select('id,name,description,permissions,color_hex,updated_at,created_at')
            .single<RoleRow>(),
    );
    if (up.error) throw up.error;

    const enabledNow = Object.keys(permissions).filter((k) => permissions[k]);
    const enabledBefore = Object.keys(previousPermissions).filter((k) => previousPermissions[k]);
    const added = enabledNow.filter((k) => !enabledBefore.includes(k));
    const removed = enabledBefore.filter((k) => !enabledNow.includes(k));

    // Přepočet cache oprávnění v profiles (RLS) pro všechny držitele role.
    const affectedUsers: string[] = [];
    if (added.length || removed.length) {
      for (const [uid, priorKeys] of priorByUser) {
        try {
          await recomputeProfilePermissions(supabase, uid, priorKeys);
          affectedUsers.push(uid);
        } catch {}
      }
    }

    await writeAdminAudit({
      adminEmail: user.email || 'admin',
      adminName: String(user.user_metadata?.full_name || user.email || 'admin'),
      action: roleId ? 'ROLE_UPDATE' : 'ROLE_CREATE',
      targetId: String(up.data.id),
      details: { name, color_hex: colorHex, permissionKeys: enabledNow, added, removed, affected_users: affectedUsers.length, critical: preDiff.critical.length > 0 },
    });

    if (preDiff.critical.length) {
      await writeAdminAudit({
        adminEmail: user.email || 'admin',
        adminName: String(user.user_metadata?.full_name || user.email || 'admin'),
        action: 'ROLE_SUPERADMIN_CHANGE',
        targetId: String(up.data.id),
        details: {
          role_id: String(up.data.id),
          role_name: name,
          added: preDiff.added.filter((k) => preDiff.critical.includes(k)),
          removed: preDiff.removed.filter((k) => preDiff.critical.includes(k)),
          affected_users: Array.from(priorByUser.keys()),
          confirmed_two_step: true,
        },
      });
    }

    // Bezpečnostní upozornění držitelům role, jejichž oprávnění se změnila (omezeno, ať nevznikne spam).
    for (const uid of affectedUsers.slice(0, 50)) {
      await recordSecurityEvent({
        userId: uid,
        event: 'ADMIN_ROLE_CHANGED',
        req,
        details: { action: 'ROLE_UPDATE', role_id: String(up.data.id), role_name: name, added, removed, by: user.email || null },
        detailCs: `upravena oprávnění role „${name}“ (+${added.length} / −${removed.length})`,
        detailEn: `permissions of role "${name}" changed (+${added.length} / −${removed.length})`,
      });
    }

    return NextResponse.json({ ok: true, role: up.data });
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
