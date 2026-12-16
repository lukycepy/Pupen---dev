'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import Script from 'next/script';
import { smallButtonClass } from '@/app/components/ui/formStyles';

type Point = { id: number | string; name: string } | null;
declare global {
  interface Window {
    Packeta?: { Widget: { pick: (key: string, done: (point: Point) => void, options?: Record<string, unknown>) => void } };
  }
}

/** Výběr výdejního místa oficiálním widgetem; skript Zásilkovny se načte jen na stránce objednávky. */
export default function PacketaPicker({ apiKey, token, lang, label, error }: { apiKey: string; token: string; lang: string; label: string; error: string }) {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const choose = () =>
    window.Packeta?.Widget.pick(apiKey, (point) => {
      if (!point) return;
      setFailed(false);
      void fetch(`/api/shop/orders/${token}/delivery`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ point_id: String(point.id), point_name: point.name }) })
        .then((res) => (res.ok ? router.refresh() : setFailed(true)))
        .catch(() => setFailed(true));
    }, { language: lang, country: 'cz' });
  return (
    <div className="print:hidden">
      <Script src="https://widget.packeta.com/v6/www/js/library.js" strategy="afterInteractive" onReady={() => setReady(true)} />
      <button type="button" className={smallButtonClass} disabled={!ready} onClick={choose}>{label}</button>
      {failed ? <p role="alert" className="mt-2 text-sm font-bold text-red-700 dark:text-red-400">{error}</p> : null}
    </div>
  );
}
