import React from 'react';
import Notice from '@/app/components/ui/Notice';
import { fmt } from '@/lib/format';
import type { MemberMinutes } from '@/lib/minutes-server';

type Labels = {
  empty: string; kinds: { committee: string; general: string }; place: string; attendees: string; absent: string; points: string; minutes: string; decisions: string; tasks: string; done: string; open: string; dueOn: string;
};

/** Zveřejněné zápisy ze schůzí v jednotné šabloně: datum, přítomní, projednané body, rozhodnutí a úkoly do příště. */
export default function MinutesList({ items, t, lang }: { items: MemberMinutes[]; t: Labels; lang: 'cs' | 'en' }) {
  if (!items.length) return <Notice tone="info">{t.empty}</Notice>;
  const date = (value: string) => new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'cs-CZ', { dateStyle: 'long', timeZone: 'Europe/Prague' }).format(new Date(value));
  return (
    <div className="space-y-6">
      {items.map((m) => (
        <article key={m.id} className="space-y-3 rounded-2xl border-2 border-black p-5 text-black dark:border-white dark:text-white">
          <h3 className="text-lg font-extrabold">{m.title}</h3>
          <p className="text-sm font-medium">{t.kinds[m.kind]} · {date(m.starts_on)}{m.place ? ` · ${fmt(t.place, { place: m.place })}` : ''}</p>
          {m.attendees.length ? <p className="text-sm"><strong>{t.attendees}:</strong> {m.attendees.join(', ')}</p> : null}
          {m.absent ? <p className="text-sm"><strong>{t.absent}:</strong> {m.absent}</p> : null}
          {m.points ? <div><p className="text-sm font-bold">{t.points}</p><ol className="list-decimal pl-6 text-sm">{m.points.split('\n').filter(Boolean).map((p, i) => <li key={i}>{p}</li>)}</ol></div> : null}
          {m.minutes ? <div><p className="text-sm font-bold">{t.minutes}</p><p className="whitespace-pre-line text-sm">{m.minutes}</p></div> : null}
          {m.decisions ? <div><p className="text-sm font-bold">{t.decisions}</p><p className="whitespace-pre-line text-sm">{m.decisions}</p></div> : null}
          {m.tasks.length ? (
            <div>
              <p className="text-sm font-bold">{t.tasks}</p>
              <ul className="space-y-1 text-sm">
                {m.tasks.map((task) => (
                  <li key={task.id} className={task.done ? 'line-through opacity-70' : ''}>
                    {task.done ? t.done : t.open} · {task.text}{task.assignee ? ` · ${task.assignee}` : ''}{task.due_on ? ` · ${fmt(t.dueOn, { date: date(task.due_on) })}` : ''}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </article>
      ))}
    </div>
  );
}
