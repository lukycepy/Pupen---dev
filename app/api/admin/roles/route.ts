import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission, type AuthContext } from '@/lib/auth';
import { loadPermissionKeys } from '@/lib/admin-modules';
import { readJson, uuidSchema } from '@/lib/admin-content-server';
import { accessRank, type ModulePermissions } from '@/lib/rbac';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const permissions = z.record(z.string(), z.enum(['view', 'edit']));
const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('save_role'), id: uuidSchema.optional(), name: z.string().trim().min(2).max(60), permissions }).strict(),
  z.object({ action: z.literal('delete_role'), id: uuidSchema }).strict(),
  z.object({ action: z.literal('assign'), role_id: uuidSchema, user_id: uuidSchema, assigned: z.boolean() }).strict(),
  z
    .object({ action: z.literal('delegate'), from_user: uuidSchema, to_user: uuidSchema, permissions, starts_at: z.string().datetime({ offset: true }), ends_at: z.string().datetime({ offset: true }), note: z.string().trim().max(300).default('') })
    .strict(),
  z.object({ action: z.literal('revoke'), id: uuidSchema }).strict(),
]);

/** Vlastní role (ADM-009) a delegace (ADM-010). */
export async function GET(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'users', 'view');
    const supabase = getServerSupabase();
    const [roles, assignments, delegations, staff, keys] = await Promise.all([
      supabase.from('admin_roles').select('id, name, permissions').order('name'),
      supabase.from('admin_role_assignments').select('role_id, user_id'),
      supabase.from('permission_delegations').select('id, from_user, to_user, permissions, starts_at, ends_at, note, revoked_at').gt('ends_at', new Date().toISOString()).is('revoked_at', null).order('starts_at'),
      supabase.from('profiles').select('id, full_name, username, email, role').in('role', ['moderator', 'admin', 'superadmin']).eq('is_active', true).order('full_name'),
      loadPermissionKeys(),
    ]);
    for (const r of [roles, assignments, delegations, staff]) if (r.error) throw r.error;
    return NextResponse.json(
      {
        roles: roles.data,
        assignments: assignments.data,
        delegations: delegations.data,
        staff: (staff.data ?? []).map((s) => ({ id: s.id as string, name: (s.full_name as string) || (s.username as string) || (s.email as string) || '—', email: (s.email as string) || '', role: s.role as string })),
        keys,
        viewer: { id: ctx.user.id, isSuper: ctx.profile.role === 'superadmin', own: ctx.profile.own_permissions ?? ctx.profile.module_permissions },
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    return authErrorResponse(error, 'admin/roles');
  }
}

async function validKeys(perms: ModulePermissions) {
  const allowed = new Set(await loadPermissionKeys());
  const keys = Object.keys(perms);
  return keys.length > 0 && keys.every((k) => allowed.has(k));
}

/**
 * Role definuje a přiřazuje jen superadmin. Delegovat smí každý s users/edit ze svého účtu a jen to, co trvale
 * sám má (klíč `users` jen superadmin); superadmin i za jiného.
 */
export async function POST(req: Request) {
  try {
    const ctx: AuthContext = await requireModulePermission(req, 'users', 'edit');
    const parsed = Body.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const body = parsed.data;
    const isSuper = ctx.profile.role === 'superadmin';
    const supabase = getServerSupabase();
    const done = async (action: string, targetId: string | null, details: Record<string, unknown>) => {
      await logAdminAction(ctx, { action, targetType: 'permissions', targetId, details });
      return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
    };

    if (body.action === 'delegate') {
      if (body.from_user === body.to_user || Date.parse(body.ends_at) <= Math.max(Date.now(), Date.parse(body.starts_at))) return jsonError('invalid_input', 400);
      if (!(await validKeys(body.permissions))) return jsonError('invalid_input', 400);
      if (!isSuper) {
        if (body.from_user !== ctx.user.id) return jsonError('superadmin_only', 403);
        const own = ctx.profile.own_permissions ?? ctx.profile.module_permissions;
        if (Object.entries(body.permissions).some(([k, v]) => k === 'users' || accessRank(v) > accessRank(own[k]))) return jsonError('permission_exceeds', 403);
      }
      // Příjemcem i zdrojem může být jen aktivní člověk z administrace (jinak by delegace nic nedělala).
      const { data: people, error: peopleError } = await supabase.from('profiles').select('id').in('id', [body.from_user, body.to_user]).in('role', ['moderator', 'admin', 'superadmin']).eq('is_active', true);
      if (peopleError) throw peopleError;
      if ((people ?? []).length !== 2) return jsonError('invalid_input', 400);
      const { action: _action, ...row } = body;
      void _action;
      const { data, error } = await supabase.from('permission_delegations').insert(row).select('id').single();
      if (error) throw error;
      return done('permissions.delegated', data.id as string, { to_user: body.to_user, from_user: body.from_user, permissions: body.permissions, ends_at: body.ends_at });
    }

    if (body.action === 'revoke') {
      let query = supabase.from('permission_delegations').update({ revoked_at: new Date().toISOString() }).eq('id', body.id).is('revoked_at', null);
      if (!isSuper) query = query.eq('from_user', ctx.user.id);
      const { data, error } = await query.select('id').maybeSingle();
      if (error) throw error;
      if (!data) return jsonError('not_found', 404);
      return done('permissions.revoked', body.id, {});
    }

    if (!isSuper) return jsonError('superadmin_only', 403);
    if (body.action === 'save_role') {
      if (!(await validKeys(body.permissions))) return jsonError('invalid_input', 400);
      const row = { name: body.name, permissions: body.permissions };
      const { error } = body.id ? await supabase.from('admin_roles').update(row).eq('id', body.id) : await supabase.from('admin_roles').insert(row);
      if (error) {
        if (error.code === '23505') return jsonError('already_exists', 409);
        throw error;
      }
      return done('permissions.role_saved', body.id ?? null, row);
    }
    if (body.action === 'delete_role') {
      const { error } = await supabase.from('admin_roles').delete().eq('id', body.id);
      if (error) throw error;
      return done('permissions.role_deleted', body.id, {});
    }
    const { error } = body.assigned
      ? await supabase.from('admin_role_assignments').upsert({ role_id: body.role_id, user_id: body.user_id }, { onConflict: 'role_id,user_id' })
      : await supabase.from('admin_role_assignments').delete().eq('role_id', body.role_id).eq('user_id', body.user_id);
    if (error) throw error;
    return done('permissions.role_assigned', body.role_id, { user_id: body.user_id, assigned: body.assigned });
  } catch (error) {
    return authErrorResponse(error, 'admin/roles');
  }
}
