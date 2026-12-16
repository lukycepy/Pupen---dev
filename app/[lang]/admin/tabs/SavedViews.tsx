'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bookmark, X } from 'lucide-react';
import { inputClass, smallButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary } from '@/app/context/DictionaryContext';
import { useToast } from '@/app/context/ToastContext';
import { authFetch } from '@/lib/auth-fetch';
import { useAdminErrorMessage } from '../useAdminErrorMessage';

type View = { name: string; filters: Record<string, string> };

/** Uložené pohledy tabulky (ADM-021): pojmenovaná sada filtrů, osobní pro každého správce. */
export default function SavedViews({ tableKey, current, onApply }: { tableKey: 'views.users' | 'views.news'; current: Record<string, string>; onApply: (filters: Record<string, string>) => void }) {
  const t = useDictionary().admin.savedViews;
  const errorMessage = useAdminErrorMessage();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const key = ['admin', 'preferences', tableKey];
  const query = useQuery({ queryKey: key, queryFn: () => authFetch<{ value: { views: View[] } | null }>(`/api/admin/preferences?key=${tableKey}`), retry: false });
  const views = query.data?.value?.views ?? [];
  const save = useMutation({
    mutationFn: (next: View[]) => authFetch('/api/admin/preferences', { method: 'PUT', body: JSON.stringify({ key: tableKey, value: { views: next } }) }),
    onSuccess: () => {
      setName('');
      void queryClient.invalidateQueries({ queryKey: key });
    },
    onError: (e) => showToast(errorMessage(e), 'error'),
  });
  const active = Object.values(current).some(Boolean);

  if (query.isError || (!views.length && !active)) return null;
  return (
    <div className="flex flex-wrap items-center gap-2" aria-label={t.title}>
      {views.map((v) => (
        <span key={v.name} className="inline-flex items-center gap-1">
          <button type="button" className={smallButtonClass} onClick={() => onApply(v.filters)}>
            <Bookmark size={14} aria-hidden="true" />
            {v.name}
          </button>
          <button type="button" className={smallButtonClass} aria-label={`${t.remove}: ${v.name}`} onClick={() => save.mutate(views.filter((x) => x.name !== v.name))}>
            <X size={14} aria-hidden="true" />
          </button>
        </span>
      ))}
      {active ? (
        <form
          className="flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const n = name.trim();
            if (n) save.mutate([...views.filter((v) => v.name !== n), { name: n, filters: current }]);
          }}
        >
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} placeholder={t.name} aria-label={t.name} className={`${inputClass} w-44 py-2`} />
          <button type="submit" className={smallButtonClass} disabled={!name.trim() || save.isPending}>
            {t.save}
          </button>
        </form>
      ) : null}
    </div>
  );
}
