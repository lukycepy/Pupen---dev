'use client';

import React, { useState } from 'react';
import Notice from '@/app/components/ui/Notice';
import { checkboxClass, inputClass, labelClass, primaryButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { ticketPath } from '@/lib/registrations';

export default function AcceptForm({ code }: { code: string }) {
  const t = useDictionary().ticketPage.transferLink;
  const lang = useLang();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [state, setState] = useState<{ ok: boolean; link?: string } | 'error' | null>(null);
  const id = React.useId();

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await fetch(`/api/public/transfers/${code}/accept`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ full_name: name.trim(), email: email.trim(), agreed }) });
      const body = (await res.json().catch(() => ({}))) as { token?: string | null };
      setState(res.ok ? { ok: true, link: body.token ? ticketPath(lang, body.token) : undefined } : 'error');
    } catch {
      setState('error');
    }
    setBusy(false);
  };

  if (state && state !== 'error') {
    return (
      <Notice tone="success">
        {t.accepted}
        {state.link ? <a className="mt-2 block break-all underline" href={state.link}>{state.link}</a> : null}
      </Notice>
    );
  }
  return (
    <form onSubmit={submit} className="space-y-3">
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
        <span>{t.agree}</span>
      </label>
      {state === 'error' ? <Notice tone="error">{t.acceptError}</Notice> : null}
      <button type="submit" className={primaryButtonClass} disabled={busy}>{t.accept}</button>
    </form>
  );
}
