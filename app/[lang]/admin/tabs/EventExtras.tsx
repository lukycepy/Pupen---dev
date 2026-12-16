'use client';

import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Save, Trash2 } from 'lucide-react';
import { primaryButtonClass, smallButtonClass } from '@/app/components/ui/formStyles';
import FormField from '@/app/components/ui/FormField';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { useToast } from '@/app/context/ToastContext';
import { authFetch } from '@/lib/auth-fetch';
import { fmt } from '@/lib/format';
import type { EventExtras } from '@/lib/event-extras';
import { useAdminErrorMessage } from '../useAdminErrorMessage';
import { CheckboxField, EditorCard, TextArea } from './editor';
import { LoadError, Loading, formatDateTime } from './shared';

type Response = { extras: EventExtras; questions: { id: string; question: string; author_name: string; created_at: string }[]; checkedIn: number; canEdit: boolean };

/** Shrnutí po akci, dotazy pro hosta, potvrzení o účasti a předání vstupenky (WEB-024, EVT-044/046/047). */
export default function EventExtrasSection({ eventId }: { eventId: string }) {
  const t = useDictionary().admin.eventExtras;
  const lang = useLang();
  const errorMessage = useAdminErrorMessage();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const key = ['admin', 'event-extras', eventId];
  const query = useQuery({ queryKey: key, queryFn: () => authFetch<Response>(`/api/admin/events/${eventId}/extras`) });
  const [form, setForm] = useState<EventExtras | null>(null);
  useEffect(() => {
    if (query.data) setForm(query.data.extras);
  }, [query.data]);
  const onError = (e: unknown) => showToast(errorMessage(e), 'error');
  const save = useMutation({
    mutationFn: (body: EventExtras) => authFetch(`/api/admin/events/${eventId}/extras`, { method: 'PUT', body: JSON.stringify(body) }),
    onSuccess: () => {
      showToast(t.saved, 'success');
      void queryClient.invalidateQueries({ queryKey: key });
    },
    onError,
  });
  const remove = useMutation({
    mutationFn: (id: string) => authFetch(`/api/admin/events/${eventId}/extras?question=${id}`, { method: 'DELETE' }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: key }),
    onError,
  });

  if (query.isPending) return <Loading />;
  if (query.isError) return <LoadError message={errorMessage(query.error)} onRetry={() => void query.refetch()} />;
  if (!form) return null;
  const { questions, checkedIn, canEdit } = query.data;
  const set = <K extends keyof EventExtras>(k: K, v: EventExtras[K]) => setForm((f) => (f ? { ...f, [k]: v } : f));

  return (
    <EditorCard title={t.title} hint={t.hint}>
      <fieldset disabled={!canEdit} className="space-y-4">
        <CheckboxField label={t.questionsEnabled} checked={form.questions_enabled} onChange={(v) => set('questions_enabled', v)} />
        {form.questions_enabled ? <FormField label={t.guestName} value={form.guest_name} maxLength={160} onChange={(e) => set('guest_name', e.target.value)} /> : null}
        <CheckboxField label={t.certificateEnabled} checked={form.certificate_enabled} onChange={(v) => set('certificate_enabled', v)} />
        <CheckboxField label={t.transferEnabled} checked={form.transfer_enabled} onChange={(v) => set('transfer_enabled', v)} />
        <TextArea label={t.recapCs} value={form.recap_cs} rows={4} maxLength={2000} onChange={(v) => set('recap_cs', v)} />
        <TextArea label={t.recapEn} value={form.recap_en} rows={4} maxLength={2000} onChange={(v) => set('recap_en', v)} />
        <div className="flex flex-wrap items-end gap-3">
          <FormField label={t.attendees} type="number" min={0} value={form.attendees ?? ''} onChange={(e) => set('attendees', e.target.value === '' ? null : Math.max(0, Math.floor(Number(e.target.value))))} />
          {checkedIn > 0 ? (
            <button type="button" className={smallButtonClass} onClick={() => set('attendees', checkedIn)}>
              {fmt(t.useCheckedIn, { count: checkedIn })}
            </button>
          ) : null}
        </div>
        {canEdit ? (
          <button type="button" className={primaryButtonClass} disabled={save.isPending} onClick={() => save.mutate(form)}>
            <Save size={16} aria-hidden="true" />
            {t.save}
          </button>
        ) : null}
      </fieldset>

      {questions.length ? (
        <div className="mt-6">
          <h3 className="text-sm font-extrabold text-black dark:text-white">{fmt(t.questionsTitle, { count: questions.length })}</h3>
          <ul className="mt-2 space-y-2">
            {questions.map((q) => (
              <li key={q.id} className="flex items-start justify-between gap-3 rounded-xl border-2 border-black p-3 text-sm dark:border-white">
                <div>
                  <p className="whitespace-pre-line font-medium text-black dark:text-white">{q.question}</p>
                  <p className="text-xs font-bold text-stone-500 dark:text-stone-400">
                    {q.author_name || t.anonymous} · {formatDateTime(q.created_at, lang)}
                  </p>
                </div>
                {canEdit ? (
                  <button type="button" className={smallButtonClass} aria-label={t.deleteQuestion} disabled={remove.isPending} onClick={() => remove.mutate(q.id)}>
                    <Trash2 size={14} aria-hidden="true" />
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </EditorCard>
  );
}
