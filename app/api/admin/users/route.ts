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
    // Rychlé záložky: members = aktivní členové, pending = čekají na potvrzení, staff = správci, inactive = deaktivovaní, deletion = naplánované smazání.
    const view = params.get('view') ?? 'all';
    if (view === 'members') query = query.eq('is_member', true);
    else if (view === 'pending') query = query.eq('is_member', false).in('role', ['member']).eq('is_active', true);
    else if (view === 'staff') query = query.in('role', ['moderator', 'admin', 'superadmin']);
    else if (view === 'inactive') query = query.eq('is_active', false);
    else if (view === 'deletion') query = query.not('scheduled_deletion_at', 'is', null);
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

    // Životní cyklus účtu (naplánované smazání, archivace) vidí jen správci uživatelů; chyba = bez údajů.
    let lifecycle: Record<string, { scheduled_deletion_at: string | null; days_left: number | null; archived_at: string | null }> | null = null;
    if (users.length) {
      const { data: rows, error: lifeError } = await getServerSupabase().from('profiles').select('id, scheduled_deletion_at, archived_at').in('id', users.map((u) => u.id));
      if (lifeError) console.error('[admin/users] Životní cyklus se nepodařilo načíst:', lifeError.message);
      else lifecycle = Object.fromEntries((rows ?? []).map((r) => [r.id as string, { scheduled_deletion_at: (r.scheduled_deletion_at as string) ?? null, days_left: r.scheduled_deletion_at ? Math.max(0, Math.ceil((Date.parse(r.scheduled_deletion_at as string) - Date.now()) / 86_400_000)) : null, archived_at: (r.archived_at as string) ?? null }]));
    }

    return NextResponse.json(
      {
        users,
        membership,
        lifecycle,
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
