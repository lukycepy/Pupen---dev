'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import Notice from '@/app/components/ui/Notice';
import { dangerButtonClass, inputClass, labelClass, secondaryButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { authFetch } from '@/lib/auth-fetch';
import { fmt } from '@/lib/format';
import { formatDate } from '@/lib/content';

/** Žádost o ukončení členství z portálu (MEM-035). Jen eviduje záměr, o ukončení rozhoduje správce. */
export default function EndMembershipCard({ requestedAt }: { requestedAt: string | null }) {
  const t = useDictionary().memberPortal.endRequest;
  const lang = useLang();
  const router = useRouter();
  const [reason, setReason] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'error'>('idle');
  const id = React.useId();

  const send = async (method: 'POST' | 'DELETE') => {
    if (method === 'POST' && !window.confirm(t.confirm)) return;
    setState('sending');
    try {
      await authFetch('/api/members/end-request', { method, ...(method === 'POST' ? { body: JSON.stringify({ reason: reason.trim() || undefined }) } : {}) });
      setState('idle');
      router.refresh();
    } catch {
      setState('error');
    }
  };

  return (
    <div className="space-y-3 rounded-2xl border-2 border-black p-5 dark:border-white">
      <h3 className="text-sm font-black uppercase tracking-[0.12em] text-black dark:text-white">{t.title}</h3>
      {requestedAt ? (
        <>
          <Notice tone="info">{fmt(t.pending, { date: formatDate(requestedAt, lang) })}</Notice>
          <button type="button" className={secondaryButtonClass} disabled={state === 'sending'} onClick={() => void send('DELETE')}>
            {t.withdraw}
          </button>
        </>
      ) : (
        <>
          <p className="text-sm font-medium text-stone-700 dark:text-stone-300">{t.hint}</p>
          <div>
            <label htmlFor={`${id}-reason`} className={labelClass}>{t.reason}</label>
            <textarea id={`${id}-reason`} rows={3} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} className={inputClass} />
          </div>
          <button type="button" className={dangerButtonClass} disabled={state === 'sending'} onClick={() => void send('POST')}>
            {t.submit}
          </button>
        </>
      )}
      {state === 'error' ? <Notice tone="error">{t.error}</Notice> : null}
    </div>
  );
}
