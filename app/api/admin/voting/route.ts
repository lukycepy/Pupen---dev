import { NextResponse } from 'next/server';
import { requireModulePermission } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { readOnlyGuardResponse } from '@/lib/security/read-only';
import { writeAdminAudit } from '@/lib/admin-audit';
import { autoCloseExpired, getVoteSettings } from '@/lib/voting/votes';
import { parseVoteInput } from '@/lib/voting/input';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function errorResponse(error: unknown) {
  const message = error instanceof Error ? error.message : String((error as { message?: unknown })?.message || 'Error');
  const status = message === 'Unauthorized' ? 401 : message === 'Forbidden' ? 403 : 500;
  return NextResponse.json({ error: message }, { status });
}

export async function GET(req: Request) {
  try {
    await requireModulePermission(req, 'voting', 'view');
    const supabase = getServerSupabase();
    await autoCloseExpired(supabase);
    const [votes, settings, eligible, ballots] = await Promise.all([
      supabase.from('formal_votes').select('*').order('starts_at', { ascending: false }).limit(200),
      getVoteSettings(supabase),
      supabase.from('formal_vote_eligible').select('vote_id'),
      supabase.from('formal_vote_ballots').select('vote_id, weight'),
    ]);
    if (votes.error) throw votes.error;
    const eligibleBy = new Map<string, number>();
    for (const r of (eligible.data || []) as Array<{ vote_id: string }>) eligibleBy.set(r.vote_id, (eligibleBy.get(r.vote_id) || 0) + 1);
    const weightBy = new Map<string, number>();
    for (const r of (ballots.data || []) as Array<{ vote_id: string; weight: number }>) weightBy.set(r.vote_id, (weightBy.get(r.vote_id) || 0) + Number(r.weight || 0));
    return NextResponse.json({
      ok: true,
      settings,
      votes: (votes.data || []).map((v) => ({ ...v, eligible_count: eligibleBy.get(v.id) || 0, participation: weightBy.get(v.id) || 0 })),
    });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(req: Request) {
  const blocked = await readOnlyGuardResponse(req);
  if (blocked) return blocked;
  try {
    const { user } = await requireModulePermission(req, 'voting', 'edit');
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const parsed = parseVoteInput(body);
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
    const supabase = getServerSupabase();
    const ins = await supabase
      .from('formal_votes')
      .insert([{ ...parsed.row, status: 'draft', created_by: user.id, created_by_email: user.email || null }])
      .select('*')
      .single();
    if (ins.error) throw ins.error;
    await supabase.from('formal_vote_audit').insert([{ vote_id: ins.data.id, actor_id: user.id, actor_email: user.email, action: 'vote_created', details: parsed.row }]);
    await writeAdminAudit({ adminEmail: user.email, action: 'FORMAL_VOTE_CREATE', targetId: ins.data.id, details: { title: ins.data.title } });
    return NextResponse.json({ ok: true, vote: ins.data });
  } catch (error) {
    return errorResponse(error);
  }
}
