import { getServerSupabase } from '@/lib/supabase-server';

export type MemberMinutes = {
  id: string;
  kind: 'committee' | 'general';
  title: string;
  starts_on: string;
  place: string;
  points: string;
  minutes: string;
  decisions: string;
  absent: string;
  attendees: string[];
  tasks: { id: string; text: string; assignee: string | null; due_on: string | null; done: boolean }[];
};

/**
 * Zveřejněné zápisy pro přihlášeného člena (volat až po ověření relace). Zápisy jen pro vedení vidí jen staff.
 * Chyba čtení = prázdný seznam (stránka nesmí padat).
 */
export async function loadMemberMinutes(staff: boolean): Promise<MemberMinutes[]> {
  try {
    const db = getServerSupabase();
    let q = db.from('meetings').select('id, kind, title, starts_on, place, points, minutes, decisions, absent, attendees, visibility').eq('published', true).order('starts_on', { ascending: false }).limit(50);
    if (!staff) q = q.eq('visibility', 'members');
    const { data, error } = await q;
    if (error) throw error;
    const ids = (data ?? []).map((m) => m.id as string);
    const [tasks, people] = await Promise.all([
      ids.length ? db.from('meeting_tasks').select('id, meeting_id, text, assignee, due_on, done').in('meeting_id', ids).order('created_at') : Promise.resolve({ data: [], error: null }),
      db.from('profiles').select('id, full_name'),
    ]);
    if (tasks.error) throw tasks.error;
    const name = new Map((people.data ?? []).map((p) => [p.id as string, (p.full_name as string) ?? '']));
    return (data ?? []).map((m) => ({
      id: m.id as string,
      kind: m.kind as 'committee' | 'general',
      title: m.title as string,
      starts_on: m.starts_on as string,
      place: m.place as string,
      points: m.points as string,
      minutes: m.minutes as string,
      decisions: m.decisions as string,
      absent: m.absent as string,
      attendees: ((m.attendees as string[]) ?? []).map((id) => name.get(id) || '').filter(Boolean),
      tasks: (tasks.data ?? []).filter((t) => t.meeting_id === m.id).map((t) => ({ id: t.id as string, text: t.text as string, assignee: t.assignee ? name.get(t.assignee as string) || null : null, due_on: (t.due_on as string) ?? null, done: t.done === true })),
    }));
  } catch (error) {
    console.error('[clen] zápisy:', error instanceof Error ? error.message : error);
    return [];
  }
}
