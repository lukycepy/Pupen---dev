'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { XCircle } from 'lucide-react';
import Notice from '@/app/components/ui/Notice';
import { dangerButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary } from '@/app/context/DictionaryContext';

/** Samoobslužné zrušení registrace (EVT-007). Uvolněné místo automaticky dostane první náhradník. */
export default function CancelTicketButton({ token, paid }: { token: string; paid: boolean }) {
  const t = useDictionary().ticketPage;
  const router = useRouter();
  const [state, setState] = useState<'idle' | 'sending' | 'done' | 'error'>('idle');
  const [message, setMessage] = useState('');

  const cancel = async () => {
    if (!window.confirm(paid ? `${t.cancelConfirm}\n\n${t.cancelPaidNote}` : t.cancelConfirm)) return;
    setState('sending');
    try {
      const res = await fetch(`/api/public/tickets/${encodeURIComponent(token)}/cancel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
        cache: 'no-store',
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok || body?.error === 'already_cancelled') {
        setState('done');
        setMessage(t.cancelDone);
        router.refresh();
        return;
      }
      setState('error');
      setMessage(body?.error === 'event_started' ? t.cancelTooLate : t.cancelError);
    } catch {
      setState('error');
      setMessage(t.cancelError);
    }
  };

  if (state === 'done') return <Notice tone="success">{message}</Notice>;

  return (
    <section className="space-y-3 rounded-[2rem] border-2 border-black p-6 dark:border-white">
      <h2 className="text-lg font-extrabold text-black dark:text-white">{t.cancelTitle}</h2>
      <p className="text-sm font-medium text-stone-700 dark:text-stone-300">{t.cancelHint}</p>
      {paid ? <p className="text-sm font-medium text-stone-700 dark:text-stone-300">{t.cancelPaidNote}</p> : null}
      {state === 'error' ? <Notice tone="error">{message}</Notice> : null}
      <button type="button" className={dangerButtonClass} disabled={state === 'sending'} onClick={() => void cancel()}>
        <XCircle size={14} aria-hidden="true" />
        {state === 'sending' ? t.cancelling : t.cancelButton}
      </button>
    </section>
  );
}
