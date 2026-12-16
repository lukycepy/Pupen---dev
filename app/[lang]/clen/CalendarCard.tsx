'use client';

import React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Notice from '@/app/components/ui/Notice';
import { inputClass, labelClass, smallButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary } from '@/app/context/DictionaryContext';
import { authFetch } from '@/lib/auth-fetch';
import { CALENDAR_CATEGORIES } from '@/lib/calendar';
import { AVAILABILITY_KINDS, type AvailabilityKind } from '@/lib/calendar-extras';

type Data = { enabled: boolean; member?: boolean; away?: { id: string; kind: AvailabilityKind; start_date: string; end_date: string }[]; categories?: string[] };

/** Odběr změn v kalendáři (CAL-025/039) a dostupnost člena (CAL-024); bez zveřejněného kalendáře se nezobrazí. */
export default function CalendarCard() {
  const dict = useDictionary();
  const t = dict.extrasPage.calendar;
  const client = useQueryClient();
  const query = useQuery({ queryKey: ['members', 'calendar'], queryFn: () => authFetch<Data>('/api/members/calendar'), retry: false });
  const d = query.data;
  if (!d?.enabled) return null;
  const post = async (body: unknown) => {
    await authFetch('/api/members/calendar', { method: 'POST', body: JSON.stringify(body) }).catch(() => {});
    void client.invalidateQueries({ queryKey: ['members', 'calendar'] });
  };
  const chosen = d.categories ?? [];
  return (
    <section className="space-y-4 rounded-2xl border-2 border-black p-5 text-black dark:border-white dark:text-white">
      <h2 className="text-xl font-extrabold">{t.title}</h2>
      <fieldset className="space-y-1 text-sm font-medium">
        <legend className="font-bold">{t.subscribe}</legend>
        {CALENDAR_CATEGORIES.map((c) => (
          <label key={c} className="mr-3 inline-flex gap-1">
            <input type="checkbox" checked={chosen.includes(c)} onChange={(e) => void post({ categories: e.target.checked ? [...chosen, c] : chosen.filter((x) => x !== c) })} />
            {t.categories[c]}
          </label>
        ))}
      </fieldset>
      {d.member ? (
        <>
          <p className="text-sm font-bold">{t.away}</p>
          {d.away?.map((a) => (
            <p key={a.id} className="flex justify-between text-sm">
              <span>{t.kinds[a.kind]}: {a.start_date} – {a.end_date}</span>
              <button type="button" className={smallButtonClass} onClick={() => void post({ remove: a.id })}>{t.remove}</button>
            </p>
          ))}
          <form className="grid gap-2 sm:grid-cols-4" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); e.currentTarget.reset(); void post({ kind: f.get('kind'), start_date: f.get('from'), end_date: f.get('to') }); }}>
            <label className={labelClass}>{t.kind}<select name="kind" className={inputClass}>{AVAILABILITY_KINDS.map((k) => <option key={k} value={k}>{t.kinds[k]}</option>)}</select></label>
            <label className={labelClass}>{t.from}<input type="date" name="from" required className={inputClass} /></label>
            <label className={labelClass}>{t.to}<input type="date" name="to" required className={inputClass} /></label>
            <button type="submit" className={`${smallButtonClass} self-end`}>{t.add}</button>
          </form>
          <Notice tone="info">{t.note}</Notice>
        </>
      ) : null}
    </section>
  );
}
