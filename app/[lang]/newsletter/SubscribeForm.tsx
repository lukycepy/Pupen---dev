'use client';

import React, { useState } from 'react';
import Notice from '@/app/components/ui/Notice';
import { inputClass, labelClass, primaryButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { SEGMENTS } from '@/lib/newsletter';

export default function SubscribeForm() {
  const t = useDictionary().newsletterPage;
  const lang = useLang();
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'error'>('idle');
  if (state === 'done') return <Notice tone="success">{t.checkMail}</Notice>;
  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setState('busy');
    const res = await fetch('/api/newsletter/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: f.get('email'), name: String(f.get('name') ?? ''), segments: f.getAll('segments'), lang, consent: f.get('consent') === 'on', website: String(f.get('website') ?? '') }),
    }).catch(() => null);
    setState(res?.ok ? 'done' : 'error');
  };
  return (
    <form onSubmit={submit} className="space-y-3 rounded-2xl border-2 border-black p-5 dark:border-white">
      <label className={labelClass}>{t.email}<input name="email" type="email" required maxLength={200} autoComplete="email" className={inputClass} /></label>
      <label className={labelClass}>{t.name}<input name="name" maxLength={120} autoComplete="name" className={inputClass} /></label>
      <fieldset className="flex flex-wrap gap-3 text-sm font-bold">
        <legend>{t.about}</legend>
        {SEGMENTS.filter((s) => s !== 'members').map((s) => (
          <label key={s} className="flex items-center gap-1"><input type="checkbox" name="segments" value={s} />{t.segments[s]}</label>
        ))}
      </fieldset>
      <input name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" className="hidden" />
      <label className="flex items-start gap-2 text-sm font-bold"><input type="checkbox" name="consent" required className="mt-1 h-5 w-5" />{t.consent}</label>
      {state === 'error' ? <Notice tone="error">{t.error}</Notice> : null}
      <button type="submit" className={primaryButtonClass} disabled={state === 'busy'}>{t.subscribe}</button>
    </form>
  );
}
