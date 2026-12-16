'use client';

import React, { useEffect, useState } from 'react';
import Notice from '@/app/components/ui/Notice';
import { inputClass, labelClass, primaryButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary } from '@/app/context/DictionaryContext';
import { authFetch } from '@/lib/auth-fetch';

/** Přání k narozeninám: zobrazí se jen se zapnutou automatizací. */
export default function BirthdayCard() {
  const t = useDictionary().automationMail.birthdayCard;
  const [state, setState] = useState<{ date: string; consent: boolean } | null>(null);
  const [message, setMessage] = useState<'success' | 'error' | null>(null);

  useEffect(() => {
    authFetch<{ enabled: boolean; birth_date?: string | null; birthday_greetings?: boolean }>('/api/members/birthday')
      .then((r) => r.enabled && setState({ date: r.birth_date ?? '', consent: !!r.birthday_greetings }))
      .catch(() => {});
  }, []);

  if (!state) return null;
  const save = async () => {
    setMessage(null);
    try {
      await authFetch('/api/members/birthday', { method: 'POST', body: JSON.stringify({ birth_date: state.date || null, birthday_greetings: state.consent }) });
      setMessage('success');
    } catch {
      setMessage('error');
    }
  };
  return (
    <section className="space-y-3 rounded-2xl border-2 border-black p-5 text-black dark:border-white dark:text-white">
      <h2 className="text-xl font-extrabold">{t.title}</h2>
      <label className={labelClass}>{t.date}<input type="date" className={inputClass} value={state.date} onChange={(e) => setState({ ...state, date: e.target.value })} /></label>
      <label className="flex gap-2 text-sm font-medium">
        <input type="checkbox" checked={state.consent} onChange={(e) => setState({ ...state, consent: e.target.checked })} />
        {t.consent}
      </label>
      {message ? <Notice tone={message}>{message === 'success' ? t.saved : t.error}</Notice> : null}
      <button type="button" className={primaryButtonClass} onClick={() => void save()}>{t.save}</button>
    </section>
  );
}
