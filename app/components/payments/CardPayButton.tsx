'use client';

import React, { useState } from 'react';
import { primaryButtonClass } from '@/app/components/ui/formStyles';

/** Přesměrování na platební stránku brány; texty předává serverová stránka. */
export default function CardPayButton({ kind, token, lang, label, error }: { kind: 'order' | 'registration'; token: string; lang: string; label: string; error: string }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const pay = async () => {
    setBusy(true);
    setFailed(false);
    try {
      const res = await fetch('/api/payments/checkout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind, token, lang }) });
      const { url } = (await res.json()) as { url?: string };
      if (!res.ok || !url) throw new Error();
      window.location.assign(url);
    } catch {
      setFailed(true);
      setBusy(false);
    }
  };
  return (
    <div className="print:hidden">
      <button type="button" className={primaryButtonClass} disabled={busy} onClick={() => void pay()}>{label}</button>
      {failed ? <p role="alert" className="mt-2 text-sm font-bold text-red-700 dark:text-red-400">{error}</p> : null}
    </div>
  );
}
