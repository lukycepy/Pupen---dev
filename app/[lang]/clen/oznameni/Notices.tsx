'use client';

import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import Notice from '@/app/components/ui/Notice';
import { inputClass, labelClass, smallButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { authFetch } from '@/lib/auth-fetch';
import { signatureHtml } from '@/lib/newsletter';

type Data = { items: { id: string; title: string; body: string; created_at: string }[]; webmail: string };

function save(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

/** Oznámení (COM-032), webmail (COM-022), generátor podpisu (COM-023) a nastavení pošty (COM-024). */
export default function Notices({ name, email }: { name: string; email: string }) {
  const t = useDictionary().newsletterPage;
  const lang = useLang();
  const query = useQuery({ queryKey: ['notices'], queryFn: () => authFetch<Data>('/api/members/notices') });
  const [sig, setSig] = useState({ name, role: '', email, phone: '' });
  const card = 'space-y-2 rounded-xl border-2 border-black p-4 text-sm dark:border-white';
  return (
    <div className="space-y-4">
      {query.isError ? <Notice tone="error">{t.error}</Notice> : null}
      {query.data && !query.data.items.length ? <p className="text-sm font-bold">{t.noNotices}</p> : null}
      {query.data?.items.map((n) => (
        <article key={n.id} className={card}>
          <h2 className="font-extrabold">{n.title}</h2>
          <p className="text-xs">{new Date(n.created_at).toLocaleDateString(lang === 'en' ? 'en-GB' : 'cs-CZ', { timeZone: 'Europe/Prague' })}</p>
          <p className="whitespace-pre-line">{n.body}</p>
        </article>
      ))}
      {query.data?.webmail ? <a href={query.data.webmail} target="_blank" rel="noopener noreferrer" className={smallButtonClass}>{t.webmail}</a> : null}
      <details className={card}>
        <summary className="cursor-pointer font-extrabold">{t.signature}</summary>
        {(['name', 'role', 'email', 'phone'] as const).map((k) => (
          <label key={k} className={labelClass}>{t.signatureFields[k]}<input value={sig[k]} maxLength={120} onChange={(e) => setSig({ ...sig, [k]: e.target.value })} className={inputClass} /></label>
        ))}
        <div className="rounded-xl bg-white p-3" dangerouslySetInnerHTML={{ __html: signatureHtml(sig) }} />
        <button type="button" className={smallButtonClass} onClick={() => save('podpis.html', signatureHtml(sig), 'text/html')}>{t.download}</button>
      </details>
      <details className={card}>
        <summary className="cursor-pointer font-extrabold">{t.mailSetup}</summary>
        <p className="whitespace-pre-line">{t.mailSetupText}</p>
        <a href="/api/newsletter/mobileconfig" download className={smallButtonClass}>{t.appleProfile}</a>
      </details>
    </div>
  );
}
