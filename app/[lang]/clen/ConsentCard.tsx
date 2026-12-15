'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { CheckCircle2, ScrollText } from 'lucide-react';
import Notice from '@/app/components/ui/Notice';
import { primaryButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary } from '@/app/context/DictionaryContext';
import { authFetch } from '@/lib/auth-fetch';
import { fmt } from '@/lib/format';
import { BYLAWS_VERSION } from '@/lib/members';

/** Souhlas se stanovami aktuální verze (MEM-054): čas a otisk IP se ukládají na serveru. */
export default function ConsentCard({ accepted }: { accepted: boolean }) {
  const t = useDictionary().memberPortal.consent;
  const router = useRouter();
  const [state, setState] = useState<'idle' | 'sending' | 'error'>('idle');

  const accept = async () => {
    setState('sending');
    try {
      await authFetch('/api/members/consent', { method: 'POST', body: JSON.stringify({ document_type: 'bylaws', version: BYLAWS_VERSION }) });
      router.refresh();
    } catch {
      setState('error');
    }
  };

  return (
    <div className="space-y-3 rounded-2xl border-2 border-black p-5 dark:border-white">
      <h3 className="flex items-center gap-2 text-sm font-black uppercase tracking-[0.12em] text-black dark:text-white">
        <ScrollText size={16} className="text-green-600 dark:text-green-400" aria-hidden="true" />
        {t.title}
      </h3>
      {accepted ? (
        <p className="flex items-center gap-2 text-sm font-bold text-green-700 dark:text-green-400">
          <CheckCircle2 size={16} aria-hidden="true" />
          {fmt(t.accepted, { version: BYLAWS_VERSION })}
        </p>
      ) : (
        <>
          <p className="text-sm font-medium text-stone-700 dark:text-stone-300">{fmt(t.hint, { version: BYLAWS_VERSION })}</p>
          {state === 'error' ? <Notice tone="error">{t.error}</Notice> : null}
          <button type="button" className={primaryButtonClass} disabled={state === 'sending'} onClick={() => void accept()}>
            {state === 'sending' ? t.sending : t.accept}
          </button>
        </>
      )}
    </div>
  );
}
