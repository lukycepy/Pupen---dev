'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import Notice from '@/app/components/ui/Notice';
import { smallButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { formatDate, pick } from '@/lib/content';
import type { BlockWithCount } from '@/lib/event-program-server';
import { fmt } from '@/lib/format';

/** Přihlášky na bloky programu z vstupenky (EVT-023). */
export default function BlockSignups({ token, blocks }: { token: string; blocks: (BlockWithCount & { started: boolean })[] }) {
  const t = useDictionary().ticketPage.blocks;
  const lang = useLang();
  const router = useRouter();
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  const toggle = async (block: BlockWithCount) => {
    setBusy(block.id);
    setError('');
    try {
      const res = await fetch(`/api/public/tickets/${token}/blocks`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ block_id: block.id, join: !block.mine }) });
      if (!res.ok) {
        const code = ((await res.json().catch(() => ({}))) as { error?: string }).error as keyof typeof t.errors;
        setError(t.errors[code] ?? t.errors.generic);
      }
      router.refresh();
    } catch {
      setError(t.errors.generic);
    }
    setBusy('');
  };

  return (
    <section className="space-y-3 rounded-[2rem] border-2 border-black p-6 dark:border-white">
      <h2 className="text-xl font-extrabold text-black dark:text-white">{t.title}</h2>
      <p className="text-sm font-medium text-stone-700 dark:text-stone-300">{t.hint}</p>
      {error ? <Notice tone="error">{error}</Notice> : null}
      <ul className="space-y-2">
        {blocks.map((b) => {
          const full = b.capacity !== null && b.taken >= b.capacity;
          return (
            <li key={b.id} className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border-2 p-3 ${b.mine ? 'border-green-600 dark:border-green-500' : 'border-black dark:border-white'}`}>
              <div className="min-w-0">
                <p className="font-bold text-black dark:text-white">{pick(b as unknown as Record<string, unknown>, 'title', lang)}</p>
                <p className="text-xs font-medium text-stone-600 dark:text-stone-400">
                  {formatDate(b.starts_at, lang, { dateStyle: 'short', timeStyle: 'short' })} – {formatDate(b.ends_at, lang, { timeStyle: 'short' })}
                  {b.location ? ` · ${b.location}` : ''}
                  {b.capacity !== null ? ` · ${fmt(t.taken, { taken: b.taken, capacity: b.capacity })}` : ''}
                </p>
              </div>
              {!b.started ? (
                <button type="button" className={smallButtonClass} aria-pressed={b.mine} disabled={!!busy || (!b.mine && full)} onClick={() => void toggle(b)}>
                  {b.mine ? t.leave : full ? t.full : t.join}
                </button>
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
