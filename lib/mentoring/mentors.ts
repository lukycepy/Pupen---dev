import { getServerSupabase } from '@/lib/supabase-server';

export const MENTOR_STATUSES = ['pending', 'approved', 'paused', 'rejected'] as const;
export const MENTEE_STATUSES = ['pending', 'matched', 'closed'] as const;
export type MentorStatus = (typeof MENTOR_STATUSES)[number];

export type Mentor = {
  id: string;
  name: string;
  email: string;
  program: string;
  study_year: number;
  bio: string | null;
  contact: string | null;
  max_mentees: number;
  status: MentorStatus;
  created_at: string;
};
export type MenteeRequest = {
  id: string;
  name: string;
  email: string;
  program: string;
  help_with: string | null;
  status: (typeof MENTEE_STATUSES)[number];
  mentor_id: string | null;
  matched_at: string | null;
  created_at: string;
};
export type PublicMentor = Pick<Mentor, 'id' | 'name' | 'program' | 'study_year' | 'bio'> & { free: number };

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const line = (v: unknown, n: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const text = (v: unknown, n: number) => String(v ?? '').trim().slice(0, n) || null;

export function parseMentorForm(b: Record<string, unknown>) {
  const name = line(b.name, 80);
  const email = line(b.email, 160).toLowerCase();
  const program = line(b.program, 120);
  const year = Math.trunc(Number(b.study_year));
  const max = Math.trunc(Number(b.max_mentees ?? 3));
  if (!name || !EMAIL_RE.test(email) || !program) return null;
  if (!Number.isInteger(year) || year < 2 || year > 10 || !Number.isInteger(max) || max < 1 || max > 10) return null;
  return { name, email, program, study_year: year, max_mentees: max, bio: text(b.bio, 800), contact: text(b.contact, 200) };
}

export function parseMenteeForm(b: Record<string, unknown>) {
  const name = line(b.name, 80);
  const email = line(b.email, 160).toLowerCase();
  const program = line(b.program, 120);
  if (!name || !EMAIL_RE.test(email) || !program) return null;
  return { name, email, program, help_with: text(b.help_with, 800) };
}

/** Počet aktivních prváků u každého patrona. */
export function menteeCounts(requests: Pick<MenteeRequest, 'mentor_id' | 'status'>[]) {
  const m = new Map<string, number>();
  for (const r of requests) if (r.mentor_id && r.status === 'matched') m.set(r.mentor_id, (m.get(r.mentor_id) || 0) + 1);
  return m;
}

export async function listPublicMentors(): Promise<PublicMentor[]> {
  const sb = getServerSupabase();
  const [m, r] = await Promise.all([
    sb.from('freshman_mentors').select('id, name, program, study_year, bio, max_mentees').eq('status', 'approved').order('program').order('name'),
    sb.from('freshman_mentee_requests').select('mentor_id, status').eq('status', 'matched'),
  ]);
  if (m.error) throw m.error;
  if (r.error) throw r.error;
  const counts = menteeCounts((r.data || []) as MenteeRequest[]);
  return ((m.data || []) as Array<PublicMentor & { max_mentees: number }>).map(({ max_mentees, ...x }) => ({ ...x, free: Math.max(0, max_mentees - (counts.get(x.id) || 0)) }));
}

/** Spáruje žádost prváka s patronem (kontrola schválení a kapacity). */
export async function matchMentee(requestId: string, mentorId: string, adminEmail: string | null) {
  const sb = getServerSupabase();
  const [m, cnt] = await Promise.all([
    sb.from('freshman_mentors').select('id, status, max_mentees').eq('id', mentorId).maybeSingle(),
    sb.from('freshman_mentee_requests').select('id', { count: 'exact', head: true }).eq('mentor_id', mentorId).eq('status', 'matched').neq('id', requestId),
  ]);
  if (m.error) throw m.error;
  const mentor = m.data as { status: string; max_mentees: number } | null;
  if (!mentor) throw new Error('NOT_FOUND');
  if (mentor.status !== 'approved') throw new Error('MENTOR_NOT_APPROVED');
  if ((cnt.count || 0) >= mentor.max_mentees) throw new Error('MENTOR_FULL');
  const r = await sb.from('freshman_mentee_requests').update({ mentor_id: mentorId, status: 'matched', matched_at: new Date().toISOString(), matched_by_email: adminEmail }).eq('id', requestId).select('id').maybeSingle();
  if (r.error) throw r.error;
  if (!r.data) throw new Error('NOT_FOUND');
}
