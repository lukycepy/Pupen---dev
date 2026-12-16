import { getSessionUser } from '@/lib/auth';
import { entryToItem, normalizeEntry, todayPrague, type CalendarItem } from '@/lib/calendar';
import { hasModulePermission } from '@/lib/rbac';
import { getServerSupabase } from '@/lib/supabase-server';

/**
 * Interní vrstvy kalendáře jen pro toho, kdo má oprávnění k danému modulu: výpůjčky (CAL-032), redakční plán a
 * významné dny (CAL-037, CAL-038), narozeniny se souhlasem a dostupnost členů (CAL-024). Veřejnost je nedostane.
 */
export async function staffLayers(from: string, to: string, lang: string): Promise<CalendarItem[]> {
  const session = await getSessionUser().catch(() => null);
  if (!session || !process.env.SUPABASE_SERVICE_ROLE_KEY) return [];
  const can = (module: string) => hasModulePermission(session.profile, module as never, 'view');
  const db = getServerSupabase();
  const items: CalendarItem[] = [];
  const en = lang === 'en';
  const add = (id: string, title: string, category: string, start: string, end = start) => {
    if (end < from || start > to) return;
    const item = entryToItem(normalizeEntry({ id, title_cs: title, title_en: title, category, audience: 'internal', all_day: true, start_date: start, end_date: end }));
    if (item) items.push(item);
  };
  const day = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Prague' }).format(new Date(iso));
  const years = [...new Set([from, todayPrague(), to].map((d) => Number(d.slice(0, 4))))];
  const yearly = (id: string, title: string, category: string, month: number, date: number) => {
    for (const y of years) {
      const d = `${y}-${String(month).padStart(2, '0')}-${String(date).padStart(2, '0')}`;
      if (!Number.isNaN(Date.parse(d))) add(`${id}-${y}`, title, category, d);
    }
  };

  if (can('inventory')) {
    const { data } = await db.from('inv_loans').select('id, borrower_name, starts_at, ends_at').in('status', ['approved', 'issued']).lte('starts_at', `${to}T23:59:59Z`).gte('ends_at', `${from}T00:00:00Z`).limit(500);
    for (const l of data ?? []) add(`loan-${l.id}`, `${en ? 'Loan' : 'Výpůjčka'}: ${l.borrower_name}`, 'deadline', day(l.starts_at), day(l.ends_at));
  }
  if (can('newsletter')) {
    const [posts, days] = await Promise.all([
      db.from('pr_posts').select('id, title, publish_at').gte('publish_at', `${from}T00:00:00Z`).lte('publish_at', `${to}T23:59:59Z`).limit(500),
      db.from('pr_days').select('id, month, day, title').limit(500),
    ]);
    for (const p of posts.data ?? []) add(`pr-${p.id}`, `PR: ${p.title}`, 'pr', day(p.publish_at));
    for (const d of days.data ?? []) yearly(`day-${d.id}`, d.title, 'holiday', d.month, d.day);
  }
  if (can('members')) {
    const [born, away] = await Promise.all([
      db.from('profiles').select('id, full_name, birth_date').eq('birthday_greetings', true).eq('is_member', true).not('birth_date', 'is', null).limit(1000),
      db.from('member_availability').select('id, user_id, kind, start_date, end_date').gte('end_date', from).lte('start_date', to).limit(1000),
    ]);
    for (const p of born.data ?? []) yearly(`bday-${p.id}`, `${en ? 'Birthday' : 'Narozeniny'}: ${p.full_name ?? ''}`, 'holiday', Number(p.birth_date.slice(5, 7)), Number(p.birth_date.slice(8, 10)));
    const ids = [...new Set((away.data ?? []).map((a) => a.user_id))];
    const names = ids.length ? ((await db.from('profiles').select('id, full_name').in('id', ids)).data ?? []) : [];
    const label = en ? { vacation: 'holiday', exam: 'exams', busy: 'busy' } : { vacation: 'dovolená', exam: 'zkouškové', busy: 'nemůže' };
    for (const a of away.data ?? []) add(`away-${a.id}`, `${names.find((n) => n.id === a.user_id)?.full_name ?? '?'}: ${label[a.kind as keyof typeof label]}`, 'meeting', a.start_date, a.end_date);
  }
  return items;
}
