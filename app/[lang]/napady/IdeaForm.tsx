'use client';

import React, { useState } from 'react';
import Turnstile, { turnstileToken } from '@/app/components/site/Turnstile';
import Notice from '@/app/components/ui/Notice';
import { inputClass, labelClass, primaryButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary } from '@/app/context/DictionaryContext';

export default function IdeaForm() {
  const t = useDictionary().showcasePage.ideas;
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'error'>('idle');
  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const turnstile = turnstileToken(e.currentTarget);
    const f = new FormData(e.currentTarget);
    setState('busy');
    const get = (k: string) => String(f.get(k) ?? '');
    const res = await fetch('/api/public/ideas', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: get('title'), body: get('body'), author: get('author'), website: get('website'), turnstile }) }).catch(() => null);
    setState(res?.ok ? 'done' : 'error');
  };
  if (state === 'done') return <Notice tone="success">{t.done}</Notice>;
  return (
    <form onSubmit={submit} className="space-y-4">
      <label className={labelClass}>{t.name}<input name="title" required minLength={3} maxLength={160} className={inputClass} /></label>
      <label className={labelClass}>{t.body}<textarea name="body" rows={5} maxLength={2000} className={inputClass} /></label>
      <label className={labelClass}>{t.author}<input name="author" maxLength={120} className={inputClass} /></label>
      <input name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" className="absolute -left-[9999px]" />
      <Turnstile />
      {state === 'error' ? <Notice tone="error">{t.error}</Notice> : null}
      <button type="submit" className={primaryButtonClass} disabled={state === 'busy'}>{t.send}</button>
    </form>
  );
}
