'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import FormField from '@/app/components/ui/FormField';
import { smallButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { useToast } from '@/app/context/ToastContext';
import { authFetch } from '@/lib/auth-fetch';
import type { BlockWithCount } from '@/lib/event-program-server';
import { fmt } from '@/lib/format';
import { useAdminErrorMessage } from '../useAdminErrorMessage';
import { CheckboxField, DateTimeField, EditorCard } from './editor';
import { LoadError, Loading, formatDateTime } from './shared';

type Form = { id?: string; starts_at: string | null; ends_at: string | null; title_cs: string; title_en: string; location: string; signup: boolean; capacity: string };

/** Program akce po blocích (EVT-022) a zapnutí přihlášek na bloky (EVT-023). */
export default function EventProgramSection({ eventId, startsAt }: { eventId: string; startsAt: string }) {
  const t = useDictionary().admin.eventProgram;
  const lang = useLang();
  const errorMessage = useAdminErrorMessage();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const key = ['admin', 'event-blocks', eventId];
  const query = useQuery({ queryKey: key, queryFn: () => authFetch<{ items: BlockWithCount[]; canEdit: boolean }>(`/api/admin/events/${eventId}/blocks`) });
  const [form, setForm] = useState<Form | null>(null);
  const refresh = () => void queryClient.invalidateQueries({ queryKey: key });
  const onError = (e: unknown) => showToast(errorMessage(e), 'error');
  const save = useMutation({
    mutationFn: (f: Form) => authFetch(`/api/admin/events/${eventId}/blocks`, { method: 'POST', body: JSON.stringify({ ...f, capacity: f.signup && f.capacity ? Number(f.capacity) : null }) }),
    onSuccess: () => {
      setForm(null);
      refresh();
    },
    onError,
  });
  const remove = useMutation({ mutationFn: (id: string) => authFetch(`/api/admin/events/${eventId}/blocks?block=${id}`, { method: 'DELETE' }), onSuccess: refresh, onError });

  if (query.isPending) return <Loading />;
  if (query.isError) return <LoadError message={errorMessage(query.error)} onRetry={() => void query.refetch()} />;
  const { items, canEdit } = query.data;

  return (
    <EditorCard title={t.title} hint={t.hint}>
      {!items.length ? <p className="text-sm font-medium text-stone-500 dark:text-stone-400">{t.empty}</p> : null}
      <ul className="space-y-2">
        {items.map((b) => (
          <li key={b.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border-2 border-black p-3 text-sm dark:border-white">
            <span className="font-medium text-black dark:text-white">
              <strong>{b.title_cs}</strong> · {formatDateTime(b.starts_at, lang)} – {formatDateTime(b.ends_at, lang)}
              {b.signup ? ` · ${fmt(t.signups, { taken: b.taken, capacity: b.capacity ?? '∞' })}` : ''}
            </span>
            {canEdit ? (
              <span className="flex gap-2">
                <button type="button" className={smallButtonClass} aria-label={`${t.edit}: ${b.title_cs}`} onClick={() => setForm({ ...b, capacity: b.capacity ? String(b.capacity) : '' })}>
                  <Pencil size={14} aria-hidden="true" />
                </button>
                <button type="button" className={smallButtonClass} aria-label={`${t.remove}: ${b.title_cs}`} disabled={remove.isPending} onClick={() => window.confirm(t.confirmRemove) && remove.mutate(b.id)}>
                  <Trash2 size={14} aria-hidden="true" />
                </button>
              </span>
            ) : null}
          </li>
        ))}
      </ul>
      {canEdit && !form ? (
        <button type="button" className={smallButtonClass} onClick={() => setForm({ starts_at: startsAt, ends_at: null, title_cs: '', title_en: '', location: '', signup: false, capacity: '' })}>
          <Plus size={14} aria-hidden="true" />
          {t.add}
        </button>
      ) : null}
      {form ? (
        <div className="space-y-3">
          <FormField label={t.titleCs} value={form.title_cs} maxLength={200} onChange={(e) => setForm({ ...form, title_cs: e.target.value })} />
          <FormField label={t.titleEn} value={form.title_en} maxLength={200} onChange={(e) => setForm({ ...form, title_en: e.target.value })} />
          <div className="grid gap-3 sm:grid-cols-2">
            <DateTimeField label={t.startsAt} value={form.starts_at} onChange={(v) => setForm({ ...form, starts_at: v })} />
            <DateTimeField label={t.endsAt} value={form.ends_at} onChange={(v) => setForm({ ...form, ends_at: v })} />
          </div>
          <FormField label={t.location} value={form.location} maxLength={200} onChange={(e) => setForm({ ...form, location: e.target.value })} />
          <CheckboxField label={t.signup} checked={form.signup} onChange={(signup) => setForm({ ...form, signup })} />
          {form.signup ? <FormField label={t.capacity} type="number" min={1} value={form.capacity} onChange={(e) => setForm({ ...form, capacity: e.target.value })} /> : null}
          <div className="flex gap-2">
            <button type="button" className={smallButtonClass} disabled={save.isPending || !form.title_cs.trim() || !form.starts_at || !form.ends_at || Date.parse(form.ends_at) <= Date.parse(form.starts_at)} onClick={() => save.mutate(form)}>
              {t.save}
            </button>
            <button type="button" className={smallButtonClass} onClick={() => setForm(null)}>
              {t.cancel}
            </button>
          </div>
        </div>
      ) : null}
    </EditorCard>
  );
}
