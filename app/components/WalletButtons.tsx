'use client';

import React, { useEffect, useState } from 'react';
import { useDictionary } from '@/app/context/DictionaryContext';

export type WalletLinks = { apple: string | null; google: string | null };

/** Tlačítka Apple / Google Wallet; bez odkazů (modul skrytý, chybí klíče) nevykreslí nic. */
export function WalletButtons({ links }: { links: WalletLinks | null }) {
  const t = useDictionary().wallet;
  if (!links?.apple && !links?.google) return null;
  const cls = 'inline-flex items-center justify-center rounded-xl px-4 py-3 text-xs font-black text-white transition dark:ring-1 dark:ring-stone-600';
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {links.apple ? <a href={links.apple} className={`${cls} bg-black hover:bg-stone-800`}>{t.addApple}</a> : null}
      {links.google ? <a href={links.google} target="_blank" rel="noopener noreferrer" className={`${cls} bg-stone-800 hover:bg-stone-700`}>{t.addGoogle}</a> : null}
    </div>
  );
}

/** Varianta pro potvrzení registrace: dostupnost a odkazy si načte podle QR tokenu vstupenky. */
export default function TicketWalletButtons({ qrToken, lang }: { qrToken: string; lang: string }) {
  const [links, setLinks] = useState<WalletLinks | null>(null);
  useEffect(() => {
    let alive = true;
    setLinks(null);
    fetch(`/api/rsvp/wallet?token=${encodeURIComponent(qrToken)}&lang=${lang === 'en' ? 'en' : 'cs'}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => alive && setLinks({ apple: j?.apple?.url || null, google: j?.google?.url || null }))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [qrToken, lang]);
  return <WalletButtons links={links} />;
}
