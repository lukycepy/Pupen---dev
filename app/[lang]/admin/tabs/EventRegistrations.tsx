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
  DOMAIN_RE,
  EVENT_NOTICE_LIMITS,
  GUESTS_MAX,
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
  type RegistrationRules,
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
  /** Pravidla registrace (migrace 019), vše prázdné = vypnuto. */
  early_hours: string;
  email_domains: string;
  max_guests: string;
  team_min: string;
  team_max: string;
  photo_consent: boolean;
  require_code: boolean;
  confirm_hours: string;
  refund_full_hours: string;
  refund_partial_hours: string;
  refund_partial_percent: string;
  online: boolean;
  online_url: string;
  /** EVT-056: předpověď počasí u venkovní akce; EVT-031: dotazník 24 h po akci. */
  outdoor: boolean;
  feedback_enabled: boolean;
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
  registration_rules?: RegistrationRules;
  online_url?: string | null;
  outdoor?: boolean;
  feedback_enabled?: boolean;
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
    early_hours: e?.registration_rules?.early_access_hours ? String(e.registration_rules.early_access_hours) : '',
    email_domains: (e?.registration_rules?.email_domains ?? []).join(', '),
    max_guests: e?.registration_rules?.max_guests && !e.registration_rules.team ? String(e.registration_rules.max_guests) : '',
    team_min: e?.registration_rules?.team ? String(e.registration_rules.team.min) : '',
    team_max: e?.registration_rules?.team ? String(e.registration_rules.team.max) : '',
    photo_consent: e?.registration_rules?.require_photo_consent ?? false,
    require_code: e?.registration_rules?.require_code ?? false,
    confirm_hours: e?.registration_rules?.confirm_hours ? String(e.registration_rules.confirm_hours) : '',
    refund_full_hours: e?.registration_rules?.refund?.full_hours !== undefined ? String(e.registration_rules.refund.full_hours) : '',
    refund_partial_hours: e?.registration_rules?.refund?.partial_hours !== undefined ? String(e.registration_rules.refund.partial_hours) : '',
    refund_partial_percent: e?.registration_rules?.refund?.partial_percent ? String(e.registration_rules.refund.partial_percent) : '',
    online: e?.registration_rules?.online ?? false,
    online_url: e?.online_url ?? '',
    outdoor: e?.outdoor ?? false,
    feedback_enabled: e?.feedback_enabled ?? false,
  };
}

/** Seznam domén oddělený čárkou / mezerou; null = neplatná doména. */
function parseDomains(text: string): string[] | null {
  const list = text.split(/[\s,;]+/).map((d) => d.trim().toLowerCase().replace(/^@/, '')).filter(Boolean);
  return list.every((d) => DOMAIN_RE.test(d)) && list.length <= 20 ? Array.from(new Set(list)) : null;
}

function buildRules(r: RegForm): RegistrationRules {
  const rules: RegistrationRules = {};
  if (r.early_hours.trim()) rules.early_access_hours = Number(r.early_hours);
  const domains = parseDomains(r.email_domains) ?? [];
  if (domains.length) rules.email_domains = domains;
  if (r.max_guests.trim()) rules.max_guests = Number(r.max_guests);
  if (r.team_max.trim()) {
    rules.team = { min: Number(r.team_min.trim() || 2), max: Number(r.team_max) };
    rules.max_guests = rules.team.max - 1;
  }
  if (r.photo_consent) rules.require_photo_consent = true;
  if (r.require_code) rules.require_code = true;
  if (r.confirm_hours.trim()) rules.confirm_hours = Number(r.confirm_hours);
  const refund: NonNullable<RegistrationRules['refund']> = {};
  if (r.refund_full_hours.trim()) refund.full_hours = Number(r.refund_full_hours);
  if (r.refund_partial_hours.trim() && r.refund_partial_percent.trim()) {
    refund.partial_hours = Number(r.refund_partial_hours);
    refund.partial_percent = Number(r.refund_partial_percent);
  }
  if (Object.keys(refund).length) rules.refund = refund;
  if (r.online) rules.online = true;
  return rules;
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
  const intIn = (v: string, min: number, max: number) => /^\d+$/.test(v.trim()) && Number(v) >= min && Number(v) <= max;
  if (r.early_hours.trim() && !intIn(r.early_hours, 1, 720)) errors.reg_early = t.invalid;
  if (r.max_guests.trim() && !intIn(r.max_guests, 1, GUESTS_MAX)) errors.reg_guests = t.invalid;
  if ((r.team_min.trim() || r.team_max.trim()) && !(intIn(r.team_max, 2, GUESTS_MAX + 1) && (!r.team_min.trim() || intIn(r.team_min, 2, Number(r.team_max))))) errors.reg_team = t.invalid;
  if (r.confirm_hours.trim() && !intIn(r.confirm_hours, 1, 720)) errors.reg_confirm = t.invalid;
  const domains = parseDomains(r.email_domains);
  if (domains === null) errors.reg_domains = t.invalid;
  const rf = [r.refund_full_hours, r.refund_partial_hours, r.refund_partial_percent];
  if (rf[0].trim() && !intIn(rf[0], 0, 8760)) errors.reg_refund = t.invalid;
  if (rf[1].trim() || rf[2].trim()) {
    if (!intIn(rf[1], 0, 8760) || !intIn(rf[2], 1, 99)) errors.reg_refund = t.invalid;
  }
  if (r.online_url.trim() && !/^https:\/\/[^\s]{4,500}$/.test(r.online_url.trim())) errors.reg_online = t.invalid;
  if (r.online && !r.online_url.trim()) errors.reg_online = t.invalid;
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
    registration_rules: buildRules(r),
    online_url: r.online_url.trim() || null,
    outdoor: r.outdoor,
    feedback_enabled: r.feedback_enabled,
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
        <legend className="px-2 text-xs font-black uppercase tracking-[0.12em] text-black dark:text-white">{t.rulesTitle}</legend>
        <p className="text-xs font-medium text-stone-600 dark:text-stone-300">{t.rulesHint}</p>
        <div className="grid gap-5 md:grid-cols-2">
          <FormField label={t.earlyAccess} type="number" min={1} max={720} value={value.early_hours} onChange={(e) => set('early_hours', e.target.value)} disabled={disabled} hint={t.earlyAccessHint} error={errors.reg_early} />
          <FormField label={t.maxGuests} type="number" min={1} max={GUESTS_MAX} value={value.max_guests} onChange={(e) => set('max_guests', e.target.value)} disabled={disabled} hint={t.maxGuestsHint} error={errors.reg_guests} />
          <FormField label={t.teamMin} type="number" min={2} max={GUESTS_MAX + 1} value={value.team_min} onChange={(e) => set('team_min', e.target.value)} disabled={disabled} />
          <FormField label={t.teamMax} type="number" min={2} max={GUESTS_MAX + 1} value={value.team_max} onChange={(e) => set('team_max', e.target.value)} disabled={disabled} hint={t.teamHint} error={errors.reg_team} />
          <FormField label={t.confirmHours} type="number" min={1} max={720} value={value.confirm_hours} onChange={(e) => set('confirm_hours', e.target.value)} disabled={disabled} hint={t.confirmHoursHint} error={errors.reg_confirm} />
          <FormField label={t.emailDomains} value={value.email_domains} onChange={(e) => set('email_domains', e.target.value)} disabled={disabled} hint={t.emailDomainsHint} error={errors.reg_domains} />
        </div>
        <div className="grid gap-5 md:grid-cols-3">
          <FormField label={t.refundFull} type="number" min={0} value={value.refund_full_hours} onChange={(e) => set('refund_full_hours', e.target.value)} disabled={disabled} hint={t.refundHint} error={errors.reg_refund} />
          <FormField label={t.refundPartial} type="number" min={0} value={value.refund_partial_hours} onChange={(e) => set('refund_partial_hours', e.target.value)} disabled={disabled} />
          <FormField label={t.refundPercent} type="number" min={1} max={99} value={value.refund_partial_percent} onChange={(e) => set('refund_partial_percent', e.target.value)} disabled={disabled} />
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          <CheckboxField label={t.photoConsent} checked={value.photo_consent} onChange={(v) => set('photo_consent', v)} disabled={disabled} />
          <CheckboxField label={t.requireCode} checked={value.require_code} onChange={(v) => set('require_code', v)} disabled={disabled} />
          <CheckboxField label={t.online} checked={value.online} onChange={(v) => set('online', v)} disabled={disabled} />
          <div>
            <CheckboxField label={t.outdoor} checked={value.outdoor} onChange={(v) => set('outdoor', v)} disabled={disabled} />
            <p className="mt-1 text-xs font-medium text-stone-600 dark:text-stone-300">{t.outdoorHint}</p>
          </div>
          <div>
            <CheckboxField label={t.feedbackEnabled} checked={value.feedback_enabled} onChange={(v) => set('feedback_enabled', v)} disabled={disabled} />
            <p className="mt-1 text-xs font-medium text-stone-600 dark:text-stone-300">{t.feedbackHint}</p>
          </div>
        </div>
        <FormField label={t.onlineUrl} value={value.online_url} onChange={(e) => set('online_url', e.target.value)} disabled={disabled} hint={t.onlineUrlHint} error={errors.reg_online} />
      </fieldset>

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
        {stat(t.countCapacity, event.capacity ? `${counts.seats} / ${event.capacity}` : '∞')}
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
                      {r.team_name ? <p className="text-xs font-black text-green-700 dark:text-green-400">{r.team_name}</p> : null}
                      {r.seats > 1 ? <p className="text-xs font-bold text-stone-700 dark:text-stone-300">{fmt(t.seatsInfo, { count: r.seats })}{r.guest_names ? `: ${r.guest_names}` : ''}</p> : null}
                      {r.photo_consent !== null ? <p className="text-xs text-stone-500 dark:text-stone-400">{r.photo_consent ? t.photoYes : t.photoNo}</p> : null}
                      {Number(r.discount_czk) > 0 ? <p className="text-xs text-stone-500 dark:text-stone-400">{fmt(t.discountInfo, { amount: formatCzk(Number(r.discount_czk), lang) })}</p> : null}
                      {r.confirm_by && !r.confirmed_at && r.status !== 'cancelled' ? <p className="text-xs font-bold text-amber-700 dark:text-amber-400">{fmt(t.confirmByInfo, { date: formatDateTime(r.confirm_by, lang) })}</p> : null}
                      {r.status === 'cancelled' && r.refund_due_czk !== null && r.payment_status === 'paid' ? <p className="text-xs font-bold text-red-700 dark:text-red-400">{fmt(t.refundDueInfo, { amount: formatCzk(Number(r.refund_due_czk), lang) })}</p> : null}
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
                          {r.payment_status === 'paid' && (r.status !== 'cancelled' || (r.refund_due_czk ?? 1) > 0) ? (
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

      {canEdit ? <EventCodes eventId={eventId} /> : null}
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

// ---------------------------------------------------------------------------
// Slevové a zvací kódy (EVT-019)
// ---------------------------------------------------------------------------
type CodeItem = { id: string; code: string; kind: 'percent' | 'fixed' | 'free'; value: number; max_uses: number | null; expires_at: string | null; note: string; is_active: boolean; used: number };
const CODE_KINDS = ['percent', 'fixed', 'free'] as const;

function EventCodes({ eventId }: { eventId: string }) {
  const dict = useDictionary();
  const lang = useLang();
  const t = dict.admin.registrations;
  const errorMessage = useAdminErrorMessage();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const key = ['admin', 'event-codes', eventId];
  const query = useQuery({ queryKey: key, queryFn: () => authFetch<{ items: CodeItem[] }>(`/api/admin/events/${eventId}/codes`) });
  const [code, setCode] = useState('');
  const [kind, setKind] = useState<(typeof CODE_KINDS)[number]>('percent');
  const [value, setValue] = useState('10');
  const [maxUses, setMaxUses] = useState('');
  const [note, setNote] = useState('');
  const num = Number(value.replace(',', '.'));
  const valid = kind === 'free' || (Number.isFinite(num) && (kind === 'percent' ? num >= 1 && num <= 100 : num > 0)) ? (!code.trim() || /^[A-Za-z0-9-]{3,32}$/.test(code.trim())) && (!maxUses.trim() || /^[1-9]\d{0,5}$/.test(maxUses.trim())) : false;

  const create = useMutation({
    mutationFn: () =>
      authFetch(`/api/admin/events/${eventId}/codes`, {
        method: 'POST',
        body: JSON.stringify({ ...(code.trim() ? { code: code.trim() } : {}), kind, value: kind === 'free' ? 0 : num, max_uses: maxUses.trim() ? Number(maxUses) : null, note: note.trim() }),
      }),
    onSuccess: () => {
      showToast(t.codeCreated, 'success');
      setCode('');
      setNote('');
      setMaxUses('');
      void queryClient.invalidateQueries({ queryKey: key });
    },
    onError: (error) => showToast(errorMessage(error), 'error'),
  });
  const toggle = useMutation({
    mutationFn: (c: CodeItem) => authFetch(`/api/admin/events/${eventId}/codes/${c.id}`, { method: 'PATCH', body: JSON.stringify({ is_active: !c.is_active }) }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: key }),
    onError: (error) => showToast(errorMessage(error), 'error'),
  });
  const remove = useMutation({
    mutationFn: (c: CodeItem) => authFetch(`/api/admin/events/${eventId}/codes/${c.id}`, { method: 'DELETE' }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: key }),
    onError: (error) => showToast(errorMessage(error), 'error'),
  });
  const label = (c: CodeItem) => (c.kind === 'percent' ? `−${c.value} %` : c.kind === 'fixed' ? `−${formatCzk(c.value, lang)}` : t.codeFree);

  return (
    <div className="space-y-4 rounded-2xl border-2 border-dashed border-black/40 p-4 dark:border-white/40">
      <p className="text-xs font-black uppercase tracking-[0.12em] text-black dark:text-white">{t.codesTitle}</p>
      <p className="text-xs font-medium text-stone-600 dark:text-stone-300">{t.codesHint}</p>
      {query.isPending ? <Loading /> : query.isError ? <LoadError message={errorMessage(query.error)} onRetry={() => void query.refetch()} /> : query.data.items.length === 0 ? (
        <p className="text-sm font-medium text-stone-500 dark:text-stone-400">{t.codesEmpty}</p>
      ) : (
        <ul className="space-y-2">
          {query.data.items.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-3 rounded-xl border-2 border-black p-3 dark:border-white">
              <code className="font-mono text-sm font-extrabold text-black dark:text-white">{c.code}</code>
              <StatusPill tone={c.is_active ? 'green' : 'neutral'}>{c.is_active ? t.codeActive : t.codeInactive}</StatusPill>
              <span className="text-sm font-bold text-black dark:text-white">{label(c)}</span>
              <span className="text-xs text-stone-600 dark:text-stone-400">{fmt(t.codeUses, { used: c.used, max: c.max_uses ?? '∞' })}</span>
              {c.note ? <span className="text-xs text-stone-500 dark:text-stone-400">{c.note}</span> : null}
              <span className="ml-auto flex gap-1.5">
                <button type="button" className={smallButtonClass} disabled={toggle.isPending} onClick={() => toggle.mutate(c)}>
                  {c.is_active ? t.codeDisable : t.codeEnable}
                </button>
                <button type="button" className={dangerButtonClass} disabled={remove.isPending} onClick={() => { if (window.confirm(t.codeConfirmDelete)) remove.mutate(c); }}>
                  <Trash2 size={14} aria-hidden="true" />
                  {dict.admin.editor.remove}
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
      <div className="grid gap-3 md:grid-cols-4">
        <FormField label={t.codeValue} value={code} maxLength={32} onChange={(e) => setCode(e.target.value.toUpperCase())} hint={t.codeAutoHint} className="font-mono" />
        <SelectField<(typeof CODE_KINDS)[number]> label={t.codeKind} value={kind} onChange={setKind} options={CODE_KINDS.map((k) => ({ value: k, label: t.codeKinds[k] }))} />
        {kind !== 'free' ? <FormField label={kind === 'percent' ? t.codePercent : t.codeAmount} inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} /> : <div />}
        <FormField label={t.codeMaxUses} type="number" min={1} value={maxUses} onChange={(e) => setMaxUses(e.target.value)} hint={t.codeMaxUsesHint} />
      </div>
      <FormField label={t.codeNote} value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
      <button type="button" className={smallButtonClass} disabled={!valid || create.isPending} onClick={() => create.mutate()}>
        <Plus size={14} aria-hidden="true" />
        {t.codeAdd}
      </button>
    </div>
  );
}
