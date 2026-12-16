'use client';

import React, { useState } from 'react';
import Notice from '@/app/components/ui/Notice';
import { primaryButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary } from '@/app/context/DictionaryContext';

export default function PhotoUpload({ token }: { token: string }) {
  const t = useDictionary().extrasPage.photos;
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'error'>('idle');
  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    setState('busy');
    const res = await fetch(`/api/public/tickets/${token}/photos`, { method: 'POST', body: data }).catch(() => null);
    if (res?.ok) form.reset();
    setState(res?.ok ? 'done' : 'error');
  };
  return (
    <form onSubmit={submit} className="space-y-3 rounded-[2rem] border-2 border-black p-6 text-black dark:border-white dark:text-white">
      <h2 className="text-xl font-extrabold">{t.title}</h2>
      <input type="file" name="file" accept="image/*" required aria-label={t.title} className="block text-sm" />
      <label className="flex gap-2 text-sm font-medium"><input type="checkbox" name="consent" required />{t.consent}</label>
      {state === 'done' ? <Notice tone="success">{t.done}</Notice> : null}
      {state === 'error' ? <Notice tone="error">{t.error}</Notice> : null}
      <button type="submit" className={primaryButtonClass} disabled={state === 'busy'}>{t.send}</button>
    </form>
  );
}
