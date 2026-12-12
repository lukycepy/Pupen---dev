import { NextResponse } from 'next/server';
import { requireModulePermission } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { readOnlyGuardResponse } from '@/lib/security/read-only';
import { writeAdminAudit } from '@/lib/admin-audit';
import { badRequest, isUuid, routeError } from '@/lib/http/route-error';
import { MENTEE_STATUSES, MENTOR_STATUSES, matchMentee, menteeCounts, type MenteeRequest, type Mentor } from '@/lib/mentoring/mentors';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET → patroni (s obsazeností) a žádosti prváků. */
export async function GET(req: Request) {
  try {
    await requireModulePermission(req, 'mentoring', 'view');
    const sb = getServerSupabase();
    const [m, r] = await Promise.all([
      sb.from('freshman_mentors').select('*').order('status').order('program').order('name').limit(1000),
      sb.from('freshman_mentee_requests').select('*').order('created_at', { ascending: false }).limit(2000),
    ]);
    if (m.error) throw m.error;
    if (r.error) throw r.error;
    const requests = (r.data || []) as MenteeRequest[];
    const counts = menteeCounts(requests);
    const mentors = ((m.data || []) as Mentor[]).map((x) => ({ ...x, mentees: counts.get(x.id) || 0 }));
    return NextResponse.json({ ok: true, mentors, requests });
  } catch (e) {
    return routeError(e);
  }
}

/** POST { action: 'mentor_status' | 'mentor_capacity' | 'match' | 'unmatch' | 'request_status' | 'mentor_delete' | 'request_delete', id, ... } */
export async function POST(req: Request) {
  const blocked = await readOnlyGuardResponse(req);
  if (blocked) return blocked;
  try {
    const { user } = await requireModulePermission(req, 'mentoring', 'edit');
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const sb = getServerSupabase();
    const action = String(b.action || '');
    if (!isUuid(b.id)) return badRequest('INVALID_ID');
    const id = b.id;
    const done = async () => {
      await writeAdminAudit({ adminEmail: user.email, action: `MENTORING:${action}`, targetId: id });
      return NextResponse.json({ ok: true });
    };
    if (action === 'mentor_status') {
      const status = String(b.status || '');
      if (!(MENTOR_STATUSES as readonly string[]).includes(status)) return badRequest('INVALID_INPUT');
      const r = await sb.from('freshman_mentors').update({ status, decided_by_email: user.email || null }).eq('id', id);
      if (r.error) throw r.error;
      return done();
    }
    if (action === 'mentor_capacity') {
      const max = Math.trunc(Number(b.max_mentees));
      if (!Number.isInteger(max) || max < 1 || max > 20) return badRequest('INVALID_INPUT');
      const r = await sb.from('freshman_mentors').update({ max_mentees: max }).eq('id', id);
      if (r.error) throw r.error;
      return done();
    }
    if (action === 'match') {
      if (!isUuid(b.mentor_id)) return badRequest('INVALID_INPUT');
      await matchMentee(id, b.mentor_id, user.email || null);
      return done();
    }
    if (action === 'unmatch' || action === 'request_status') {
      const status = action === 'unmatch' ? 'pending' : String(b.status || '');
      if (!(MENTEE_STATUSES as readonly string[]).includes(status) || status === 'matched') return badRequest('INVALID_INPUT');
      const patch = status === 'pending' ? { status, mentor_id: null, matched_at: null } : { status };
      const r = await sb.from('freshman_mentee_requests').update(patch).eq('id', id);
      if (r.error) throw r.error;
      return done();
    }
    if (action === 'mentor_delete' || action === 'request_delete') {
      const r = await sb.from(action === 'mentor_delete' ? 'freshman_mentors' : 'freshman_mentee_requests').delete().eq('id', id);
      if (r.error) throw r.error;
      return done();
    }
    return badRequest('INVALID_ACTION');
  } catch (e) {
    return routeError(e);
  }
}
