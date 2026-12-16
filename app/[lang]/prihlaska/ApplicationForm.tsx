'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import Turnstile, { turnstileToken } from '@/app/components/site/Turnstile';
import Notice from '@/app/components/ui/Notice';
import { inputClass, labelClass, primaryButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';

export default function ApplicationForm({ referral }: { referral?: string }) {
  const t = useDictionary().communityPage.apply;
  const lang = useLang();
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'error'>('idle');

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setState('busy');
    const turnstile = turnstileToken(e.currentTarget);
    const f = new FormData(e.currentTarget);
    const get = (k: string) => String(f.get(k) ?? '');
    const res = await fetch('/api/public/application', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ full_name: get('full_name'), email: get('email'), study_program: get('study_program'), faculty: get('faculty'), motivation: get('motivation'), website: get('website'), ref: referral, lang, gdpr_consent: true, turnstile }),
    }).catch(() => null);
    setState(res?.ok ? 'done' : 'error');
  };

  if (state === 'done') return <Notice tone="success">{t.done}</Notice>;
  return (
    <form onSubmit={submit} className="space-y-4">
      <label className={labelClass}>{t.name}<input name="full_name" required minLength={2} maxLength={120} autoComplete="name" className={inputClass} /></label>
      <label className={labelClass}>{t.email}<input name="email" type="email" required maxLength={200} autoComplete="email" className={inputClass} /></label>
      <label className={labelClass}>{t.program}<input name="study_program" maxLength={120} className={inputClass} /></label>
      <label className={labelClass}>{t.faculty}<input name="faculty" maxLength={60} className={inputClass} /></label>
      <label className={labelClass}>{t.motivation}<textarea name="motivation" rows={4} maxLength={1500} className={inputClass} /></label>
      <input name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" className="absolute -left-[9999px]" />
      <label className="flex gap-2 text-sm font-medium">
        <input type="checkbox" required />
        <span>{t.consent} <Link href={`/${lang}/ochrana-osobnich-udaju`} className="underline">{t.privacy}</Link></span>
      </label>
      {state === 'error' ? <Notice tone="error">{t.error}</Notice> : null}
      <Turnstile />
      <button type="submit" className={primaryButtonClass} disabled={state === 'busy'}>{t.send}</button>
    </form>
  );
}
