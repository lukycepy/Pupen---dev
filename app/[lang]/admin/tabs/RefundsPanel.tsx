'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { smallButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary } from '@/app/context/DictionaryContext';
import { useToast } from '@/app/context/ToastContext';
import { authFetch } from '@/lib/auth-fetch';
import { fmt } from '@/lib/format';
import { useAdminErrorMessage } from '../useAdminErrorMessage';
import { EditorCard } from './editor';

type Item = { id: string; full_name: string; email: string; refund_due_czk: number; variable_symbol: string | null; event: { title_cs: string } | null };

/** Přehled čekajících refundů vstupenek: vybrat, označit jako vráceno, nebo zamítnout s důvodem. */
export default function RefundsPanel({ canEdit }: { canEdit: boolean }) {
  const t = useDictionary().admin.refunds;
  const { showToast } = useToast();
  const errorMessage = useAdminErrorMessage();
  const client = useQueryClient();
  const [selected, setSelected] = useState<string[]>([]);
  const query = useQuery({ queryKey: ['admin', 'refunds'], queryFn: () => authFetch<{ items: Item[] }>('/api/admin/events/refunds') });
  const run = useMutation({
    mutationFn: (body: { action: 'refund' | 'reject'; ids: string[]; reason?: string }) => authFetch<{ changed: number }>('/api/admin/events/refunds', { method: 'POST', body: JSON.stringify(body) }),
    onSuccess: (r) => {
      showToast(fmt(t.done, { count: r.changed }), 'success');
      setSelected([]);
      void client.invalidateQueries({ queryKey: ['admin', 'refunds'] });
    },
    onError: (e) => showToast(errorMessage(e), 'error'),
  });
  const items = query.data?.items ?? [];
  if (!items.length) return null;
  const total = items.filter((i) => selected.includes(i.id)).reduce((s, i) => s + Number(i.refund_due_czk), 0);
  const toggle = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  return (
    <EditorCard title={fmt(t.title, { count: items.length })} hint={t.hint}>
      <ul className="space-y-2 text-sm font-medium text-black dark:text-white">
        {items.map((i) => (
          <li key={i.id} className="flex flex-wrap items-center gap-3 rounded-xl border-2 border-black p-2 dark:border-white">
            {canEdit ? <input type="checkbox" aria-label={fmt(t.select, { name: i.full_name })} checked={selected.includes(i.id)} onChange={() => toggle(i.id)} /> : null}
            <span className="font-bold">{i.full_name}</span>
            <span>{i.event?.title_cs}</span>
            <span>{i.refund_due_czk}&nbsp;Kč</span>
            {i.variable_symbol ? <span className="text-xs">VS {i.variable_symbol}</span> : null}
            <a href={`mailto:${i.email}`} className="text-xs underline">{i.email}</a>
          </li>
        ))}
      </ul>
      {canEdit ? (
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={smallButtonClass} disabled={!selected.length || run.isPending} onClick={() => window.confirm(fmt(t.confirmRefund, { count: selected.length, total })) && run.mutate({ action: 'refund', ids: selected })}>
            {t.refund} ({selected.length}, {total}&nbsp;Kč)
          </button>
          <button
            type="button"
            className={smallButtonClass}
            disabled={!selected.length || run.isPending}
            onClick={() => {
              const reason = window.prompt(t.reasonPrompt)?.trim();
              if (reason) run.mutate({ action: 'reject', ids: selected, reason });
            }}
          >
            {t.reject}
          </button>
        </div>
      ) : null}
    </EditorCard>
  );
}
