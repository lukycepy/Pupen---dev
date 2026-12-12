import { requireMember } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { rateLimit } from '@/lib/rate-limit';
import { routeError } from '@/lib/http/route-error';
import { buildExperienceCertificate } from '@/lib/pdf/experience-certificate';
import { loadPdfStampImages } from '@/lib/pdf/stamp';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type ShiftJoin = { id: string; title: string; starts_at: string; ends_at: string; events: { title: string } | null };

/** GET – PDF potvrzení o dobrovolnické a spolkové činnosti přihlášeného člena. */
export async function GET(req: Request) {
  try {
    const { user } = await requireMember(req);
    const rl = await rateLimit({ bucket: 'member_experience_cert', key: user.id, windowMs: 3600_000, max: 10 });
    if (!rl.ok) return Response.json({ error: 'TOO_MANY_REQUESTS' }, { status: 429 });
    const supabase = getServerSupabase();

    const [prof, proj, asg] = await Promise.all([
      supabase.from('profiles').select('first_name, last_name, member_no, member_since').eq('id', user.id).maybeSingle(),
      supabase.from('project_members').select('role, projects(title)').eq('user_id', user.id).eq('status', 'approved'),
      supabase.from('event_shift_assignments').select('shift_id').eq('user_id', user.id).eq('status', 'completed'),
    ]);
    for (const r of [prof, proj, asg]) if (r.error) throw r.error;
    const shiftIds = (asg.data || []).map((a) => a.shift_id);
    const sh = shiftIds.length
      ? await supabase.from('event_shifts').select('id, title, starts_at, ends_at, events(title)').in('id', shiftIds).order('starts_at', { ascending: false })
      : { data: [], error: null };
    if (sh.error) throw sh.error;

    const shifts = ((sh.data || []) as unknown as ShiftJoin[]).map((s) => ({
      title: s.title,
      event: s.events?.title || '',
      date: s.starts_at,
      hours: Math.max(0, (Date.parse(s.ends_at) - Date.parse(s.starts_at)) / 3600_000),
    }));
    const roleCs: Record<string, string> = { lead: 'vedoucí', member: 'člen týmu' };
    const projects = ((proj.data || []) as unknown as Array<{ role: string; projects: { title: string } | null }>)
      .filter((p) => p.projects?.title)
      .map((p) => ({ title: p.projects!.title, role: roleCs[p.role] || p.role }));

    const bytes = await buildExperienceCertificate({
      fullName: [prof.data?.first_name, prof.data?.last_name].filter(Boolean).join(' ') || String(user.email || 'Člen spolku'),
      memberNo: prof.data?.member_no ? String(prof.data.member_no) : null,
      memberSince: prof.data?.member_since || null,
      projects,
      shifts,
      totalHours: shifts.reduce((s, x) => s + x.hours, 0),
      issuedAt: new Date(),
      ...(await loadPdfStampImages().then((r) => ({ stampPng: r.stamp, signaturePng: r.signature })).catch(() => ({}))),
    });
    return new Response(Buffer.from(bytes), {
      headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': 'attachment; filename="potvrzeni-o-cinnosti.pdf"', 'Cache-Control': 'no-store' },
    });
  } catch (e) {
    return routeError(e);
  }
}
