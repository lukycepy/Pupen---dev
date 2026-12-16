'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell } from 'lucide-react';
import { smallButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary } from '@/app/context/DictionaryContext';
import { authFetch } from '@/lib/auth-fetch';
import { fmt } from '@/lib/format';

type Data = { enabled: boolean; items?: { id: string; title: string; url: string; read_at: string | null }[]; prefs?: { email: boolean; quiet_from: number; quiet_to: number } };

/** Zvoneček s upozorněními; bez zapnutého modulu se nevykreslí. */
export default function NotificationBell() {
  const t = useDictionary().adminToolsPage.bell;
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const query = useQuery({ queryKey: ['notifications'], queryFn: () => authFetch<Data>('/api/notifications'), refetchInterval: (q) => (q.state.data?.enabled ? 60_000 : false), retry: false });
  const data = query.data;
  if (!data?.enabled || !data.items || !data.prefs) return null;
  const unread = data.items.filter((i) => !i.read_at).length;
  const post = async (body: unknown) => {
    await authFetch('/api/notifications', { method: 'POST', body: JSON.stringify(body) }).catch(() => {});
    void client.invalidateQueries({ queryKey: ['notifications'] });
  };
  const prefs = data.prefs;
  return (
    <div className="relative inline-block text-black dark:text-white">
      <button type="button" aria-expanded={open} aria-label={fmt(t.label, { n: unread })} className="relative rounded-full border-2 border-black p-2 focus-visible:ring-2 focus-visible:ring-green-500 dark:border-white" onClick={() => setOpen(!open)}>
        <Bell size={18} aria-hidden="true" />
        {unread ? <span className="absolute -right-1 -top-1 rounded-full bg-green-700 px-1.5 text-xs font-bold text-white">{unread}</span> : null}
      </button>
      {open ? (
        <div role="dialog" aria-label={t.title} className="absolute right-0 z-40 mt-2 max-h-96 w-72 space-y-2 overflow-auto rounded-2xl border-2 border-black bg-white p-3 text-sm dark:border-white dark:bg-black">
          <p className="font-extrabold">{t.title}</p>
          {data.items.length ? <button type="button" className={smallButtonClass} onClick={() => void post({ read: 'all' })}>{t.readAll}</button> : <p>{t.empty}</p>}
          {data.items.map((i) => (
            <p key={i.id} className={i.read_at ? '' : 'font-bold'}>
              {i.url.startsWith('/') ? <Link href={i.url} onClick={() => void post({ read: i.id })} className="underline">{i.title}</Link> : i.title}
            </p>
          ))}
          <label className="flex gap-2 border-t-2 border-black pt-2 dark:border-white"><input type="checkbox" checked={prefs.email} onChange={(e) => void post({ ...prefs, email: e.target.checked })} />{t.email}</label>
          {prefs.email ? (
            <div className="flex gap-2">
              {(['quiet_from', 'quiet_to'] as const).map((k) => (
                <label key={k} className="flex-1">{t[k]}
                  <select value={prefs[k]} onChange={(e) => void post({ ...prefs, [k]: Number(e.target.value) })} className="w-full rounded-lg border-2 border-black bg-white dark:border-white dark:bg-black">
                    {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{h}:00</option>)}
                  </select>
                </label>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
