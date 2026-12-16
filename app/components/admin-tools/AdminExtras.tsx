'use client';

import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Bug } from 'lucide-react';
import { inputClass, labelClass, smallButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary } from '@/app/context/DictionaryContext';
import { useToast } from '@/app/context/ToastContext';
import { authFetch } from '@/lib/auth-fetch';
import { fmt } from '@/lib/format';
import NotificationBell from './NotificationBell';

/** Lišta nad záložkou: zvoneček, kdo je tu se mnou, a nahlášení chyby. Bez modulu se nic neukáže. */
export default function AdminExtras({ page }: { page: string }) {
  const t = useDictionary().adminToolsPage;
  const { showToast } = useToast();
  const [open, setOpen] = useState(false);
  const enabled = useQuery({ queryKey: ['notifications'], queryFn: () => authFetch<{ enabled: boolean }>('/api/notifications'), retry: false }).data?.enabled;
  const presence = useQuery({
    queryKey: ['admin', 'presence', page],
    queryFn: () => authFetch<{ others: string[] }>('/api/admin/tools/presence', { method: 'POST', body: JSON.stringify({ page }) }),
    enabled: !!enabled,
    refetchInterval: 30_000,
    retry: false,
  });
  if (!enabled) return null;
  const send = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    form.set('url', window.location.pathname + window.location.search);
    try {
      await authFetch('/api/admin/tools/bug', { method: 'POST', body: form });
      showToast(t.bug.sent, 'success');
      setOpen(false);
    } catch {
      showToast(t.bug.error, 'error');
    }
  };
  return (
    <div className="mb-4 space-y-2">
      <div className="flex flex-wrap items-center justify-end gap-2">
        {presence.data?.others.length ? <p role="status" className="mr-auto text-sm font-bold text-black dark:text-white">{fmt(t.presence, { names: presence.data.others.join(', ') })}</p> : null}
        <button type="button" aria-expanded={open} className={smallButtonClass} onClick={() => setOpen(!open)}><Bug size={14} aria-hidden="true" /> {t.bug.button}</button>
        <NotificationBell />
      </div>
      {open ? (
        <form onSubmit={send} className="space-y-2 rounded-2xl border-2 border-black p-4 text-black dark:border-white dark:text-white">
          <label className={labelClass}>{t.bug.body}<textarea name="body" required minLength={3} maxLength={2000} rows={3} className={inputClass} /></label>
          <label className={labelClass}>{t.bug.file}<input type="file" name="file" accept="image/*" className="block text-sm" /></label>
          <button type="submit" className={smallButtonClass}>{t.bug.send}</button>
        </form>
      ) : null}
    </div>
  );
}
