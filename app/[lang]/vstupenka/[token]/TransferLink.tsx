'use client';

import React, { useState } from 'react';
import Notice from '@/app/components/ui/Notice';
import { secondaryButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { formatDate } from '@/lib/content';

/** Převod vstupenky jednorázovým odkazem (48 h): vytvořit, zkopírovat, zrušit. */
export default function TransferLink({ token, pendingUntil }: { token: string; pendingUntil: string | null }) {
  const t = useDictionary().ticketPage.transferLink;
  const lang = useLang();
  const [until, setUntil] = useState<string | null>(pendingUntil);
  const [link, setLink] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  const call = async (method: 'POST' | 'DELETE') => {
    setBusy(true);
    setError(false);
    try {
      const res = await fetch(`/api/public/tickets/${token}/transfer-link`, { method, headers: { 'Content-Type': 'application/json' }, body: method === 'POST' ? '{}' : undefined });
      const body = (await res.json().catch(() => ({}))) as { code?: string; expiresAt?: string };
      if (!res.ok) throw new Error();
      if (method === 'POST' && body.code) {
        setLink(`${window.location.origin}/${lang}/vstupenka/prevod/${body.code}`);
        setUntil(body.expiresAt ?? null);
      } else {
        setLink(null);
        setUntil(null);
      }
    } catch {
      setError(true);
    }
    setBusy(false);
  };

  return (
    <section className="space-y-3 rounded-[2rem] border-2 border-black p-6 dark:border-white">
      <h2 className="text-sm font-extrabold text-black dark:text-white">{t.title}</h2>
      <p className="text-sm font-medium text-stone-700 dark:text-stone-300">{t.hint}</p>
      {link ? (
        <p className="break-all rounded-xl border-2 border-black p-3 font-mono text-xs text-black dark:border-white dark:text-white" data-testid="transfer-link">{link}</p>
      ) : until ? (
        <Notice tone="info">{t.pending}</Notice>
      ) : null}
      {until ? <p className="text-xs font-bold text-stone-600 dark:text-stone-300">{t.validUntil} {formatDate(until, lang)}</p> : null}
      {error ? <Notice tone="error">{t.error}</Notice> : null}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={secondaryButtonClass} disabled={busy} onClick={() => void call('POST')}>{until ? t.renew : t.create}</button>
        {link ? <button type="button" className={secondaryButtonClass} onClick={() => void navigator.clipboard?.writeText(link)}>{t.copy}</button> : null}
        {until ? <button type="button" className={secondaryButtonClass} disabled={busy} onClick={() => void call('DELETE')}>{t.cancel}</button> : null}
      </div>
    </section>
  );
}
