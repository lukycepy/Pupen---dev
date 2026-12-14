import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, requireModulePermission } from '@/lib/auth';
import { loadPermissionKeys } from '@/lib/admin-modules';
import { PROFILE_COLUMNS, effectiveAccess, toProfile } from '@/lib/rbac';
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

    return NextResponse.json(
      {
        users: (data ?? []).map((row) => toProfile(row as Record<string, unknown>)),
        total: count ?? 0,
        page,
        pageSize: PAGE_SIZE,
        permissionKeys,
        viewer: {
          id: ctx.user.id,
          role: ctx.profile.role,
          canEdit: effectiveAccess(ctx.profile, 'users') === 'edit',
          permissions: Object.fromEntries(permissionKeys.map((key) => [key, effectiveAccess(ctx.profile, key)])),
        },
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    return authErrorResponse(error, 'admin/users');
  }
}
