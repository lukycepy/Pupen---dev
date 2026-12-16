import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { loadPermissionKeys } from '@/lib/admin-modules';
import {
  PROFILE_COLUMNS,
  ROLES,
  accessRank,
  roleRank,
  toProfile,
  type ModulePermissions,
  type Profile,
} from '@/lib/rbac';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Body = z
  .object({
    role: z.enum(ROLES).optional(),
    is_active: z.boolean().optional(),
    module_permissions: z.record(z.string(), z.enum(['view', 'edit'])).optional(),
  })
  .strict()
  .refine((b) => b.role !== undefined || b.is_active !== undefined || b.module_permissions !== undefined);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function samePermissions(a: ModulePermissions, b: ModulePermissions) {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const key of keys) if (a[key] !== b[key]) return false;
  return true;
}

/**
 * Změna role, aktivace / deaktivace a modulových oprávnění uživatele.
 *
 * Pravidla:
 * - nikdo nemění sám sebe (role, oprávnění ani stav účtu),
 * - superadmin smí vše (kromě odebrání posledního aktivního superadmina; to hlídá i trigger v DB),
 * - ostatní spravují jen uživatele s nižší rolí, přidělují jen nižší role a jen oprávnění,
 *   která sami mají (u měněných klíčů nesmí stará ani nová úroveň přesáhnout tu jejich).
 */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const actor = await requireModulePermission(req, 'users', 'edit');
    const { id } = await params;
    if (!UUID_RE.test(id)) return jsonError('not_found', 404);

    const parsed = Body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const body = parsed.data;

    if (id === actor.user.id) return jsonError('self_change', 403);

    const supabase = getServerSupabase();
    const { data: row, error: loadError } = await supabase.from('profiles').select(PROFILE_COLUMNS).eq('id', id).maybeSingle();
    if (loadError) throw loadError;
    if (!row) return jsonError('not_found', 404);
    const target: Profile = toProfile(row as Record<string, unknown>);

    const actorIsSuper = actor.profile.role === 'superadmin';
    const actorRank = roleRank(actor.profile.role);

    if (!actorIsSuper) {
      if (target.role === 'superadmin' || body.role === 'superadmin') return jsonError('superadmin_only', 403);
      if (roleRank(target.role) >= actorRank) return jsonError('role_hierarchy', 403);
      if (body.role && roleRank(body.role) >= actorRank) return jsonError('role_hierarchy', 403);
    }

    // Oprávnění: jen známé klíče, bez eskalace nad vlastní úroveň.
    let nextPermissions: ModulePermissions | undefined;
    if (body.module_permissions) {
      const allowedKeys = new Set(await loadPermissionKeys());
      nextPermissions = {};
      for (const [key, level] of Object.entries(body.module_permissions)) {
        if (!allowedKeys.has(key)) return jsonError('invalid_input', 400);
        nextPermissions[key] = level;
      }
      if (!actorIsSuper) {
        const keys = new Set([...Object.keys(nextPermissions), ...Object.keys(target.module_permissions)]);
        for (const key of keys) {
          const before = target.module_permissions[key];
          const after = nextPermissions[key];
          if (before === after) continue;
          // Dočasně delegovaná práva se nedají udělit natrvalo (ADM-010).
          const own = actor.profile.role === 'superadmin' ? 2 : accessRank((actor.profile.own_permissions ?? actor.profile.module_permissions)[key]);
          if (accessRank(before) > own || accessRank(after) > own) return jsonError('permission_exceeds', 403);
        }
      }
      if (samePermissions(nextPermissions, target.module_permissions)) nextPermissions = undefined;
    }

    const update: Record<string, unknown> = {};
    if (body.role !== undefined && body.role !== target.role) update.role = body.role;
    if (body.is_active !== undefined && body.is_active !== target.is_active) update.is_active = body.is_active;
    if (nextPermissions) update.module_permissions = nextPermissions;

    if (!Object.keys(update).length) {
      return NextResponse.json({ user: target }, { headers: NO_STORE_HEADERS });
    }

    // Aplikační kontrola posledního superadmina (DB trigger je druhá pojistka proti souběhu).
    const losesSuper = target.role === 'superadmin' && target.is_active && (update.role !== undefined || update.is_active === false);
    if (losesSuper) {
      const { count, error } = await supabase
        .from('profiles')
        .select('id', { count: 'exact', head: true })
        .eq('role', 'superadmin')
        .eq('is_active', true)
        .neq('id', target.id);
      if (error) throw error;
      if (!count) return jsonError('last_superadmin', 409);
    }

    const { data: updatedRow, error: updateError } = await supabase.from('profiles').update(update).eq('id', id).select(PROFILE_COLUMNS).single();
    if (updateError) {
      if (updateError.message?.includes('last_superadmin')) return jsonError('last_superadmin', 409);
      throw updateError;
    }
    const updated = toProfile(updatedRow as Record<string, unknown>);

    // Deaktivovaný účet se nepřihlásí ani přímo přes Supabase Auth (ban), aktivace ban zruší.
    if (update.is_active !== undefined) {
      const { error: banError } = await supabase.auth.admin.updateUserById(id, {
        ban_duration: update.is_active ? 'none' : '876000h',
      });
      if (banError) console.error('[admin/users] Synchronizace banu selhala:', banError.message);
    }

    const target_label = { targetType: 'profile', targetId: id, details: { email: target.email } };
    if (update.role !== undefined) {
      await logAdminAction(actor, { action: 'user.role_changed', ...target_label, oldValue: target.role, newValue: updated.role });
    }
    if (update.is_active !== undefined) {
      await logAdminAction(actor, {
        action: updated.is_active ? 'user.activated' : 'user.deactivated',
        ...target_label,
        oldValue: target.is_active,
        newValue: updated.is_active,
      });
    }
    if (update.module_permissions !== undefined) {
      await logAdminAction(actor, {
        action: 'user.permissions_changed',
        ...target_label,
        oldValue: target.module_permissions,
        newValue: updated.module_permissions,
      });
    }

    return NextResponse.json({ user: updated }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/users/[id]');
  }
}
