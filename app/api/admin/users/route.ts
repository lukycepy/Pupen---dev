import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, requireModulePermission } from '@/lib/auth';
import { loadPermissionKeys } from '@/lib/admin-modules';
import type { AdminMembership } from '@/lib/members';
import { PROFILE_COLUMNS, effectiveAccess, hasModulePermission, toProfile } from '@/lib/rbac';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const PAGE_SIZE = 25;

/** Hledaný text bezpečně do PostgREST filtru `or(...)`: bez znaků, které mění syntaxi filtru nebo vzor. */
function sanitizeSearch(raw: string): string {
  return raw.replace(/[,()*%_\\:"']/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);
}

/** Seznam uživatelů s vyhledáváním podle jména, e-mailu a uživatelského jména (stránkování po 25). */
export async function GET(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'users', 'view');
    const params = new URL(req.url).searchParams;
    const q = sanitizeSearch(params.get('q') || '');
    const page = Math.max(1, Math.min(10_000, Number(params.get('page')) || 1));
    const from = (page - 1) * PAGE_SIZE;

    let query = getServerSupabase()
      .from('profiles')
      .select(PROFILE_COLUMNS, { count: 'exact' })
      .order('created_at', { ascending: false })
      .range(from, from + PAGE_SIZE - 1);
    if (q) query = query.or(`full_name.ilike."*${q}*",email.ilike."*${q}*",username.ilike."*${q}*"`);

    const [{ data, count, error }, permissionKeys] = await Promise.all([query, loadPermissionKeys()]);
    if (error) throw error;
    const users = (data ?? []).map((row) => toProfile(row as Record<string, unknown>));

    // Modul 4: členství vidí jen ten, kdo má oprávnění k modulu members (MEM-002). Chyba = bez členských údajů.
    let membership: Record<string, AdminMembership> | null = null;
    if (hasModulePermission(ctx.profile, 'members', 'view') && users.length) {
      const { data: rows, error: memberError } = await getServerSupabase()
        .from('profiles')
        .select('id, is_member, member_since, member_position')
        .in('id', users.map((u) => u.id));
      if (memberError) console.error('[admin/users] Členství se nepodařilo načíst:', memberError.message);
      else
        membership = Object.fromEntries(
          (rows ?? []).map((r) => [r.id as string, { is_member: r.is_member === true, member_since: (r.member_since as string) ?? null, member_position: (r.member_position as string) ?? null }]),
        );
    }

    return NextResponse.json(
      {
        users,
        membership,
        total: count ?? 0,
        page,
        pageSize: PAGE_SIZE,
        permissionKeys,
        viewer: {
          id: ctx.user.id,
          role: ctx.profile.role,
          canEdit: effectiveAccess(ctx.profile, 'users') === 'edit',
          // Udělovat jde jen trvalá oprávnění, ne dočasně delegovaná (ADM-010).
          permissions: Object.fromEntries(permissionKeys.map((key) => [key, effectiveAccess({ ...ctx.profile, module_permissions: ctx.profile.own_permissions ?? ctx.profile.module_permissions }, key)])),
        },
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    return authErrorResponse(error, 'admin/users');
  }
}
