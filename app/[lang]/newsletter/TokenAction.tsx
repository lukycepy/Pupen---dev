'use client';

import React, { useState } from 'react';
import Notice from '@/app/components/ui/Notice';
import { primaryButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary } from '@/app/context/DictionaryContext';

/** Potvrzení nebo odhlášení až po kliknutí, ať je neprovede skener odkazů. */
export default function TokenAction({ kind, token }: { kind: 'confirm' | 'unsubscribe'; token: string }) {
  const t = useDictionary().newsletterPage;
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'error'>('idle');
  const run = async () => {
    setState('busy');
    const res = await fetch(`/api/newsletter/${kind}?token=${token}`, { method: 'POST' }).catch(() => null);
    setState(res?.ok ? 'done' : 'error');
  };
  return (
    <div className="mx-auto max-w-md space-y-4 px-4 py-12 text-center text-black dark:text-white">
      <h1 className="text-2xl font-extrabold">{t[kind].title}</h1>
      {state === 'done' ? <Notice tone="success">{t[kind].done}</Notice> : <button type="button" className={primaryButtonClass} disabled={state === 'busy'} onClick={() => void run()}>{t[kind].button}</button>}
      {state === 'error' ? <Notice tone="error">{t.badLink}</Notice> : null}
    </div>
  );
}
