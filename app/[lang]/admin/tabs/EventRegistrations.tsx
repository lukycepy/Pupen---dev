'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowUp, Ban, CheckCircle2, Download, Mail, Plus, QrCode, RotateCcw, Trash2, Undo2, UserPlus } from 'lucide-react';
import FormField from '@/app/components/ui/FormField';
import Notice from '@/app/components/ui/Notice';
import { dangerButtonClass, inputClass, labelClass, smallButtonClass } from '@/app/components/ui/formStyles';
import { useToast } from '@/app/context/ToastContext';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { authFetch } from '@/lib/auth-fetch';
import { EMAIL_RE } from '@/lib/content';
import { fmt } from '@/lib/format';
import {
  CUSTOM_FIELD_TYPES,
  DEFAULT_RETENTION_DAYS,
  EVENT_NOTICE_AUDIENCES,
  EVENT_NOTICE_LIMITS,
  PAYMENT_DUE_DAYS_MAX,
  PHONE_RE,
  REGISTRATION_LIMITS as L,
  REGISTRATION_STATUSES,
  VS_PREFIX_RE,
  describeAnswers,
  formatCzk,
  type AdminRegistration,
  type CustomField,
  type CustomFieldType,
  type EventNoticeAudience,
  type RegistrationCounts,
  type RegistrationStatus,
} from '@/lib/registrations';
import { isValidIban } from '@/lib/spayd';
import { getSupabase } from '@/lib/supabase';
import { useAdminErrorMessage } from '../useAdminErrorMessage';
import { CheckboxField, DateTimeField, EditorCard, SelectField, StatusPill, newItemId } from './editor';
import { LoadError, Loading, formatDateTime } from './shared';

// ---------------------------------------------------------------------------
// Nastavení registrací v editoru akce (EVT-002/003/005/008/016, CUST-001, CUST-002)
// ---------------------------------------------------------------------------
export type RegForm = {
  registration_enabled: boolean;
  registration_opens_at: string | null;
  registration_closes_at: string | null;
  price_czk: string;
  price_member_czk: string;
  payment_iban: string;
  payment_vs_prefix: string;
  waitlist_enabled: boolean;
  retention_days: string;
  custom_fields: (CustomField & { optionsText: string })[];
  /** EVT-030: připomínky 24 h a 2 h předem (výchozí vypnuto). */
  reminders_enabled: boolean;
  /** EVT-017: storno nezaplacené registrace po X dnech; prázdné = vypnuto. */
  payment_due_days: string;
};

type RegSource = {
  registration_enabled: boolean;
  registration_opens_at: string | null;
  registration_closes_at: string | null;
  price_czk: number;
  price_member_czk: number | null;
  payment_iban: string | null;
  payment_vs_prefix: string | null;
  waitlist_enabled: boolean;
  registration_retention_days: number;
  custom_fields: CustomField[];
  reminders_enabled?: boolean;
  payment_due_days?: number | null;
};

export function toRegForm(e: RegSource | null): RegForm {
  return {
    registration_enabled: e?.registration_enabled ?? false,
    registration_opens_at: e?.registration_opens_at ?? null,
    registration_closes_at: e?.registration_closes_at ?? null,
    price_czk: e ? String(Number(e.price_czk) || 0) : '0',
    price_member_czk: e?.price_member_czk === null || e?.price_member_czk === undefined ? '' : String(Number(e.price_member_czk)),
    payment_iban: e?.payment_iban ?? '',
    payment_vs_prefix: e?.payment_vs_prefix ?? '',
    waitlist_enabled: e?.waitlist_enabled ?? true,
    retention_days: String(e?.registration_retention_days ?? DEFAULT_RETENTION_DAYS),
    custom_fields: (e?.custom_fields ?? []).map((f) => ({ ...f, optionsText: f.options.join('\n') })),
    reminders_enabled: e?.reminders_enabled ?? false,
    payment_due_days: e?.payment_due_days ? String(e.payment_due_days) : '',
  };
}

function parsePrice(value: string): number | null {
  const n = Number(value.replace(',', '.').trim());
  return Number.isFinite(n) && n >= 0 && n <= L.price && Math.round(n * 100) === n * 100 ? n : null;
}

/** Chyby formuláře registrací (klíče: reg_price, reg_member, reg_iban, reg_vs, reg_retention, reg_dates, reg_fields). */
export function validateRegForm(r: RegForm, t: { invalid: string; iban: string; fields: string }): Record<string, string> {
  const errors: Record<string, string> = {};
  const price = parsePrice(r.price_czk || '0');
  const member = r.price_member_czk.trim() ? parsePrice(r.price_member_czk) : 0;
  if (price === null) errors.reg_price = t.invalid;
  if (member === null) errors.reg_member = t.invalid;
  const iban = r.payment_iban.replace(/\s+/g, '').toUpperCase();
  if (iban && !isValidIban(iban)) errors.reg_iban = t.iban;
  if (r.registration_enabled && ((price ?? 0) > 0 || (member ?? 0) > 0) && !iban) errors.reg_iban = t.iban;
  if (r.payment_vs_prefix.trim() && !VS_PREFIX_RE.test(r.payment_vs_prefix.trim())) errors.reg_vs = t.invalid;
  const days = Number(r.retention_days);
  if (!Number.isInteger(days) || days < L.retentionMin || days > L.retentionMax) errors.reg_retention = t.invalid;
  if (r.registration_opens_at && r.registration_closes_at && Date.parse(r.registration_closes_at) < Date.parse(r.registration_opens_at)) errors.reg_dates = t.invalid;
  const due = r.payment_due_days.trim();
  if (due && (!/^\d+$/.test(due) || Number(due) < 1 || Number(due) > PAYMENT_DUE_DAYS_MAX)) errors.reg_due = t.invalid;
  if (r.custom_fields.some((f) => !f.label_cs.trim() || (f.type === 'select' && !f.optionsText.split('\n').some((o) => o.trim())))) errors.reg_fields = t.fields;
  return errors;
}

/** Pole pro API (schema.ts). Volat až po validateRegForm. */
export function regFields(r: RegForm) {
  return {
    registration_enabled: r.registration_enabled,
    registration_opens_at: r.registration_opens_at,
    registration_closes_at: r.registration_closes_at,
    price_czk: parsePrice(r.price_czk || '0') ?? 0,
    price_member_czk: r.price_member_czk.trim() ? parsePrice(r.price_member_czk) : null,
    payment_iban: r.payment_iban.replace(/\s+/g, '').toUpperCase() || null,
    payment_vs_prefix: r.payment_vs_prefix.trim() || null,
    waitlist_enabled: r.waitlist_enabled,
    registration_retention_days: Number(r.retention_days),
    reminders_enabled: r.reminders_enabled,
    payment_due_days: r.payment_due_days.trim() ? Number(r.payment_due_days) : null,
    custom_fields: r.custom_fields.map((f) => ({
      id: f.id,
      label_cs: f.label_cs.trim(),
      label_en: f.label_en.trim(),
      type: f.type,
      required: f.required,
      options:
        f.type === 'select'
          ? f.optionsText
              .split('\n')
              .map((o) => o.trim().slice(0, L.option))
              .filter(Boolean)
              .slice(0, L.options)
          : [],
    })),
  };
}

export function RegistrationSettings({ value, onChange, disabled, errors }: { value: RegForm; onChange: (next: RegForm) => void; disabled: boolean; errors: Record<string, string> }) {
  const dict = useDictionary();
  const t = dict.admin.registrations;
  const set = <K extends keyof RegForm>(key: K, v: RegForm[K]) => onChange({ ...value, [key]: v });
  const setField = (i: number, patch: Partial<RegForm['custom_fields'][number]>) => set('custom_fields', value.custom_fields.map((f, j) => (j === i ? { ...f, ...patch } : f)));

  return (
    <EditorCard title={t.settingsTitle} hint={t.settingsHint}>
      <CheckboxField label={t.enabled} checked={value.registration_enabled} onChange={(v) => set('registration_enabled', v)} disabled={disabled} />
      <div className="grid gap-5 md:grid-cols-2">
        <DateTimeField label={t.opensAt} value={value.registration_opens_at} onChange={(v) => set('registration_opens_at', v)} disabled={disabled} />
        <div>
          <DateTimeField label={t.closesAt} value={value.registration_closes_at} onChange={(v) => set('registration_closes_at', v)} disabled={disabled} hint={t.closesHint} />
          {errors.reg_dates ? <p className="mt-2 text-xs font-bold text-red-600 dark:text-red-400">{errors.reg_dates}</p> : null}
        </div>
      </div>
      <div className="grid gap-5 md:grid-cols-2">
        <FormField label={t.price} inputMode="decimal" value={value.price_czk} onChange={(e) => set('price_czk', e.target.value)} disabled={disabled} hint={t.priceHint} error={errors.reg_price} />
        <FormField label={t.memberPrice} inputMode="decimal" value={value.price_member_czk} onChange={(e) => set('price_member_czk', e.target.value)} disabled={disabled} hint={t.memberPriceHint} error={errors.reg_member} />
      </div>
      <div className="grid gap-5 md:grid-cols-[2fr_1fr]">
        <FormField label={t.iban} value={value.payment_iban} onChange={(e) => set('payment_iban', e.target.value.toUpperCase())} maxLength={42} disabled={disabled} hint={t.ibanHint} error={errors.reg_iban} className="font-mono" />
        <FormField label={t.vsPrefix} inputMode="numeric" value={value.payment_vs_prefix} onChange={(e) => set('payment_vs_prefix', e.target.value.replace(/\D/g, '').slice(0, 4))} disabled={disabled} hint={t.vsPrefixHint} error={errors.reg_vs} />
      </div>
      <div className="grid gap-5 md:grid-cols-2">
        <CheckboxField label={t.waitlist} checked={value.waitlist_enabled} onChange={(v) => set('waitlist_enabled', v)} disabled={disabled} />
        <FormField label={t.retention} type="number" min={L.retentionMin} max={L.retentionMax} value={value.retention_days} onChange={(e) => set('retention_days', e.target.value)} disabled={disabled} hint={t.retentionHint} error={errors.reg_retention} />
      </div>
      <div className="grid gap-5 md:grid-cols-2">
        <div>
          <CheckboxField label={t.reminders} checked={value.reminders_enabled} onChange={(v) => set('reminders_enabled', v)} disabled={disabled} />
          <p className="mt-1 text-xs font-medium text-stone-600 dark:text-stone-300">{t.remindersHint}</p>
        </div>
        <FormField
          label={t.paymentDue}
          type="number"
          min={1}
          max={PAYMENT_DUE_DAYS_MAX}
          value={value.payment_due_days}
          onChange={(e) => set('payment_due_days', e.target.value.replace(/\D/g, '').slice(0, 2))}
          disabled={disabled}
          hint={t.paymentDueHint}
          error={errors.reg_due}
        />
      </div>

      <fieldset className="space-y-4 rounded-2xl border-2 border-black p-5 dark:border-white">
        <legend className="px-2 text-xs font-black uppercase tracking-[0.12em] text-black dark:text-white">{t.fieldsTitle}</legend>
        <p className="text-xs font-medium text-stone-600 dark:text-stone-300">{t.fieldsHint}</p>
        {value.custom_fields.length === 0 ? <p className="text-sm font-medium text-stone-500 dark:text-stone-400">{t.fieldsEmpty}</p> : null}
        {value.custom_fields.map((f, i) => (
          <div key={f.id} className="space-y-3 rounded-xl border-2 border-dashed border-black/40 p-4 dark:border-white/40">
            <div className="grid gap-3 md:grid-cols-2">
              <FormField label={`${t.fieldLabel} (CZ)`} value={f.label_cs} maxLength={L.label} disabled={disabled} onChange={(e) => setField(i, { label_cs: e.target.value })} />
              <FormField label={`${t.fieldLabel} (EN)`} value={f.label_en} maxLength={L.label} disabled={disabled} onChange={(e) => setField(i, { label_en: e.target.value })} />
            </div>
            <div className="grid gap-3 md:grid-cols-[14rem_1fr] md:items-end">
              <SelectField<CustomFieldType>
                label={t.fieldType}
                value={f.type}
                disabled={disabled}
                onChange={(v) => setField(i, { type: v })}
                options={CUSTOM_FIELD_TYPES.map((v) => ({ value: v, label: dict.taxonomy.customFieldTypes[v] }))}
              />
              <CheckboxField label={t.fieldRequired} checked={f.required} disabled={disabled} onChange={(v) => setField(i, { required: v })} />
            </div>
            {f.type === 'select' ? (
              <div>
                <label className={labelClass} htmlFor={`opts-${f.id}`}>
                  {t.fieldOptions}
                </label>
                <textarea id={`opts-${f.id}`} rows={3} value={f.optionsText} disabled={disabled} onChange={(e) => setField(i, { optionsText: e.target.value })} className={inputClass} />
              </div>
            ) : null}
            {!disabled ? (
              <div className="flex flex-wrap gap-2">
                {i > 0 ? (
                  <button
                    type="button"
                    className={smallButtonClass}
                    onClick={() => {
                      const next = [...value.custom_fields];
                      [next[i - 1], next[i]] = [next[i], next[i - 1]];
                      set('custom_fields', next);
                    }}
                  >
                    <ArrowUp size={14} aria-hidden="true" />
                    {t.moveUp}
                  </button>
                ) : null}
                <button type="button" className={dangerButtonClass} onClick={() => set('custom_fields', value.custom_fields.filter((_, j) => j !== i))}>
                  <Trash2 size={14} aria-hidden="true" />
                  {dict.admin.editor.remove}
                </button>
              </div>
            ) : null}
          </div>
        ))}
        {errors.reg_fields ? <p className="text-xs font-bold text-red-600 dark:text-red-400">{errors.reg_fields}</p> : null}
        {!disabled && value.custom_fields.length < L.fields ? (
          <button
            type="button"
            className={smallButtonClass}
            onClick={() => set('custom_fields', [...value.custom_fields, { id: newItemId(), label_cs: '', label_en: '', type: 'text', required: false, options: [], optionsText: '' }])}
          >
            <Plus size={14} aria-hidden="true" />
            {t.addField}
          </button>
        ) : null}
      </fieldset>
    </EditorCard>
  );
}

// ---------------------------------------------------------------------------
// Účastníci akce (EVT-005/013/028, FIN-018/030, SEC-028)
// ---------------------------------------------------------------------------
type RegEvent = { id: string; slug: string; capacity: number | null; registration_enabled: boolean; custom_fields: CustomField[]; price_member_czk: number | null };
type ListResponse = { event: RegEvent; items: AdminRegistration[]; counts: RegistrationCounts; canEdit: boolean };
type RowAction = 'mark_paid' | 'mark_refunded' | 'cancel' | 'promote' | 'undo_check_in';

export const registrationsKey = (eventId: string) => ['admin', 'events', 'registrations', eventId] as const;

const STATUS_TONE: Record<RegistrationStatus, 'neutral' | 'green' | 'amber' | 'red'> = {
  confirmed: 'green',
  pending_payment: 'amber',
  waitlist: 'neutral',
  cancelled: 'red',
};

export function ParticipantsSection({ eventId }: { eventId: string }) {
  const dict = useDictionary();
  const lang = useLang();
  const t = dict.admin.registrations;
  const errorMessage = useAdminErrorMessage();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<'active' | 'all' | RegistrationStatus>('active');
  const [search, setSearch] = useState('');
  const [exporting, setExporting] = useState(false);
  const query = useQuery({ queryKey: registrationsKey(eventId), queryFn: () => authFetch<ListResponse>(`/api/admin/events/${eventId}/registrations`) });

  const mutation = useMutation({
    mutationFn: ({ id, action }: { id: string; action: RowAction }) =>
      authFetch<{ promoted: number }>(`/api/admin/events/${eventId}/registrations/${id}`, { method: 'PATCH', body: JSON.stringify({ action }) }),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: registrationsKey(eventId) });
      showToast(res.promoted ? fmt(t.promotedCount, { count: res.promoted }) : t.done, 'success');
    },
    onError: (error) => showToast(errorMessage(error), 'error'),
  });

  const items = query.data?.items;
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (items ?? []).filter((r) => {
      if (status === 'active' ? r.status === 'cancelled' : status !== 'all' && r.status !== status) return false;
      return !q || `${r.full_name} ${r.email} ${r.variable_symbol ?? ''} ${r.phone ?? ''}`.toLowerCase().includes(q);
    });
  }, [items, status, search]);

  if (query.isPending) return <Loading />;
  if (query.isError) return <LoadError message={errorMessage(query.error)} onRetry={() => void query.refetch()} />;
  const { event, counts, canEdit } = query.data;

  const exportCsv = async () => {
    setExporting(true);
    try {
      const { data } = await getSupabase().auth.getSession();
      const params = status !== 'active' && status !== 'all' ? `?status=${status}` : '';
      const res = await fetch(`/api/admin/events/${eventId}/registrations/export${params}`, {
        headers: data.session?.access_token ? { Authorization: `Bearer ${data.session.access_token}` } : {},
        cache: 'no-store',
      });
      if (!res.ok) throw new Error(String(res.status));
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') || '')?.[1] ?? `ucastnici-${event.slug}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      showToast(dict.admin.errors.server_error, 'error');
    } finally {
      setExporting(false);
    }
  };

  const run = (id: string, action: RowAction, confirmText?: string) => {
    if (confirmText && !window.confirm(confirmText)) return;
    mutation.mutate({ id, action });
  };

  const stat = (label: string, value: string | number) => (
    <div className="rounded-2xl border-2 border-black p-4 dark:border-white">
      <p className="text-[11px] font-black uppercase tracking-[0.12em] text-stone-600 dark:text-stone-400">{label}</p>
      <p className="mt-1 text-2xl font-extrabold text-black dark:text-white">{value}</p>
    </div>
  );

  return (
    <EditorCard
      title={t.participantsTitle}
      hint={t.participantsHint}
      actions={
        <div className="flex flex-wrap gap-2">
          <Link href={`/${lang}/admin/check-in/${eventId}`} className={smallButtonClass}>
            <QrCode size={14} aria-hidden="true" />
            {t.checkIn}
          </Link>
          {canEdit ? (
            <button type="button" className={smallButtonClass} disabled={exporting} onClick={() => void exportCsv()}>
              <Download size={14} aria-hidden="true" />
              {t.export}
            </button>
          ) : null}
        </div>
      }
    >
      {!event.registration_enabled ? <Notice tone="info">{t.disabledNotice}</Notice> : null}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        {stat(t.countConfirmed, counts.confirmed)}
        {stat(t.countPending, counts.pending_payment)}
        {stat(t.countWaitlist, counts.waitlist)}
        {stat(t.countCheckedIn, `${counts.checked_in} / ${counts.confirmed}`)}
        {stat(t.countCapacity, event.capacity ? `${counts.confirmed + counts.pending_payment} / ${event.capacity}` : '∞')}
      </div>

      <div className="grid gap-3 md:grid-cols-[16rem_1fr]">
        <SelectField<'active' | 'all' | RegistrationStatus>
          label={t.filterStatus}
          value={status}
          onChange={setStatus}
          options={[
            { value: 'active', label: t.filterAll },
            { value: 'all', label: t.filterEverything },
            ...REGISTRATION_STATUSES.map((s) => ({ value: s, label: dict.taxonomy.registrationStatuses[s] })),
          ]}
        />
        <FormField label={t.search} type="search" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>

      {filtered.length === 0 ? (
        <p className="text-sm font-medium text-stone-500 dark:text-stone-400">{t.empty}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[52rem] text-left text-sm">
            <thead>
              <tr className="border-b-2 border-black text-[11px] font-black uppercase tracking-[0.12em] text-stone-600 dark:border-white dark:text-stone-300">
                <th scope="col" className="py-2 pr-4">{t.colName}</th>
                <th scope="col" className="py-2 pr-4">{t.colStatus}</th>
                <th scope="col" className="py-2 pr-4">{t.colPayment}</th>
                <th scope="col" className="py-2 pr-4">{t.colCheckIn}</th>
                <th scope="col" className="py-2">{t.colActions}</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((r) => {
                const answers = describeAnswers(event.custom_fields, r.custom_answers ?? {}, lang, dict.eventsPage.registration.yes, dict.eventsPage.registration.no);
                const busy = mutation.isPending || !!r.anonymized_at;
                return (
                  <tr key={r.id} className="border-b border-stone-200 align-top last:border-0 dark:border-stone-800">
                    <td className="py-3 pr-4">
                      <p className="font-bold text-black dark:text-white">{r.full_name}</p>
                      <p className="text-xs text-stone-600 dark:text-stone-400">
                        {r.email}
                        {r.phone ? ` · ${r.phone}` : ''}
                      </p>
                      <p className="text-xs text-stone-500 dark:text-stone-400">
                        {fmt(t.registeredAt, { date: formatDateTime(r.created_at, lang) })}
                        {r.variable_symbol ? ` · VS ${r.variable_symbol}` : ''}
                      </p>
                      {answers.length ? (
                        <details className="mt-1 text-xs text-stone-700 dark:text-stone-300">
                          <summary className="cursor-pointer font-bold">{t.answers}</summary>
                          <ul className="mt-1 space-y-0.5">
                            {answers.map((a) => (
                              <li key={a.label}>
                                <span className="font-bold">{a.label}:</span> {a.value}
                              </li>
                            ))}
                          </ul>
                        </details>
                      ) : null}
                    </td>
                    <td className="py-3 pr-4">
                      <div className="flex flex-wrap gap-1">
                        <StatusPill tone={STATUS_TONE[r.status]}>{dict.taxonomy.registrationStatuses[r.status]}</StatusPill>
                        {r.promoted_at ? <StatusPill>{t.promotedBadge}</StatusPill> : null}
                        {r.anonymized_at ? <StatusPill>{t.anonymized}</StatusPill> : null}
                      </div>
                    </td>
                    <td className="py-3 pr-4 text-stone-700 dark:text-stone-300">
                      {dict.taxonomy.paymentStatuses[r.payment_status]}
                      {Number(r.amount_czk) > 0 ? <span className="block text-xs">{formatCzk(Number(r.amount_czk), lang)}</span> : null}
                    </td>
                    <td className="whitespace-nowrap py-3 pr-4 text-stone-700 dark:text-stone-300">{r.checked_in_at ? formatDateTime(r.checked_in_at, lang) : '–'}</td>
                    <td className="py-3">
                      {canEdit && !r.anonymized_at ? (
                        <div className="flex flex-wrap gap-1.5">
                          {r.status === 'pending_payment' && r.payment_status === 'unpaid' ? (
                            <button type="button" className={smallButtonClass} disabled={busy} onClick={() => run(r.id, 'mark_paid', t.confirmPaid)}>
                              <CheckCircle2 size={14} aria-hidden="true" />
                              {t.markPaid}
                            </button>
                          ) : null}
                          {r.payment_status === 'paid' ? (
                            <button type="button" className={dangerButtonClass} disabled={busy} onClick={() => run(r.id, 'mark_refunded', t.confirmRefunded)}>
                              <RotateCcw size={14} aria-hidden="true" />
                              {t.markRefunded}
                            </button>
                          ) : null}
                          {r.status === 'waitlist' ? (
                            <button type="button" className={smallButtonClass} disabled={busy} onClick={() => run(r.id, 'promote', t.confirmPromote)}>
                              <ArrowUp size={14} aria-hidden="true" />
                              {t.promote}
                            </button>
                          ) : null}
                          {r.checked_in_at ? (
                            <button type="button" className={smallButtonClass} disabled={busy} onClick={() => run(r.id, 'undo_check_in')}>
                              <Undo2 size={14} aria-hidden="true" />
                              {t.undoCheckIn}
                            </button>
                          ) : null}
                          {r.status !== 'cancelled' && !r.checked_in_at && r.payment_status !== 'paid' ? (
                            <button type="button" className={dangerButtonClass} disabled={busy} onClick={() => run(r.id, 'cancel', t.confirmCancel)}>
                              <Ban size={14} aria-hidden="true" />
                              {t.cancel}
                            </button>
                          ) : null}
                        </div>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {canEdit ? <AddParticipant eventId={eventId} hasMemberPrice={event.price_member_czk !== null} /> : null}
      {canEdit ? <NoticeComposer eventId={eventId} /> : null}
    </EditorCard>
  );
}

function AddParticipant({ eventId, hasMemberPrice }: { eventId: string; hasMemberPrice: boolean }) {
  const dict = useDictionary();
  const t = dict.admin.registrations;
  const r = dict.eventsPage.registration;
  const errorMessage = useAdminErrorMessage();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [member, setMember] = useState(false);
  const [sendEmail, setSendEmail] = useState(true);
  const valid = name.trim().length >= L.nameMin && EMAIL_RE.test(email.trim()) && (!phone.trim() || PHONE_RE.test(phone.trim()));
  const mutation = useMutation({
    mutationFn: () =>
      authFetch(`/api/admin/events/${eventId}/registrations`, {
        method: 'POST',
        body: JSON.stringify({ full_name: name.trim(), email: email.trim(), phone: phone.trim(), member_price: member, send_email: sendEmail }),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: registrationsKey(eventId) });
      showToast(t.added, 'success');
      setName('');
      setEmail('');
      setPhone('');
    },
    onError: (error) => showToast(errorMessage(error), 'error'),
  });

  return (
    <div className="space-y-4 rounded-2xl border-2 border-dashed border-black/40 p-4 dark:border-white/40">
      <p className="flex items-center gap-2 text-xs font-black uppercase tracking-[0.12em] text-black dark:text-white">
        <UserPlus size={14} aria-hidden="true" />
        {t.addTitle}
      </p>
      <p className="text-xs font-medium text-stone-600 dark:text-stone-300">{t.addHint}</p>
      <div className="grid gap-3 md:grid-cols-3">
        <FormField label={r.fullName} value={name} maxLength={L.name} onChange={(e) => setName(e.target.value)} />
        <FormField label={r.email} type="email" value={email} maxLength={L.email} onChange={(e) => setEmail(e.target.value)} />
        <FormField label={r.phone} type="tel" value={phone} maxLength={L.phone} onChange={(e) => setPhone(e.target.value)} />
      </div>
      <div className="flex flex-wrap gap-6">
        {hasMemberPrice ? <CheckboxField label={t.addMemberPrice} checked={member} onChange={setMember} /> : null}
        <CheckboxField label={t.addSendEmail} checked={sendEmail} onChange={setSendEmail} />
      </div>
      <button type="button" className={smallButtonClass} disabled={!valid || mutation.isPending} onClick={() => mutation.mutate()}>
        <Plus size={14} aria-hidden="true" />
        {t.add}
      </button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Hromadná zpráva účastníkům (EVT-029) a oznámení o přesunu / zrušení akce (EVT-049)
// ---------------------------------------------------------------------------
type NoticeKind = 'custom' | 'changed' | 'cancelled';
const NOTICE_KINDS: NoticeKind[] = ['custom', 'changed', 'cancelled'];

function NoticeComposer({ eventId }: { eventId: string }) {
  const dict = useDictionary();
  const t = dict.admin.registrations;
  const errorMessage = useAdminErrorMessage();
  const { showToast } = useToast();
  const [kind, setKind] = useState<NoticeKind>('custom');
  const [audience, setAudience] = useState<EventNoticeAudience>('all');
  const [subjectCs, setSubjectCs] = useState('');
  const [subjectEn, setSubjectEn] = useState('');
  const [bodyCs, setBodyCs] = useState('');
  const [bodyEn, setBodyEn] = useState('');
  const valid = kind !== 'custom' || (subjectCs.trim().length > 0 && bodyCs.trim().length > 0);
  const mutation = useMutation({
    mutationFn: () =>
      authFetch<{ recipients: number; sent: number }>(`/api/admin/events/${eventId}/notify`, {
        method: 'POST',
        body: JSON.stringify({ kind, audience, subject_cs: subjectCs.trim(), subject_en: subjectEn.trim(), body_cs: bodyCs.trim(), body_en: bodyEn.trim() }),
      }),
    onSuccess: (res) => {
      showToast(fmt(t.noticeSent, { sent: res.sent, total: res.recipients }), 'success');
      setSubjectCs('');
      setSubjectEn('');
      setBodyCs('');
      setBodyEn('');
    },
    onError: (error) => showToast(errorMessage(error), 'error'),
  });

  return (
    <div className="space-y-4 rounded-2xl border-2 border-dashed border-black/40 p-4 dark:border-white/40">
      <p className="flex items-center gap-2 text-xs font-black uppercase tracking-[0.12em] text-black dark:text-white">
        <Mail size={14} aria-hidden="true" />
        {t.noticeTitle}
      </p>
      <p className="text-xs font-medium text-stone-600 dark:text-stone-300">{t.noticeHint}</p>
      <div className="grid gap-3 md:grid-cols-2">
        <SelectField<NoticeKind> label={t.noticeKind} value={kind} onChange={setKind} options={NOTICE_KINDS.map((k) => ({ value: k, label: t.noticeKinds[k] }))} />
        <SelectField<EventNoticeAudience> label={t.noticeAudience} value={audience} onChange={setAudience} options={EVENT_NOTICE_AUDIENCES.map((a) => ({ value: a, label: t.noticeAudiences[a] }))} />
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <FormField label={`${t.noticeSubject} (CZ)`} value={subjectCs} maxLength={EVENT_NOTICE_LIMITS.subject} onChange={(e) => setSubjectCs(e.target.value)} hint={kind === 'custom' ? undefined : t.noticeSubjectHint} />
        <FormField label={`${t.noticeSubject} (EN)`} value={subjectEn} maxLength={EVENT_NOTICE_LIMITS.subject} onChange={(e) => setSubjectEn(e.target.value)} />
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <div>
          <label className={labelClass} htmlFor={`notice-cs-${eventId}`}>
            {t.noticeBody} (CZ)
          </label>
          <textarea id={`notice-cs-${eventId}`} rows={5} maxLength={EVENT_NOTICE_LIMITS.body} value={bodyCs} onChange={(e) => setBodyCs(e.target.value)} className={inputClass} />
        </div>
        <div>
          <label className={labelClass} htmlFor={`notice-en-${eventId}`}>
            {t.noticeBody} (EN)
          </label>
          <textarea id={`notice-en-${eventId}`} rows={5} maxLength={EVENT_NOTICE_LIMITS.body} value={bodyEn} onChange={(e) => setBodyEn(e.target.value)} className={inputClass} />
        </div>
      </div>
      <button
        type="button"
        className={smallButtonClass}
        disabled={!valid || mutation.isPending}
        onClick={() => {
          if (window.confirm(t.noticeConfirm)) mutation.mutate();
        }}
      >
        <Mail size={14} aria-hidden="true" />
        {mutation.isPending ? t.noticeSending : t.noticeSend}
      </button>
    </div>
  );
}
