'use client';

import React, { useState } from 'react';
import Notice from '@/app/components/ui/Notice';
import { checkboxClass, inputClass, labelClass, secondaryButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { ticketPath } from '@/lib/registrations';

/** Předání vstupenky jinému člověku (EVT-047). Po předání přestane tento odkaz platit. */
export default function TransferForm({ token }: { token: string }) {
  const t = useDictionary().ticketPage.transfer;
  const lang = useLang();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [state, setState] = useState<'idle' | 'sending'>('idle');
  const [result, setResult] = useState<{ tone: 'success' | 'error'; text: string; link?: string } | null>(null);
  const id = React.useId();

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!window.confirm(t.confirm)) return;
    setState('sending');
    try {
      const res = await fetch(`/api/public/tickets/${token}/transfer`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ full_name: name.trim(), email: email.trim(), agreed }) });
      const body = (await res.json().catch(() => ({}))) as { error?: string; token?: string | null };
      if (!res.ok) {
        const key = body.error as keyof typeof t.errors;
        setResult({ tone: 'error', text: t.errors[key] ?? t.errors.generic });
      } else setResult({ tone: 'success', text: t.done, link: body.token ? ticketPath(lang, body.token) : undefined });
    } catch {
      setResult({ tone: 'error', text: t.errors.generic });
    }
    setState('idle');
  };

  if (result?.tone === 'success') {
    return (
      <Notice tone="success">
        {result.text}
        {result.link ? (
          <span className="mt-2 block break-all">
            {t.manualLink} <a className="underline" href={result.link}>{result.link}</a>
          </span>
        ) : null}
      </Notice>
    );
  }

  return (
    <details className="rounded-[2rem] border-2 border-black p-6 dark:border-white">
      <summary className="cursor-pointer text-sm font-extrabold text-black dark:text-white">{t.title}</summary>
      <form onSubmit={submit} className="mt-4 space-y-3">
        <p className="text-sm font-medium text-stone-700 dark:text-stone-300">{t.hint}</p>
        <div>
          <label htmlFor={`${id}-n`} className={labelClass}>{t.name}</label>
          <input id={`${id}-n`} required minLength={2} maxLength={120} value={name} onChange={(e) => setName(e.target.value)} className={inputClass} />
        </div>
        <div>
          <label htmlFor={`${id}-e`} className={labelClass}>{t.email}</label>
          <input id={`${id}-e`} type="email" required maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} />
        </div>
        <label className="flex items-start gap-3 text-sm font-bold text-black dark:text-white">
          <input type="checkbox" required className={`${checkboxClass} mt-0.5`} checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
          <span>{t.agreed}</span>
        </label>
        {result ? <Notice tone="error">{result.text}</Notice> : null}
        <button type="submit" className={secondaryButtonClass} disabled={state === 'sending'}>{t.submit}</button>
      </form>
    </details>
  );
}
