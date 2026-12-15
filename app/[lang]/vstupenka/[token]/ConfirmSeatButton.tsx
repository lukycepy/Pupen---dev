'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { CheckCircle2 } from 'lucide-react';
import Notice from '@/app/components/ui/Notice';
import { primaryButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary } from '@/app/context/DictionaryContext';

/** Potvrzení uvolněného místa náhradníkem (EVT-006). Po lhůtě místo propadne dalšímu v pořadí. */
export default function ConfirmSeatButton({ token }: { token: string }) {
  const t = useDictionary().ticketPage;
  const router = useRouter();
  const [state, setState] = useState<'idle' | 'sending' | 'done' | 'error'>('idle');

  const confirm = async () => {
    setState('sending');
    try {
      const res = await fetch(`/api/public/tickets/${encodeURIComponent(token)}/confirm`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}', cache: 'no-store' });
      if (res.ok) {
        setState('done');
        router.refresh();
        return;
      }
      setState('error');
    } catch {
      setState('error');
    }
  };

  if (state === 'done') return <Notice tone="success">{t.confirmDone}</Notice>;
  return (
    <div className="space-y-3">
      {state === 'error' ? <Notice tone="error">{t.confirmError}</Notice> : null}
      <button type="button" className={`${primaryButtonClass} w-full`} disabled={state === 'sending'} onClick={() => void confirm()}>
        <CheckCircle2 size={16} aria-hidden="true" />
        {state === 'sending' ? t.confirming : t.confirmButton}
      </button>
    </div>
  );
}
