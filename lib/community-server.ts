import { mailTemplate } from '@/lib/admin-tools-server';
import { academicYearStart, badges, level, points, semesterStart } from '@/lib/community';
import { todayPrague } from '@/lib/calendar';
import { fmt } from '@/lib/format';
import { getDictionary } from '@/lib/get-dictionary';
import { sendMail } from '@/lib/mailer';
import { displayName } from '@/lib/real-name';
import { renderPdf } from '@/lib/office-pdf';
import { getPublicBaseUrl } from '@/lib/public-base-url';
import { getServerSupabase } from '@/lib/supabase-server';

const db = () => getServerSupabase();

/** Aktivita všech členů od data: hodiny (jen schválené), check-iny na akcích a pochvaly. */
export async function activitySince(since: string) {
  const [hours, checks, kudos] = await Promise.all([
    db().from('member_hours').select('user_id, hours').eq('approved', true).gte('worked_on', since).limit(20000),
    db().from('event_registrations').select('user_id').not('checked_in_at', 'is', null).not('user_id', 'is', null).gte('checked_in_at', since).limit(20000),
    db().from('member_kudos').select('to_user').gte('created_at', since).limit(20000),
  ]);
  const map = new Map<string, { hours: number; events: number; kudos: number }>();
  const get = (id: string) => map.get(id) ?? map.set(id, { hours: 0, events: 0, kudos: 0 }).get(id)!;
  for (const h of hours.data ?? []) get(h.user_id as string).hours += Number(h.hours);
  for (const c of checks.data ?? []) get(c.user_id as string).events += 1;
  for (const k of kudos.data ?? []) get(k.to_user as string).kudos += 1;
  return map;
}

/** Vše, co člen vidí na stránce Spolkový život. */
export async function loadMine(userId: string, isMember: boolean, isAlumni: boolean) {
  const today = todayPrague();
  await db().from('member_prefs').upsert({ user_id: userId }, { onConflict: 'user_id', ignoreDuplicates: true });
  const [prefs, total, semester, year, people, profiles] = await Promise.all([
    db().from('member_prefs').select('referral_code, leaderboard, alumni_listed, buddy_id, onboarding').eq('user_id', userId).single(),
    activitySince('2000-01-01'),
    activitySince(semesterStart(today)),
    activitySince(academicYearStart(today)),
    db().from('member_prefs').select('user_id, leaderboard, alumni_listed').or('leaderboard.eq.true,alumni_listed.eq.true').limit(2000),
    db().from('profiles').select('id, full_name, is_member, membership_status').or('is_member.eq.true,membership_status.eq.alumni').limit(5000),
  ]);
  if (prefs.error) throw prefs.error;
  const names = new Map((profiles.data ?? []).map((p) => [p.id as string, displayName(p as Parameters<typeof displayName>[0])]));
  const mine = total.get(userId) ?? { hours: 0, events: 0, kudos: 0 };
  const own = async <T>(q: PromiseLike<{ data: T[] | null; error: unknown }>) => {
    const r = await q;
    if (r.error) throw r.error;
    return r.data ?? [];
  };
  const audience = isMember ? ['benefit', 'wiki', 'contact', ...(isAlumni ? ['alumni'] : [])] : ['alumni', 'contact'];
  const [fees, hours, certs, requests, teams, goals, pages, kudos, notices, reads, loans] = await Promise.all([
    own(db().from('member_fees').select('id, period, amount, status, due_on').eq('user_id', userId).order('period', { ascending: false })),
    own(db().from('member_hours').select('id, worked_on, hours, note, approved').eq('user_id', userId).order('worked_on', { ascending: false }).limit(100)),
    own(db().from('member_certs').select('id, kind, label, valid_until, verified').eq('user_id', userId)),
    own(db().from('member_requests').select('id, kind, title, status, reply').eq('user_id', userId).order('created_at', { ascending: false }).limit(30)),
    own(db().from('pr_team_members').select('team').eq('user_id', userId)),
    own(db().from('team_goals').select('id, team, title, due_on, done').order('due_on').limit(100)),
    own(db().from('community_pages').select('id, kind, title, body').in('kind', audience).order('position').order('title')),
    own(db().from('member_kudos').select('id, from_user, message, created_at').eq('to_user', userId).order('created_at', { ascending: false }).limit(20)),
    own(db().from('member_notices').select('id, title, body, team, created_at').order('created_at', { ascending: false }).limit(20)),
    own(db().from('notice_reads').select('notice_id').eq('user_id', userId)),
    own(db().from('inv_loans').select('id, status, ends_at, items:inv_loan_items(qty, item:inv_items(name))').eq('user_id', userId).in('status', ['approved', 'issued']).limit(20)),
  ]);
  const myTeams = teams.map((t) => t.team as string);
  const read = new Set(reads.map((r) => r.notice_id as string));
  const listed = (flag: 'leaderboard' | 'alumni_listed') => (people.data ?? []).filter((p) => p[flag]).map((p) => p.user_id as string);
  const referrals = await db().from('member_applications').select('id', { count: 'exact', head: true }).eq('referrer_id', userId).eq('status', 'approved');
  const score = points(mine);
  return {
    isMember,
    isAlumni,
    prefs: prefs.data,
    buddy: prefs.data.buddy_id ? (names.get(prefs.data.buddy_id as string) ?? null) : null,
    referrals: referrals.count ?? 0,
    stats: { ...mine, points: score, level: level(score), badges: badges(mine) },
    wrapped: year.get(userId) ?? { hours: 0, events: 0, kudos: 0 },
    leaderboard: isMember ? listed('leaderboard').map((id) => ({ name: names.get(id) ?? '—', points: points(semester.get(id) ?? { hours: 0, events: 0, kudos: 0 }) })).sort((a, b) => b.points - a.points).slice(0, 20) : [],
    alumni: isAlumni || isMember ? listed('alumni_listed').map((id) => names.get(id)).filter(Boolean) : [],
    members: isMember ? (profiles.data ?? []).filter((p) => p.is_member && p.id !== userId).map((p) => ({ id: p.id as string, name: displayName(p as Parameters<typeof displayName>[0]) })).sort((a, b) => a.name.localeCompare(b.name, 'cs')) : [],
    kudos: kudos.map((k) => ({ ...k, from: names.get(k.from_user as string) ?? '—' })),
    notices: isMember ? notices.filter((n) => !n.team || myTeams.includes(n.team as string)).map((n) => ({ ...n, read: read.has(n.id as string) })) : [],
    loans,
    fees,
    hours,
    certs,
    requests,
    teams: myTeams,
    goals: isMember ? goals : [],
    pages,
  };
}
export type Mine = Awaited<ReturnType<typeof loadMine>>;

async function send(to: string, subject: string, text: string, attachments?: { filename: string; content: Buffer; contentType: string }[]) {
  try {
    await sendMail({ to: [to], subject, text, attachments, allowDirect: true, retry: true });
  } catch (error) {
    console.error('[community] e-mail:', error instanceof Error ? error.message : error);
  }
}

export async function mailApplication(kind: 'received' | 'approved' | 'rejected' | 'info', app: { email: string; full_name: string; lang: string; admin_note?: string }) {
  const lang = app.lang === 'en' ? 'en' : 'cs';
  const t = (await getDictionary(lang)).communityPage.mail;
  const values = { name: app.full_name, note: app.admin_note ?? '', url: `${getPublicBaseUrl()}/${lang}/${kind === 'approved' ? 'clen/spolek' : 'registrace'}` };
  // Uvítací balíček (MEM-039): e-mail a krátká PDF příručka.
  const attachments = kind === 'approved' ? [{ filename: 'uvitaci-prirucka.pdf', content: await renderPdf({ title: t.guideTitle, body: t.guideBody }), contentType: 'application/pdf' }] : undefined;
  const custom = await mailTemplate(`community.${kind}`, lang);
  await send(app.email, custom.subject ?? t.subject[kind], fmt(custom.body ?? t.body[kind], values), attachments);
}

/** Schválené přihlášce s ověřeným účtem stejného e-mailu přidělí členství. */
export async function linkApplication(app: { id: string; email: string; study_program: string }): Promise<boolean> {
  const { data: profile } = await db().from('profiles').select('id, is_member, member_since, study_program').ilike('email', app.email.replace(/[%_\\]/g, '\\$&')).maybeSingle();
  if (!profile) return false;
  const { data: auth } = await db().auth.admin.getUserById(profile.id as string);
  if (!auth.user?.email_confirmed_at) return false;
  if (!profile.is_member) {
    const { error } = await db().from('profiles').update({ is_member: true, membership_status: 'member', member_since: profile.member_since ?? todayPrague(), study_program: profile.study_program || app.study_program || null }).eq('id', profile.id);
    if (error) throw error;
  }
  await db().from('member_applications').update({ linked_at: new Date().toISOString() }).eq('id', app.id);
  return true;
}
