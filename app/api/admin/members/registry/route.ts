import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, requireModulePermission } from '@/lib/auth';
import { MEMBERSHIP_STATUSES, effectiveStatus, normalizeSkills, type MembershipStatus } from '@/lib/members';
import { effectiveAccess } from '@/lib/rbac';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const PAGE_SIZE = 50;
/** Neaktivní účet: bez přihlášení déle než 180 dní (MEM-051). */
const INACTIVE_DAYS = 180;
const COLUMNS = 'id, full_name, email, phone, faculty, study_program, study_year, is_member, member_since, member_position, membership_status, paused_until, tshirt_size, dietary, skills, is_active, created_at, membership_end_requested_at, membership_end_reason';

function sanitizeSearch(raw: string): string {
  return raw.replace(/[,()*%_\\:"']/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);
}

/**
 * Evidence členů (MEM-002/005/051): seznam členů a čekatelů s filtrem stavu, hledáním a posledním přihlášením.
 * Oprávnění members 'view'. Alergie a velikost trička vidí jen ten, kdo má 'edit' (osobní údaje, minimalizace).
 */
export async function GET(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'members', 'view');
    const canEdit = effectiveAccess(ctx.profile, 'members') === 'edit';
    const params = new URL(req.url).searchParams;
    const q = sanitizeSearch(params.get('q') || '');
    const statusParam = params.get('status') || '';
    const status = (MEMBERSHIP_STATUSES as readonly string[]).includes(statusParam) ? (statusParam as MembershipStatus) : null;
    const page = Math.max(1, Math.min(10_000, Number(params.get('page')) || 1));
    const from = (page - 1) * PAGE_SIZE;

    const supabase = getServerSupabase();
    let query = supabase.from('profiles').select(COLUMNS, { count: 'exact' }).or('is_member.eq.true,membership_status.not.is.null');
    if (status === 'member') query = query.or('membership_status.eq.member,and(membership_status.is.null,is_member.eq.true)');
    else if (status) query = query.eq('membership_status', status);
    if (q) query = query.or(`full_name.ilike."*${q}*",email.ilike."*${q}*",faculty.ilike."*${q}*",member_position.ilike."*${q}*"`);
    const { data, count, error } = await query.order('full_name', { ascending: true, nullsFirst: false }).range(from, from + PAGE_SIZE - 1);
    if (error) throw error;

    const { data: signIns, error: signInError } = await supabase.rpc('member_last_sign_ins');
    if (signInError) console.error('[admin/members/registry] poslední přihlášení:', signInError.message);
    const lastSignIn = new Map<string, string | null>((signIns ?? []).map((r: { id: string; last_sign_in_at: string | null }) => [r.id, r.last_sign_in_at]));
    const cutoff = Date.now() - INACTIVE_DAYS * 86_400_000;

    const items = (data ?? []).map((r) => {
      const last = lastSignIn.get(r.id as string) ?? null;
      return {
        id: r.id as string,
        full_name: (r.full_name as string | null) ?? '',
        email: r.email as string,
        phone: (r.phone as string | null) ?? null,
        faculty: (r.faculty as string | null) ?? null,
        study_program: (r.study_program as string | null) ?? null,
        study_year: (r.study_year as number | null) ?? null,
        status: effectiveStatus(r),
        member_since: (r.member_since as string | null) ?? null,
        member_position: (r.member_position as string | null) ?? null,
        paused_until: (r.paused_until as string | null) ?? null,
        skills: normalizeSkills(r.skills),
        tshirt_size: canEdit ? ((r.tshirt_size as string | null) ?? null) : null,
        dietary: canEdit ? ((r.dietary as string | null) ?? null) : null,
        last_sign_in_at: last,
        stale: !!r.is_active && (!last || Date.parse(last) < cutoff),
        is_active: r.is_active === true,
        end_requested_at: (r.membership_end_requested_at as string | null) ?? null,
        end_reason: canEdit ? ((r.membership_end_reason as string | null) ?? null) : null,
      };
    });
    return NextResponse.json({ items, total: count ?? 0, page, pageSize: PAGE_SIZE, canEdit }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/members/registry');
  }
}
