'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus } from 'lucide-react';
import FormField from '@/app/components/ui/FormField';
import { smallButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary } from '@/app/context/DictionaryContext';
import { useToast } from '@/app/context/ToastContext';
import { authFetch } from '@/lib/auth-fetch';
import { fmt } from '@/lib/format';
import { LEGAL_BASES, type LegalBasis, type ProcessingPurpose } from '@/lib/processing';
import { useAdminErrorMessage } from '../useAdminErrorMessage';
import { CheckboxField, EditorCard, SelectField } from './editor';
import { LoadError, Loading } from './shared';

type Data = { items: ProcessingPurpose[]; consents: { type: string; version: string; active: number; revoked: number }[] };
type Form = Omit<ProcessingPurpose, 'version' | 'updated_at' | 'consent_type'> & { consent_type: string; isNew: boolean };

const EMPTY: Form = { key: '', name_cs: '', name_en: '', legal_basis: 'contract', data_categories: '', recipients: '', retention: '', consent_type: '', is_public: false, isNew: true };

/** Registr účelů zpracování a přehled verzovaných souhlasů (SEC-012). */
export default function ProcessingRegister({ editable }: { editable: boolean }) {
  const dict = useDictionary();
  const t = dict.admin.processing;
  const errorMessage = useAdminErrorMessage();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const key = ['admin', 'processing'];
  const query = useQuery({ queryKey: key, queryFn: () => authFetch<Data>('/api/admin/processing') });
  const [form, setForm] = useState<Form | null>(null);
  const save = useMutation({
    mutationFn: ({ consent_type, ...form }: Form) => {
      const f = { ...form, isNew: undefined };
      return authFetch('/api/admin/processing', { method: 'PUT', body: JSON.stringify({ ...f, consent_type: consent_type.trim() || null }) });
    },
    onSuccess: () => {
      setForm(null);
      showToast(t.saved, 'success');
      void queryClient.invalidateQueries({ queryKey: key });
    },
    onError: (e) => showToast(errorMessage(e), 'error'),
  });

  if (query.isPending) return <Loading />;
  if (query.isError) return <LoadError message={errorMessage(query.error)} onRetry={() => void query.refetch()} />;
  const { items, consents } = query.data;
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => (f ? { ...f, [k]: v } : f));

  return (
    <EditorCard title={t.title} hint={t.hint}>
      <ul className="space-y-2">
        {items.map((p) => (
          <li key={p.key} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border-2 border-black p-3 text-sm dark:border-white">
            <span className="font-medium text-black dark:text-white">
              <strong>{p.name_cs}</strong> · {t.bases[p.legal_basis]} · {fmt(t.version, { n: p.version })}
              {p.retention ? ` · ${p.retention}` : ''}
              {consents
                .filter((c) => c.type === p.consent_type)
                .map((c) => (
                  <span key={c.version} className="block text-xs text-stone-600 dark:text-stone-400">{fmt(t.consentCount, { version: c.version, active: c.active, revoked: c.revoked })}</span>
                ))}
            </span>
            {editable ? (
              <button type="button" className={smallButtonClass} aria-label={`${t.edit}: ${p.name_cs}`} onClick={() => setForm({ ...p, consent_type: p.consent_type ?? '', isNew: false })}>
                <Pencil size={14} aria-hidden="true" />
              </button>
            ) : null}
          </li>
        ))}
      </ul>
      {editable && !form ? (
        <button type="button" className={smallButtonClass} onClick={() => setForm(EMPTY)}>
          <Plus size={14} aria-hidden="true" />
          {t.add}
        </button>
      ) : null}
      {form ? (
        <div className="space-y-3">
          {form.isNew ? <FormField label={t.key} value={form.key} maxLength={41} onChange={(e) => set('key', e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))} /> : null}
          <FormField label={t.nameCs} value={form.name_cs} maxLength={160} onChange={(e) => set('name_cs', e.target.value)} />
          <FormField label={t.nameEn} value={form.name_en} maxLength={160} onChange={(e) => set('name_en', e.target.value)} />
          <SelectField label={t.legalBasis} value={form.legal_basis} options={LEGAL_BASES.map((b) => ({ value: b, label: t.bases[b] }))} onChange={(v) => set('legal_basis', v as LegalBasis)} />
          <FormField label={t.categories} value={form.data_categories} maxLength={500} onChange={(e) => set('data_categories', e.target.value)} />
          <FormField label={t.recipients} value={form.recipients} maxLength={500} onChange={(e) => set('recipients', e.target.value)} />
          <FormField label={t.retention} value={form.retention} maxLength={300} onChange={(e) => set('retention', e.target.value)} />
          <FormField label={t.consentType} value={form.consent_type} maxLength={40} onChange={(e) => set('consent_type', e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))} />
          <CheckboxField label={t.isPublic} checked={form.is_public} onChange={(v) => set('is_public', v)} />
          <div className="flex gap-2">
            <button type="button" className={smallButtonClass} disabled={save.isPending || form.key.length < 2 || !form.name_cs.trim()} onClick={() => save.mutate(form)}>{t.save}</button>
            <button type="button" className={smallButtonClass} onClick={() => setForm(null)}>{t.cancel}</button>
          </div>
        </div>
      ) : null}
    </EditorCard>
  );
}
