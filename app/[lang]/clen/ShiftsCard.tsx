'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Notice from '@/app/components/ui/Notice';
import { smallButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { authFetch } from '@/lib/auth-fetch';

type Shift = { id: string; role: string; starts_at: string | null; mine: boolean; event: { title_cs: string; title_en: string; starts_at: string } };

/** Volné dobrovolnické směny na akcích; bez směn se karta nezobrazí. */
export default function ShiftsCard() {
  const t = useDictionary().adminToolsPage.shifts;
  const lang = useLang();
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [error, setError] = useState(false);
  const load = useCallback(() => {
    authFetch<{ shifts: Shift[] }>('/api/members/shifts')
      .then((r) => setShifts(r.shifts))
      .catch(() => {});
  }, []);
  useEffect(() => load(), [load]);
  if (!shifts.length) return null;
  const toggle = async (s: Shift) => {
    setError(false);
    await authFetch('/api/members/shifts', { method: 'POST', body: JSON.stringify({ id: s.id, claim: !s.mine }) }).catch(() => setError(true));
    load();
  };
  return (
    <section className="space-y-3 rounded-2xl border-2 border-black p-5 text-black dark:border-white dark:text-white">
      <h2 className="text-xl font-extrabold">{t.title}</h2>
      {error ? <Notice tone="error">{t.error}</Notice> : null}
      {shifts.map((s) => (
        <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 text-sm font-medium">
          <span>{(lang === 'en' && s.event.title_en) || s.event.title_cs} · {s.role} · {new Date(s.starts_at ?? s.event.starts_at).toLocaleString(lang === 'en' ? 'en-GB' : 'cs-CZ', { timeZone: 'Europe/Prague', dateStyle: 'medium', timeStyle: 'short' })}</span>
          <button type="button" className={smallButtonClass} onClick={() => void toggle(s)}>{s.mine ? t.release : t.claim}</button>
        </div>
      ))}
    </section>
  );
}
