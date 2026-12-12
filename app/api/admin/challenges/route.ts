import { NextResponse } from 'next/server';
import { requireModulePermission } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { readOnlyGuardResponse } from '@/lib/security/read-only';
import { writeAdminAudit } from '@/lib/admin-audit';
import { badRequest, isUuid, routeError } from '@/lib/http/route-error';
import { loadPeople } from '@/lib/profiles/names';
import { decideCompletion, normalizeChallengeInput } from '@/lib/gamification/challenges';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET → výzvy (s počty splnění) a čekající splnění ke schválení. */
export async function GET(req: Request) {
  try {
    await requireModulePermission(req, 'gamification', 'view');
    const sb = getServerSupabase();
    const [c, comp] = await Promise.all([
      sb.from('semester_challenges').select('*').order('semester', { ascending: false }).order('sort_order'),
      sb.from('challenge_completions').select('id, challenge_id, user_id, note, proof_url, status, created_at').order('created_at', { ascending: false }).limit(2000),
    ]);
    if (c.error) throw c.error;
    if (comp.error) throw comp.error;
    const rows = (comp.data || []) as Array<{ id: string; challenge_id: string; user_id: string; note: string | null; proof_url: string | null; status: string; created_at: string }>;
    const pending = rows.filter((r) => r.status === 'pending').slice(0, 200);
    const people = await loadPeople(sb, pending.map((r) => r.user_id));
    const stats = new Map<string, { approved: number; pending: number }>();
    for (const r of rows) {
      const s = stats.get(r.challenge_id) || { approved: 0, pending: 0 };
      if (r.status === 'approved') s.approved += 1;
      if (r.status === 'pending') s.pending += 1;
      stats.set(r.challenge_id, s);
    }
    return NextResponse.json({
      ok: true,
      challenges: ((c.data || []) as Array<{ id: string }>).map((x) => ({ ...x, ...(stats.get(x.id) || { approved: 0, pending: 0 }) })),
      pending: pending.map((r) => ({ ...r, user_name: people.get(r.user_id)?.name || '—' })),
    });
  } catch (e) {
    return routeError(e);
  }
}

/** POST { action: 'challenge_save' | 'challenge_delete' | 'completion_decide', ... } */
export async function POST(req: Request) {
  const blocked = await readOnlyGuardResponse(req);
  if (blocked) return blocked;
  try {
    const { user } = await requireModulePermission(req, 'gamification', 'edit');
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const sb = getServerSupabase();
    const id = isUuid(b.id) ? b.id : null;
    const audit = (a: string) => writeAdminAudit({ adminEmail: user.email, action: `CHALLENGES:${a}`, targetId: id || '' });
    if (b.action === 'challenge_save') {
      const row = normalizeChallengeInput(b);
      if (!row) return badRequest('INVALID_INPUT');
      const r = id ? await sb.from('semester_challenges').update(row).eq('id', id) : await sb.from('semester_challenges').insert(row);
      if (r.error) throw r.error;
      await audit('save');
      return NextResponse.json({ ok: true });
    }
    if (b.action === 'challenge_delete') {
      if (!id) return badRequest('INVALID_ID');
      const r = await sb.from('semester_challenges').delete().eq('id', id);
      if (r.error) throw r.error;
      await audit('delete');
      return NextResponse.json({ ok: true });
    }
    if (b.action === 'completion_decide') {
      const status = b.status === 'approved' ? 'approved' : b.status === 'rejected' ? 'rejected' : null;
      if (!id || !status) return badRequest('INVALID_INPUT');
      const awarded = await decideCompletion(id, status, user.email || null);
      await audit(status);
      return NextResponse.json({ ok: true, awarded });
    }
    return badRequest('INVALID_ACTION');
  } catch (e) {
    return routeError(e);
  }
}
