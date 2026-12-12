import { NextResponse } from 'next/server';
import { getServerSupabase } from '@/lib/supabase-server';
import { listPublicMentors, parseMenteeForm, parseMentorForm } from '@/lib/mentoring/mentors';
import { getClientIp, rateLimit } from '@/lib/rate-limit';
import { routeError } from '@/lib/http/route-error';
import { moduleApiGuard } from '@/lib/site/modules-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET → schválení patroni (bez kontaktů) s volnou kapacitou. */
export async function GET(req: Request) {
  const moduleBlocked = await moduleApiGuard(req, 'patroni');
  if (moduleBlocked) return moduleBlocked;

  try {
    return NextResponse.json({ ok: true, mentors: await listPublicMentors() }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    return routeError(e);
  }
}

/** POST { role: 'mentor' | 'mentee', ... } → přihláška patrona nebo žádost prváka (čeká na správce). */
export async function POST(req: Request) {
  const moduleBlocked = await moduleApiGuard(req, 'patroni');
  if (moduleBlocked) return moduleBlocked;

  try {
    const rl = await rateLimit({ bucket: 'mentoring_signup', key: getClientIp(req) || 'unknown', windowMs: 60 * 60_000, max: 5 });
    if (!rl.ok) return NextResponse.json({ error: 'TOO_MANY' }, { status: 429 });
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    if (String(b.website ?? '')) return NextResponse.json({ ok: true }); // honeypot
    const sb = getServerSupabase();
    if (b.role === 'mentor') {
      const row = parseMentorForm(b);
      if (!row) return NextResponse.json({ error: 'INVALID_INPUT' }, { status: 400 });
      const r = await sb.from('freshman_mentors').insert(row);
      if (r.error) return (r.error as { code?: string }).code === '23505' ? NextResponse.json({ error: 'ALREADY_REGISTERED' }, { status: 409 }) : routeError(r.error);
      return NextResponse.json({ ok: true });
    }
    if (b.role === 'mentee') {
      const row = parseMenteeForm(b);
      if (!row) return NextResponse.json({ error: 'INVALID_INPUT' }, { status: 400 });
      const open = await sb.from('freshman_mentee_requests').select('id', { count: 'exact', head: true }).eq('email', row.email).neq('status', 'closed');
      if ((open.count || 0) > 0) return NextResponse.json({ error: 'ALREADY_REGISTERED' }, { status: 409 });
      const r = await sb.from('freshman_mentee_requests').insert(row);
      if (r.error) throw r.error;
      return NextResponse.json({ ok: true });
    }
    return NextResponse.json({ error: 'INVALID_ACTION' }, { status: 400 });
  } catch (e) {
    return routeError(e);
  }
}
