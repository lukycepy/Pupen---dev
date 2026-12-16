import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, requireUser, type AuthContext } from '@/lib/auth';
import { readJson, uuidSchema } from '@/lib/admin-content-server';
import { CERT_KINDS, ONBOARDING_STEPS } from '@/lib/community';
import { loadMine } from '@/lib/community-server';
import type { SiteModule } from '@/lib/content';
import { loadMemberProfile } from '@/lib/members-server';
import { getModuleAccess } from '@/lib/public-content';
import { rateLimit } from '@/lib/rate-limit';
import { getServerSupabase } from '@/lib/supabase-server';
import { TEAM_KEYS } from '@/lib/teams';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Stránka je pro členy a absolventy; ostatní dostanou 403. */
async function who(ctx: AuthContext) {
  if ((await getModuleAccess('community' as SiteModule)) !== 'ok') return null;
  const isMember = (await loadMemberProfile(ctx.user.id)).is_member;
  const { data } = await getServerSupabase().from('profiles').select('membership_status').eq('id', ctx.user.id).maybeSingle();
  return { isMember, isAlumni: data?.membership_status === 'alumni' };
}

export async function GET(req: Request) {
  try {
    const ctx = await requireUser(req);
    const me = await who(ctx);
    if (!me) return jsonError('not_found', 404);
    if (!me.isMember && !me.isAlumni) return jsonError('forbidden', 403);
    return NextResponse.json(await loadMine(ctx.user.id, me.isMember, me.isAlumni), { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'community');
  }
}

const date = z.string().date();
const schema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('prefs'), leaderboard: z.boolean(), alumni_listed: z.boolean() }),
  z.object({ action: z.literal('onboarding'), steps: z.array(z.enum(ONBOARDING_STEPS)).max(10) }),
  z.object({ action: z.literal('teams'), teams: z.array(z.enum(TEAM_KEYS)).max(10) }),
  z.object({ action: z.literal('hours'), worked_on: date, hours: z.number().min(0.5).max(24), note: z.string().trim().max(300) }),
  z.object({ action: z.literal('cert'), kind: z.enum(CERT_KINDS), label: z.string().trim().max(120), valid_until: date.nullable() }),
  z.object({ action: z.literal('cert_delete'), id: uuidSchema }),
  z.object({ action: z.literal('kudos'), to_user: uuidSchema, message: z.string().trim().min(3).max(300) }),
  z.object({ action: z.literal('request'), kind: z.enum(['agenda', 'confirmation']), title: z.string().trim().min(3).max(160), body: z.string().trim().max(1500) }),
  z.object({ action: z.literal('read'), notice_id: uuidSchema }),
]);

export async function POST(req: Request) {
  try {
    const ctx = await requireUser(req);
    const me = await who(ctx);
    if (!me) return jsonError('not_found', 404);
    const parsed = schema.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid', 400);
    const b = parsed.data;
    // Absolventi smí jen nastavit, jestli jsou v seznamu.
    if (!me.isMember && !(me.isAlumni && b.action === 'prefs')) return jsonError('forbidden', 403);
    if (!rateLimit(`community:${ctx.user.id}`, 30, 60_000).ok) return jsonError('rate_limited', 429);
    const db = getServerSupabase();
    const id = ctx.user.id;
    const run = async (q: PromiseLike<{ error: unknown }>) => {
      const { error } = await q;
      if (error) throw error;
    };
    if (b.action === 'prefs') await run(db.from('member_prefs').upsert({ user_id: id, leaderboard: b.leaderboard && me.isMember, alumni_listed: b.alumni_listed }, { onConflict: 'user_id' }));
    if (b.action === 'onboarding') await run(db.from('member_prefs').upsert({ user_id: id, onboarding: b.steps }, { onConflict: 'user_id' }));
    if (b.action === 'teams') {
      await run(db.from('pr_team_members').delete().eq('user_id', id));
      if (b.teams.length) await run(db.from('pr_team_members').insert(b.teams.map((team) => ({ team, user_id: id }))));
    }
    if (b.action === 'hours') await run(db.from('member_hours').insert({ user_id: id, worked_on: b.worked_on, hours: b.hours, note: b.note }));
    if (b.action === 'cert') await run(db.from('member_certs').insert({ user_id: id, kind: b.kind, label: b.label, valid_until: b.valid_until }));
    if (b.action === 'cert_delete') await run(db.from('member_certs').delete().eq('id', b.id).eq('user_id', id));
    if (b.action === 'request') await run(db.from('member_requests').insert({ user_id: id, kind: b.kind, title: b.title, body: b.body }));
    if (b.action === 'read') await run(db.from('notice_reads').upsert({ notice_id: b.notice_id, user_id: id }, { onConflict: 'notice_id,user_id', ignoreDuplicates: true }));
    if (b.action === 'kudos') {
      const target = await db.from('profiles').select('is_member').eq('id', b.to_user).maybeSingle();
      if (!target.data?.is_member || b.to_user === id) return jsonError('invalid', 400);
      if (!rateLimit(`kudos:${id}`, 5, 86_400_000).ok) return jsonError('rate_limited', 429);
      await run(db.from('member_kudos').insert({ from_user: id, to_user: b.to_user, message: b.message }));
    }
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'community');
  }
}
