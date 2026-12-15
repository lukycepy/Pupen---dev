import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, getUserScopedSupabase, jsonError, requireUser } from '@/lib/auth';
import { readJson } from '@/lib/admin-content-server';
import { ModuleHidden, assertMemberModule, loadMemberProfile } from '@/lib/members-server';
import { rateLimit } from '@/lib/rate-limit';
import { PROPOSAL_COLUMNS, PROPOSAL_MAX_PENDING, newOptionId, normalizeOptions, type MemberProposal } from '@/lib/voting';
import { loadActiveSession } from '@/lib/voting-server';
import { getServerSupabase } from '@/lib/supabase-server';
import { memberProposalSchema } from '../../admin/voting/schema';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Schůze, do které může člen podávat návrhy: běžící / přerušená, jinak nejbližší koncept. Jen když má schůze
 * zapnuté `allow_member_proposals` (CUST-001: výchozí vypnuto). Server tu čte service rolí až po requireUser.
 */
async function loadProposalSession() {
  const active = await loadActiveSession();
  if (active) return active.allow_member_proposals ? active : null;
  const { data, error } = await getServerSupabase()
    .from('voting_sessions')
    .select('id, title_cs, title_en, status, allow_member_proposals')
    .eq('status', 'draft')
    .eq('allow_member_proposals', true)
    .order('starts_at', { ascending: true, nullsFirst: false })
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return data as { id: string; title_cs: string; title_en: string; status: string; allow_member_proposals: boolean } | null;
}

/** Moje návrhy pro aktuální schůzi (a informace, zda je podávání zapnuté). */
export async function GET(req: Request) {
  try {
    const ctx = await requireUser(req);
    await assertMemberModule(ctx, 'voting');
    const session = await loadProposalSession();
    if (!session) return NextResponse.json({ enabled: false, canPropose: false, session: null, items: [], maxPending: PROPOSAL_MAX_PENDING }, { headers: NO_STORE_HEADERS });
    const member = await loadMemberProfile(ctx.user.id);
    const { data, error } = await getServerSupabase()
      .from('voting_member_proposals')
      .select(PROPOSAL_COLUMNS)
      .eq('session_id', session.id)
      .eq('proposed_by', ctx.user.id)
      .order('created_at', { ascending: false })
      .limit(50);
    if (error) throw error;
    const items = (data ?? []).map((r) => ({ ...(r as unknown as MemberProposal), options: normalizeOptions((r as Record<string, unknown>).options) }));
    return NextResponse.json(
      { enabled: true, canPropose: member.is_member && ctx.profile.is_active, session: { id: session.id, title_cs: session.title_cs, title_en: session.title_en }, items, maxPending: PROPOSAL_MAX_PENDING },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    if (error instanceof ModuleHidden) return jsonError('not_found', 404);
    return authErrorResponse(error, 'voting/proposals');
  }
}

/** Podání návrhu. Zápis jde s JWT člena, takže ho hlídá RLS (člen, zapnuté návrhy, stav schůze) i trigger s limitem 5. */
export async function POST(req: Request) {
  try {
    const ctx = await requireUser(req);
    await assertMemberModule(ctx, 'voting');
    if (!rateLimit(`voting-proposal:${ctx.user.id}`, 10, 60_000).ok) return jsonError('rate_limited', 429);
    const parsed = memberProposalSchema.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const member = await loadMemberProfile(ctx.user.id);
    if (!member.is_member || !ctx.profile.is_active) return jsonError('not_member', 403);
    const session = await loadProposalSession();
    if (!session) return jsonError('proposals_disabled', 403);

    const supabase = getServerSupabase();
    const { count, error: countError } = await supabase
      .from('voting_member_proposals')
      .select('id', { count: 'exact', head: true })
      .eq('session_id', session.id)
      .eq('proposed_by', ctx.user.id)
      .eq('status', 'pending');
    if (countError) throw countError;
    if ((count ?? 0) >= PROPOSAL_MAX_PENDING) return jsonError('too_many_proposals', 409);

    const p = parsed.data;
    const options = p.question_type === 'yes_no_abstain' ? [] : p.options.map((label) => ({ id: newOptionId(), label_cs: label, label_en: '' }));
    const { error } = await getUserScopedSupabase(req).from('voting_member_proposals').insert({
      session_id: session.id,
      proposed_by: ctx.user.id,
      title_cs: p.title_cs,
      description_cs: p.description_cs || null,
      question_type: p.question_type,
      options,
      max_choices: p.question_type === 'multiple_choice' ? Math.min(p.max_choices, options.length) : 1,
      is_secret: p.is_secret,
    });
    if (error) {
      if (error.message.includes('too_many_proposals')) return jsonError('too_many_proposals', 409);
      if (error.code === '42501') return jsonError('proposals_disabled', 403);
      throw error;
    }
    return NextResponse.json({ ok: true }, { status: 201, headers: NO_STORE_HEADERS });
  } catch (error) {
    if (error instanceof ModuleHidden) return jsonError('not_found', 404);
    return authErrorResponse(error, 'voting/proposals');
  }
}
