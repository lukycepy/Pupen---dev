import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { ACCESS_REVIEW_KEY, accessReviewDue, daysSince, parseAccessReview } from '@/lib/access-review';
import { effectiveAccess } from '@/lib/rbac';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Semestrální revize oprávnění (SEC-038): seznam účtů s přístupem do administrace (role moderator / admin /
 * superadmin) s posledním přihlášením, a záznam o poslední revizi. Oprávnění users/view; potvrzení revize users/edit.
 */
export async function GET(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'users', 'view');
    const supabase = getServerSupabase();
    const [{ data: staff, error }, { data: setting, error: settingError }] = await Promise.all([
      supabase.from('profiles').select('id, email, full_name, role, module_permissions, is_active').in('role', ['moderator', 'admin', 'superadmin']).order('role').limit(200),
      supabase.from('site_settings').select('value').eq('key', ACCESS_REVIEW_KEY).maybeSingle(),
    ]);
    if (error) throw error;
    if (settingError) throw settingError;
    const review = parseAccessReview(setting?.value);
    const items = await Promise.all(
      (staff ?? []).map(async (p) => {
        let lastSignIn: string | null = null;
        try {
          const { data } = await supabase.auth.admin.getUserById(p.id as string);
          lastSignIn = data.user?.last_sign_in_at ?? null;
        } catch {
          lastSignIn = null;
        }
        const perms = (p.module_permissions && typeof p.module_permissions === 'object' ? p.module_permissions : {}) as Record<string, string>;
        return { id: p.id as string, email: p.email as string | null, name: (p.full_name as string | null) || null, role: p.role as string, is_active: p.is_active === true, modules: Object.keys(perms), last_sign_in_at: lastSignIn, days_since: daysSince(lastSignIn) };
      }),
    );
    return NextResponse.json(
      { review, due: accessReviewDue(review.at), items, canConfirm: effectiveAccess(ctx.profile, 'users') === 'edit' },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    return authErrorResponse(error, 'admin/access-review');
  }
}

/** Potvrzení, že revize proběhla (kdo a kdy, kolik účtů). Jde do audit logu. */
export async function POST(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'users', 'edit');
    if (ctx.profile.role !== 'admin' && ctx.profile.role !== 'superadmin') return jsonError('forbidden', 403);
    const supabase = getServerSupabase();
    const { count, error: countError } = await supabase.from('profiles').select('id', { count: 'exact', head: true }).in('role', ['moderator', 'admin', 'superadmin']);
    if (countError) throw countError;
    const value = { at: new Date().toISOString(), by: ctx.user.id, reviewed: count ?? 0 };
    const { error } = await supabase.from('site_settings').upsert({ key: ACCESS_REVIEW_KEY, value, is_public: false, updated_by: ctx.user.id }, { onConflict: 'key' });
    if (error) throw error;
    await logAdminAction(ctx, { action: 'access_review.completed', targetType: 'site_setting', targetId: ACCESS_REVIEW_KEY, newValue: value });
    return NextResponse.json({ review: value }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/access-review');
  }
}
