'use client';

import React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Notice from '@/app/components/ui/Notice';
import { smallButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary } from '@/app/context/DictionaryContext';
import { useToast } from '@/app/context/ToastContext';
import { authFetch } from '@/lib/auth-fetch';
import { supabase } from '@/lib/supabase-client';
import { useAdminErrorMessage } from '../useAdminErrorMessage';
import { EditorCard } from './editor';
import FinForm from './FinForm';

type Data = {
  config: { enabled: boolean; account_id: string | null; packeta: boolean; shipping_czk: number }; stripe: boolean; packeta: boolean; labels: boolean;
  payments: { id: string; kind: 'order' | 'registration'; amount_czk: number; fee_czk: number | null; status: 'paid' | 'unmatched'; paid_at: string }[];
  shipments: { id: string; number: number; status: string; packeta_point_name: string; packet_id: string | null }[];
  accounts: { id: string; name: string }[];
};
const row = 'flex flex-wrap items-center gap-2 rounded-xl border-2 border-black p-3 text-sm font-medium text-black dark:border-white dark:text-white';

/** Platba kartou a Zásilkovna; bez klíčů jen vysvětlení, co chybí. */
export default function PaymentsPanel({ canEdit }: { canEdit: boolean }) {
  const t = useDictionary().admin.payments;
  const errorMessage = useAdminErrorMessage();
  const { showToast } = useToast();
  const client = useQueryClient();
  const query = useQuery({ queryKey: ['admin', 'payments'], queryFn: () => authFetch<Data>('/api/admin/payments') });
  const mutation = useMutation({
    mutationFn: (body: unknown) => authFetch('/api/admin/payments', { method: 'POST', body: JSON.stringify(body) }),
    onSuccess: () => {
      showToast(t.saved, 'success');
      void client.invalidateQueries({ queryKey: ['admin', 'payments'] });
    },
    onError: (e) => showToast(errorMessage(e), 'error'),
  });
  const d = query.data;
  if (!d) return null;
  const label = async (id: string) => {
    const session = (await supabase.auth.getSession()).data.session;
    const res = await fetch(`/api/admin/payments?label=${id}`, { headers: { Authorization: `Bearer ${session?.access_token ?? ''}` } });
    if (!res.ok) return showToast(t.labelFailed, 'error');
    const url = URL.createObjectURL(await res.blob());
    const link = document.createElement('a');
    link.href = url;
    link.download = 'stitek.pdf';
    link.click();
    URL.revokeObjectURL(url);
  };
  return (
    <EditorCard title={t.title} hint={t.hint}>
      {!d.stripe ? <Notice tone="info">{t.noStripe}</Notice> : null}
      {!d.packeta ? <Notice tone="info">{t.noPacketa}</Notice> : null}
      {canEdit && (d.stripe || d.packeta) ? (
        <FinForm
          key={JSON.stringify(d.config)}
          busy={mutation.isPending}
          submit={t.save}
          initial={{ enabled: d.config.enabled, account_id: d.config.account_id ?? '', packeta: d.config.packeta, shipping_czk: d.config.shipping_czk }}
          fields={[
            { key: 'enabled', label: t.enabled, type: 'check' },
            ...(d.accounts.length ? [{ key: 'account_id', label: t.account, type: 'select' as const, options: d.accounts.map((a) => ({ value: a.id, label: a.name })) }] : []),
            { key: 'packeta', label: t.packeta, type: 'check' },
            { key: 'shipping_czk', label: t.shipping, type: 'number' },
          ]}
          onSubmit={(v) => mutation.mutate({ action: 'config', enabled: !!v.enabled, account_id: d.accounts.length ? v.account_id || null : d.config.account_id, packeta: !!v.packeta, shipping_czk: Number(v.shipping_czk) || 0 })}
        />
      ) : null}
      {d.payments.map((p) => (
        <p key={p.id} className={`${row} ${p.status === 'unmatched' ? 'border-red-600 dark:border-red-400' : ''}`}>
          <span>{t.kinds[p.kind]} · {p.amount_czk} Kč{p.fee_czk != null ? ` · ${t.fee} ${p.fee_czk} Kč` : ''} · {t.statuses[p.status]}</span>
        </p>
      ))}
      {d.shipments.map((s) => (
        <p key={s.id} className={row}>
          <span>#{s.number} · {s.packeta_point_name}</span>
          {s.packet_id ? (
            <button type="button" className={smallButtonClass} onClick={() => void label(s.id)}>{t.label}</button>
          ) : canEdit && d.labels && (s.status === 'paid' || s.status === 'ready') ? (
            <button type="button" className={smallButtonClass} disabled={mutation.isPending} onClick={() => window.confirm(t.shipConfirm) && mutation.mutate({ action: 'ship', id: s.id })}>{t.ship}</button>
          ) : null}
        </p>
      ))}
    </EditorCard>
  );
}
