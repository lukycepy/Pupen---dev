import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, requireModulePermission } from '@/lib/auth';
import { ROLES, type Role } from '@/lib/rbac';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Přehled pro záložku Dashboard: počty uživatelů (celkem, podle rolí, deaktivovaní), zapnuté moduly
 * a posledních 10 záznamů audit logu. Audit log vidí jen admin a superadmin (stejně jako RLS).
 */
export async function GET(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'dashboard', 'view');
    const supabase = getServerSupabase();

    const countProfiles = async (apply?: (q: any) => any) => {
      let query = supabase.from('profiles').select('id', { count: 'exact', head: true });
      if (apply) query = apply(query);
      const { count, error } = await query;
      if (error) throw error;
      return count ?? 0;
    };

    const canSeeAudit = ctx.profile.role === 'admin' || ctx.profile.role === 'superadmin';

    const [total, inactive, roleCounts, modules, audit] = await Promise.all([
      countProfiles(),
      countProfiles((q) => q.eq('is_active', false)),
      Promise.all(ROLES.map((role) => countProfiles((q) => q.eq('role', role)))),
      supabase.from('module_settings').select('module_key, visibility'),
      canSeeAudit
        ? supabase
            .from('admin_audit_logs')
            .select('id, actor_type, actor_email, action, target_type, target_id, old_value, new_value, created_at')
            .order('created_at', { ascending: false })
            .limit(10)
        : Promise.resolve({ data: null, error: null }),
    ]);
    if (modules.error) throw modules.error;
    if (audit.error) throw audit.error;

    const byRole = Object.fromEntries(ROLES.map((role, i) => [role, roleCounts[i]])) as Record<Role, number>;
    const moduleRows = modules.data ?? [];

    return NextResponse.json(
      {
        users: { total, inactive, byRole },
        modules: { total: moduleRows.length, enabled: moduleRows.filter((m) => m.visibility !== 'hidden').length },
        audit: canSeeAudit ? audit.data ?? [] : null,
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    return authErrorResponse(error, 'admin/overview');
  }
}
