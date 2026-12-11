import { NextResponse } from 'next/server';
import { requireMember } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { readOnlyGuardResponse } from '@/lib/security/read-only';
import { rateLimit } from '@/lib/rate-limit';
import { isUuid, routeError } from '@/lib/http/route-error';
import { loadPeople, publicPerson } from '@/lib/profiles/names';
import { addPoints } from '@/lib/gamification/points';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const KUDOS_POINTS = 2;

/** GET – poslední kudos v portálu; GET ?q=jméno – vyhledání člena (jen id a jméno). */
export async function GET(req: Request) {
  try {
    const { user } = await requireMember(req);
    const supabase = getServerSupabase();
    const q = (new URL(req.url).searchParams.get('q') || '').trim().replace(/[%,()]/g, '').slice(0, 40);
    if (q.length >= 2) {
      const res = await supabase
        .from('profiles')
        .select('id, first_name, last_name')
        .eq('is_member', true)
        .neq('id', user.id)
        .or(`first_name.ilike.%${q}%,last_name.ilike.%${q}%`)
        .limit(8);
      if (res.error) throw res.error;
      return NextResponse.json({ ok: true, people: (res.data || []).map((p) => ({ id: p.id, name: [p.first_name, p.last_name].filter(Boolean).join(' ') || '—' })) });
    }
    const res = await supabase.from('kudos').select('id, from_user_id, to_user_id, message, created_at').eq('is_hidden', false).order('created_at', { ascending: false }).limit(20);
    if (res.error) throw res.error;
    const rows = res.data || [];
    const people = await loadPeople(supabase, rows.flatMap((k) => [k.from_user_id, k.to_user_id]));
    return NextResponse.json({
      ok: true,
      kudos: rows.map((k) => ({ id: k.id, message: k.message, created_at: k.created_at, from: publicPerson(people, k.from_user_id), to: publicPerson(people, k.to_user_id) })),
    });
  } catch (e) {
    return routeError(e);
  }
}

/** POST { to, message } – max 5 kudos denně a 1 denně stejné osobě. */
export async function POST(req: Request) {
  try {
    const { user } = await requireMember(req);
    const ro = await readOnlyGuardResponse(req);
    if (ro) return ro;
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const to = String(body.to || '');
    const message = String(body.message || '').replace(/\s+/g, ' ').trim();
    if (!isUuid(to) || to === user.id) return NextResponse.json({ error: 'INVALID_RECIPIENT' }, { status: 400 });
    if (message.length < 3 || message.length > 280) return NextResponse.json({ error: 'INVALID_MESSAGE' }, { status: 400 });

    const rl = await rateLimit({ bucket: 'member_kudos_day', key: user.id, windowMs: 24 * 3600_000, max: 5 });
    if (!rl.ok) return NextResponse.json({ error: 'KUDOS_LIMIT' }, { status: 429 });
    const rl2 = await rateLimit({ bucket: 'member_kudos_pair', key: `${user.id}:${to}`, windowMs: 24 * 3600_000, max: 1 });
    if (!rl2.ok) return NextResponse.json({ error: 'KUDOS_ALREADY_SENT' }, { status: 429 });

    const supabase = getServerSupabase();
    const target = await supabase.from('profiles').select('id').eq('id', to).eq('is_member', true).maybeSingle();
    if (target.error) throw target.error;
    if (!target.data) throw new Error('NOT_FOUND');
    const ins = await supabase.from('kudos').insert([{ from_user_id: user.id, to_user_id: to, message }]).select('id').single();
    if (ins.error) throw ins.error;
    await addPoints({ userId: to, delta: KUDOS_POINTS, reason: 'Kudos od jiného člena', refType: 'kudos', refId: ins.data.id }, supabase);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return routeError(e);
  }
}
