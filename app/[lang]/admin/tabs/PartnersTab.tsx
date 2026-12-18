'use client';

import React, { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Download, FileUp, Plus, Save, Search, Trash2 } from 'lucide-react';
import Notice from '@/app/components/ui/Notice';
import { dangerButtonClass, inputClass, labelClass, primaryButtonClass, secondaryButtonClass, smallButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { useToast } from '@/app/context/ToastContext';
import { authFetch } from '@/lib/auth-fetch';
import { todayPrague } from '@/lib/calendar';
import { fmt } from '@/lib/format';
import {
  INTERACTION_KINDS,
  PARTNER_KINDS,
  PARTNER_STAGES,
  PARTNER_TIERS,
  contractExpiring,
  followupDue,
  isValidIco,
  normalizeIco,
  type InteractionKind,
  type PartnerContact,
  type PartnerContract,
  type PartnerInteraction,
  type PartnerKind,
  type PartnerOrg,
  type PartnerPage,
  type PartnerStage,
} from '@/lib/partners';
import type { Assignee } from '@/lib/tasks';
import { useAdminErrorMessage } from '../useAdminErrorMessage';
import { Bilingual, CheckboxField, EditorCard, ImageField, SelectField, StatusPill, TextArea } from './editor';
import { LoadError, Loading } from './shared';

type Section = 'crm' | 'page';
type OrgDraft = Omit<PartnerOrg, 'id' | 'created_at' | 'updated_at'>;

/** Partneři & CRM: interní evidence (ADM-029, ADM-030, ADM-052) a veřejná stránka partnerů (WEB-017, WEB-018). */
export default function PartnersTab({ canEdit }: { canEdit: boolean }) {
  const t = useDictionary().admin.partners;
  const [section, setSection] = useState<Section>('crm');
  const [openId, setOpenId] = useState<string | 'new' | null>(null);
  const pill = (on: boolean) =>
    `inline-flex items-center gap-2 rounded-xl border-2 px-4 py-2 text-[11px] font-black uppercase tracking-[0.1em] transition focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500 ${
      on
        ? 'border-green-600 bg-green-600 text-white dark:border-green-500 dark:bg-green-500 dark:text-black'
        : 'border-black bg-white text-black hover:border-green-600 hover:text-green-700 dark:border-white dark:bg-black dark:text-white dark:hover:border-green-500 dark:hover:text-green-400'
    }`;
  return (
    <div className="space-y-6">
      <div role="group" aria-label={t.sectionsLabel} className="flex flex-wrap gap-2">
        {(['crm', 'page'] as const).map((s) => (
          <button
            key={s}
            type="button"
            aria-pressed={section === s}
            onClick={() => {
              setSection(s);
              setOpenId(null);
            }}
            className={pill(section === s)}
          >
            {t.sections[s]}
          </button>
        ))}
      </div>
      {section === 'page' ? (
        <PageEditor canEdit={canEdit} />
      ) : openId ? (
        <OrgDetail id={openId} canEdit={canEdit} onBack={() => setOpenId(null)} onCreated={setOpenId} />
      ) : (
        <OrgList canEdit={canEdit} onOpen={setOpenId} />
      )}
    </div>
  );
}

function OrgList({ canEdit, onOpen }: { canEdit: boolean; onOpen: (id: string | 'new') => void }) {
  const dict = useDictionary();
  const t = dict.admin.partners;
  const errorMessage = useAdminErrorMessage();
  const [q, setQ] = useState('');
  const [kind, setKind] = useState<PartnerKind | ''>('');
  const [stage, setStage] = useState<PartnerStage | ''>('');
  const query = useQuery({
    queryKey: ['admin', 'partners'],
    queryFn: () => authFetch<{ items: PartnerOrg[]; contracts: Array<{ org_id: string; ends_on: string; renewal_notice_days: number }> }>('/api/admin/partners'),
  });
  if (query.isPending) return <Loading />;
  if (query.isError) return <LoadError message={errorMessage(query.error)} onRetry={() => void query.refetch()} />;
  const today = todayPrague();
  const expiring = new Set(query.data.contracts.filter((c) => contractExpiring(c, today)).map((c) => c.org_id));
  const needle = q.trim().toLowerCase();
  const items = query.data.items.filter((o) => (!kind || o.kind === kind) && (!stage || o.stage === stage) && (!needle || `${o.name} ${o.ico ?? ''}`.toLowerCase().includes(needle)));

  return (
    <EditorCard
      title={t.title}
      hint={t.hint}
      actions={
        canEdit ? (
          <button type="button" className={primaryButtonClass} onClick={() => onOpen('new')}>
            <Plus size={16} aria-hidden="true" />
            {t.add}
          </button>
        ) : null
      }
    >
      <div className="flex flex-wrap gap-2">
        <input type="search" aria-label={t.search} placeholder={t.search} value={q} onChange={(e) => setQ(e.target.value)} className={`${inputClass} w-auto flex-1 py-2`} />
        <select aria-label={t.kind} value={kind} onChange={(e) => setKind(e.target.value as PartnerKind | '')} className={`${inputClass} w-auto py-2`}>
          <option value="">{t.allKinds}</option>
          {PARTNER_KINDS.map((k) => (
            <option key={k} value={k}>
              {t.kinds[k]}
            </option>
          ))}
        </select>
        <select aria-label={t.stage} value={stage} onChange={(e) => setStage(e.target.value as PartnerStage | '')} className={`${inputClass} w-auto py-2`}>
          <option value="">{t.allStages}</option>
          {PARTNER_STAGES.map((s) => (
            <option key={s} value={s}>
              {t.stages[s]}
            </option>
          ))}
        </select>
      </div>
      {items.length ? (
        <ul className="divide-y-2 divide-black/10 dark:divide-white/15">
          {items.map((o) => (
            <li key={o.id}>
              <button type="button" onClick={() => onOpen(o.id)} className="flex w-full flex-wrap items-center justify-between gap-3 py-3 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500">
                <span className="min-w-0">
                  <span className="block font-extrabold text-black dark:text-white">{o.name}</span>
                  <span className="block text-xs font-medium text-stone-500 dark:text-stone-400">
                    {t.kinds[o.kind]} · {t.stages[o.stage]}
                    {o.ico ? ` · IČO ${o.ico}` : ''}
                  </span>
                </span>
                <span className="flex flex-wrap gap-1.5">
                  {followupDue(o, today) ? <StatusPill tone="amber">{fmt(t.followupBadge, { date: o.next_followup_on ?? '' })}</StatusPill> : null}
                  {expiring.has(o.id) ? <StatusPill tone="red">{t.contractBadge}</StatusPill> : null}
                  {o.is_public ? <StatusPill tone="green">{t.publicBadge}</StatusPill> : null}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm font-bold text-stone-500 dark:text-stone-400">{t.empty}</p>
      )}
    </EditorCard>
  );
}

const EMPTY_ORG: OrgDraft = {
  name: '',
  ico: null,
  dic: null,
  address: '',
  website: null,
  kind: 'partner',
  stage: 'lead',
  notes: '',
  owner_id: null,
  next_followup_on: null,
  followup_note: '',
  is_public: false,
  public_tier: 'partner',
  logo_url: null,
  public_url: null,
  public_text_cs: '',
  public_text_en: '',
  public_position: 0,
};

type Detail = { org: PartnerOrg; contacts: PartnerContact[]; interactions: PartnerInteraction[]; contracts: PartnerContract[] };

function OrgDetail({ id, canEdit, onBack, onCreated }: { id: string | 'new'; canEdit: boolean; onBack: () => void; onCreated: (id: string) => void }) {
  const dict = useDictionary();
  const t = dict.admin.partners;
  const errorMessage = useAdminErrorMessage();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const isNew = id === 'new';
  const query = useQuery({ queryKey: ['admin', 'partners', id], queryFn: () => authFetch<Detail>(`/api/admin/partners/${id}`), enabled: !isNew });
  const owners = useQuery({ queryKey: ['admin', 'partners', 'owners'], queryFn: () => authFetch<{ items: Assignee[] }>('/api/admin/partners/owners'), staleTime: 300_000 });
  const [draft, setDraft] = useState<OrgDraft | null>(isNew ? EMPTY_ORG : null);
  const [loadedAt, setLoadedAt] = useState<string | null>(null);
  if (!isNew && query.data && loadedAt !== query.data.org.updated_at) {
    setLoadedAt(query.data.org.updated_at);
    const { id: _id, created_at: _c, updated_at: _u, ...rest } = query.data.org;
    void _id;
    void _c;
    void _u;
    setDraft(rest);
  }
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['admin', 'partners'] });

  const save = useMutation({
    mutationFn: () => {
      const body = JSON.stringify(draft);
      return isNew ? authFetch<{ id: string }>('/api/admin/partners', { method: 'POST', body }) : authFetch<{ id?: string }>(`/api/admin/partners/${id}`, { method: 'PATCH', body });
    },
    onSuccess: (res) => {
      showToast(t.saved, 'success');
      refresh();
      if (isNew && res.id) onCreated(res.id);
    },
    onError: (e) => showToast(errorMessage(e), 'error'),
  });
  const remove = useMutation({
    mutationFn: () => authFetch(`/api/admin/partners/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      showToast(t.deleted, 'success');
      refresh();
      onBack();
    },
    onError: (e) => showToast(errorMessage(e), 'error'),
  });
  const ares = useMutation({
    mutationFn: (ico: string) => authFetch<{ result: { name: string; ico: string; dic: string | null; address: string } }>(`/api/admin/partners/ares?ico=${ico}`),
    onSuccess: ({ result }) => {
      setDraft((d) => (d ? { ...d, name: d.name || result.name, ico: result.ico, dic: result.dic ?? d.dic, address: result.address || d.address } : d));
      showToast(t.aresFilled, 'success');
    },
    onError: (e) => showToast(errorMessage(e), 'error'),
  });

  if (!isNew && query.isPending) return <Loading />;
  if (!isNew && query.isError) return <LoadError message={errorMessage(query.error)} onRetry={() => void query.refetch()} />;
  if (!draft) return <Loading />;
  const set = <K extends keyof OrgDraft>(key: K, value: OrgDraft[K]) => setDraft((d) => (d ? { ...d, [key]: value } : d));
  const nullable = (v: string) => (v.trim() ? v.trim() : null);

  return (
    <div className="space-y-6">
      <button type="button" className={smallButtonClass} onClick={onBack}>
        <ArrowLeft size={14} aria-hidden="true" />
        {t.back}
      </button>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <EditorCard title={isNew ? t.add : draft.name}>
          <fieldset disabled={!canEdit} className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="partner-name" className={labelClass}>
                  {t.name}
                </label>
                <input id="partner-name" required maxLength={200} value={draft.name} onChange={(e) => set('name', e.target.value)} className={inputClass} />
              </div>
              <div>
                <label htmlFor="partner-ico" className={labelClass}>
                  {t.ico}
                </label>
                <div className="flex gap-2">
                  <input id="partner-ico" inputMode="numeric" maxLength={10} value={draft.ico ?? ''} onChange={(e) => set('ico', nullable(e.target.value.replace(/\D/g, '')))} className={`${inputClass} font-mono`} />
                  <button
                    type="button"
                    className={smallButtonClass}
                    disabled={!draft.ico || ares.isPending}
                    title={t.aresHint}
                    onClick={() => {
                      const ico = normalizeIco(draft.ico ?? '');
                      if (!isValidIco(ico)) showToast(t.invalidIco, 'error');
                      else ares.mutate(ico);
                    }}
                  >
                    <Search size={14} aria-hidden="true" />
                    {t.ares}
                  </button>
                </div>
              </div>
              <div>
                <label htmlFor="partner-dic" className={labelClass}>
                  {t.dic}
                </label>
                <input id="partner-dic" maxLength={14} value={draft.dic ?? ''} onChange={(e) => set('dic', nullable(e.target.value.toUpperCase()))} className={`${inputClass} font-mono`} />
              </div>
              <div>
                <label htmlFor="partner-web" className={labelClass}>
                  {t.website}
                </label>
                <input id="partner-web" type="url" maxLength={1000} value={draft.website ?? ''} onChange={(e) => set('website', nullable(e.target.value))} className={inputClass} />
              </div>
            </div>
            <div>
              <label htmlFor="partner-address" className={labelClass}>
                {t.address}
              </label>
              <input id="partner-address" maxLength={400} value={draft.address} onChange={(e) => set('address', e.target.value)} className={inputClass} />
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              <SelectField label={t.kind} value={draft.kind} options={PARTNER_KINDS.map((k) => ({ value: k, label: t.kinds[k] }))} onChange={(v) => set('kind', v)} />
              <SelectField label={t.stage} value={draft.stage} options={PARTNER_STAGES.map((s) => ({ value: s, label: t.stages[s] }))} onChange={(v) => set('stage', v)} />
              <SelectField<string>
                label={t.owner}
                value={draft.owner_id ?? ''}
                options={[{ value: '', label: t.noOwner }, ...(owners.data?.items ?? []).map((o) => ({ value: o.id, label: o.name }))]}
                onChange={(v) => set('owner_id', v || null)}
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-[12rem_minmax(0,1fr)]">
              <div>
                <label htmlFor="partner-followup" className={labelClass}>
                  {t.followup}
                </label>
                <input id="partner-followup" type="date" value={draft.next_followup_on ?? ''} onChange={(e) => set('next_followup_on', e.target.value || null)} className={inputClass} />
              </div>
              <div>
                <label htmlFor="partner-followup-note" className={labelClass}>
                  {t.followupNote}
                </label>
                <input id="partner-followup-note" maxLength={500} value={draft.followup_note} onChange={(e) => set('followup_note', e.target.value)} className={inputClass} />
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {[14, 30, 90].map((days) => (
                <button key={days} type="button" className={smallButtonClass} onClick={() => set('next_followup_on', new Date(Date.parse(`${todayPrague()}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10))}>
                  {fmt(t.followupIn, { days })}
                </button>
              ))}
            </div>
            <TextArea label={t.notes} value={draft.notes} rows={4} maxLength={8000} onChange={(v) => set('notes', v)} />

            <fieldset className="space-y-4 rounded-xl border-2 border-black p-4 dark:border-white">
              <legend className="px-2 text-xs font-black uppercase tracking-[0.12em] text-black dark:text-white">{t.publicTitle}</legend>
              <CheckboxField label={t.isPublic} checked={draft.is_public} onChange={(v) => set('is_public', v)} hint={t.isPublicHint} />
              <div className="grid gap-4 sm:grid-cols-3">
                <SelectField label={t.tier} value={draft.public_tier} options={PARTNER_TIERS.map((k) => ({ value: k, label: dict.partnersPage.tiers[k] }))} onChange={(v) => set('public_tier', v)} />
                <div>
                  <label htmlFor="partner-position" className={labelClass}>
                    {t.position}
                  </label>
                  <input id="partner-position" type="number" min={-10000} max={10000} value={draft.public_position} onChange={(e) => set('public_position', Math.trunc(Number(e.target.value) || 0))} className={inputClass} />
                </div>
                <div>
                  <label htmlFor="partner-public-url" className={labelClass}>
                    {t.publicUrl}
                  </label>
                  <input id="partner-public-url" type="url" pattern="https://.*" maxLength={1000} value={draft.public_url ?? ''} onChange={(e) => set('public_url', nullable(e.target.value))} className={inputClass} />
                </div>
              </div>
              <ImageField module="partners_logo" label={t.logo} value={draft.logo_url} onChange={(url) => set('logo_url', url)} />
              {draft.website ? (
                <button
                  type="button"
                  className={smallButtonClass}
                  onClick={() => {
                    authFetch<{ url: string }>('/api/admin/partners/logo-from-url', { method: 'POST', body: JSON.stringify({ url: draft.website }) })
                      .then((r) => set('logo_url', r.url))
                      .catch(() => showToast(t.logoFromUrlFailed, 'error'));
                  }}
                >
                  {t.logoFromUrl}
                </button>
              ) : null}
              <Bilingual>
                <TextArea label={t.publicTextCs} value={draft.public_text_cs} rows={2} maxLength={600} onChange={(v) => set('public_text_cs', v)} />
                <TextArea label={t.publicTextEn} value={draft.public_text_en} rows={2} maxLength={600} onChange={(v) => set('public_text_en', v)} />
              </Bilingual>
            </fieldset>
          </fieldset>
          {canEdit ? (
            <div className="flex flex-wrap justify-between gap-2 border-t-2 border-black/10 pt-4 dark:border-white/15">
              {!isNew ? (
                <button type="button" className={dangerButtonClass} disabled={remove.isPending} onClick={() => window.confirm(fmt(t.confirmDelete, { name: draft.name })) && remove.mutate()}>
                  <Trash2 size={14} aria-hidden="true" />
                  {t.delete}
                </button>
              ) : (
                <span />
              )}
              <button type="submit" className={primaryButtonClass} disabled={save.isPending}>
                <Save size={16} aria-hidden="true" />
                {t.save}
              </button>
            </div>
          ) : null}
        </EditorCard>
      </form>
      {!isNew && query.data ? (
        <>
          <Contacts orgId={id} items={query.data.contacts} canEdit={canEdit} />
          <Contracts orgId={id} items={query.data.contracts} canEdit={canEdit} />
          <Interactions orgId={id} items={query.data.interactions} canEdit={canEdit} />
        </>
      ) : null}
    </div>
  );
}

/** Společné mutace podřízených záznamů (kontakty, smlouvy, historie). */
function useChildMutations(orgId: string, path: 'contacts' | 'interactions' | 'contracts') {
  const t = useDictionary().admin.partners;
  const errorMessage = useAdminErrorMessage();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const done = () => {
    showToast(t.saved, 'success');
    void queryClient.invalidateQueries({ queryKey: ['admin', 'partners'] });
  };
  const add = useMutation({
    mutationFn: (body: unknown) => authFetch(`/api/admin/partners/${orgId}/${path}`, { method: 'POST', body: JSON.stringify(body) }),
    onSuccess: done,
    onError: (e) => showToast(errorMessage(e), 'error'),
  });
  const update = useMutation({
    mutationFn: ({ id, body }: { id: string; body: unknown }) => authFetch(`/api/admin/partners/${path}/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
    onSuccess: done,
    onError: (e) => showToast(errorMessage(e), 'error'),
  });
  const remove = useMutation({
    mutationFn: (id: string) => authFetch(`/api/admin/partners/${path}/${id}`, { method: 'DELETE' }),
    onSuccess: done,
    onError: (e) => showToast(errorMessage(e), 'error'),
  });
  return { add, update, remove };
}

function Contacts({ orgId, items, canEdit }: { orgId: string; items: PartnerContact[]; canEdit: boolean }) {
  const t = useDictionary().admin.partners;
  const { add, remove } = useChildMutations(orgId, 'contacts');
  const empty = { name: '', role: '', email: '', phone: '', note: '' };
  const [form, setForm] = useState(empty);
  return (
    <EditorCard title={t.contactsTitle}>
      {items.length ? (
        <ul className="divide-y-2 divide-black/10 dark:divide-white/15">
          {items.map((c) => (
            <li key={c.id} className="flex flex-wrap items-start justify-between gap-3 py-3 text-sm">
              <span className="min-w-0">
                <span className="block font-extrabold text-black dark:text-white">
                  {c.name}
                  {c.role ? <span className="font-medium text-stone-500 dark:text-stone-400"> · {c.role}</span> : null}
                </span>
                <span className="block font-medium text-stone-600 dark:text-stone-300">
                  {c.email ? (
                    <a href={`mailto:${c.email}`} className="underline-offset-2 hover:underline">
                      {c.email}
                    </a>
                  ) : null}
                  {c.email && c.phone ? ' · ' : ''}
                  {c.phone ? <a href={`tel:${c.phone.replace(/\s+/g, '')}`}>{c.phone}</a> : null}
                </span>
                {c.note ? <span className="block text-xs text-stone-500 dark:text-stone-400">{c.note}</span> : null}
              </span>
              {canEdit ? (
                <button type="button" className={smallButtonClass} aria-label={t.delete} onClick={() => window.confirm(fmt(t.confirmDeleteItem, { name: c.name })) && remove.mutate(c.id)}>
                  <Trash2 size={14} aria-hidden="true" />
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm font-bold text-stone-500 dark:text-stone-400">{t.contactsEmpty}</p>
      )}
      {canEdit ? (
        <form
          className="grid gap-2 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            add.mutate({ name: form.name, role: form.role, email: form.email.trim() || null, phone: form.phone.trim() || null, note: form.note }, { onSuccess: () => setForm(empty) });
          }}
        >
          <input aria-label={t.contactName} placeholder={t.contactName} required maxLength={200} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={inputClass} />
          <input aria-label={t.contactRole} placeholder={t.contactRole} maxLength={200} value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} className={inputClass} />
          <input aria-label={t.contactEmail} placeholder={t.contactEmail} type="email" maxLength={254} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className={inputClass} />
          <input aria-label={t.contactPhone} placeholder={t.contactPhone} type="tel" pattern="[0-9 +()\-]{6,30}" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className={inputClass} />
          <input aria-label={t.contactNote} placeholder={t.contactNote} maxLength={1000} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} className={`${inputClass} sm:col-span-2`} />
          <div className="sm:col-span-2">
            <button type="submit" className={secondaryButtonClass} disabled={add.isPending}>
              <Plus size={14} aria-hidden="true" />
              {t.addContact}
            </button>
          </div>
        </form>
      ) : null}
    </EditorCard>
  );
}

function Interactions({ orgId, items, canEdit }: { orgId: string; items: PartnerInteraction[]; canEdit: boolean }) {
  const t = useDictionary().admin.partners;
  const { add, remove } = useChildMutations(orgId, 'interactions');
  const [kind, setKind] = useState<InteractionKind>('note');
  const [day, setDay] = useState(todayPrague());
  const [summary, setSummary] = useState('');
  return (
    <EditorCard title={t.historyTitle} hint={t.historyHint}>
      {canEdit ? (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            add.mutate({ kind, happened_on: day, summary }, { onSuccess: () => setSummary('') });
          }}
        >
          <div className="flex flex-wrap gap-2">
            <select aria-label={t.interactionKind} value={kind} onChange={(e) => setKind(e.target.value as InteractionKind)} className={`${inputClass} w-auto py-2`}>
              {INTERACTION_KINDS.map((k) => (
                <option key={k} value={k}>
                  {t.interactionKinds[k]}
                </option>
              ))}
            </select>
            <input aria-label={t.interactionDate} type="date" required value={day} onChange={(e) => setDay(e.target.value)} className={`${inputClass} w-auto py-2`} />
          </div>
          <textarea aria-label={t.interactionSummary} placeholder={t.interactionSummary} required maxLength={4000} rows={2} value={summary} onChange={(e) => setSummary(e.target.value)} className={inputClass} />
          <button type="submit" className={secondaryButtonClass} disabled={add.isPending || !summary.trim()}>
            <Plus size={14} aria-hidden="true" />
            {t.addInteraction}
          </button>
        </form>
      ) : null}
      {items.length ? (
        <ol className="space-y-2">
          {items.map((i) => (
            <li key={i.id} className="flex items-start justify-between gap-3 rounded-xl border-2 border-black/10 p-3 text-sm dark:border-white/15">
              <span className="min-w-0">
                <span className="block text-[10px] font-black uppercase tracking-[0.12em] text-stone-500 dark:text-stone-400">
                  {i.happened_on} · {t.interactionKinds[i.kind]}
                </span>
                <span className="block whitespace-pre-line break-words font-medium text-black dark:text-white">{i.summary}</span>
              </span>
              {canEdit ? (
                <button type="button" className={smallButtonClass} aria-label={t.delete} onClick={() => window.confirm(t.confirmDeleteInteraction) && remove.mutate(i.id)}>
                  <Trash2 size={14} aria-hidden="true" />
                </button>
              ) : null}
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-sm font-bold text-stone-500 dark:text-stone-400">{t.historyEmpty}</p>
      )}
    </EditorCard>
  );
}

type ContractForm = { title: string; value_czk: string; starts_on: string; ends_on: string; renewal_notice_days: number; file_path: string | null; notes: string };

function PdfUpload({ target, label, onUploaded }: { target: 'partners_kit' | 'partners_contract'; label: string; onUploaded: (value: string) => void }) {
  const errorMessage = useAdminErrorMessage();
  const { showToast } = useToast();
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  return (
    <>
      <input
        ref={ref}
        type="file"
        accept="application/pdf"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={async (e) => {
          const file = e.target.files?.[0];
          if (!file) return;
          setBusy(true);
          try {
            const form = new FormData();
            form.set('file', file);
            const res = await authFetch<{ url?: string; path?: string }>(`/api/admin/uploads?module=${target}`, { method: 'POST', body: form });
            onUploaded((res.url ?? res.path) as string);
          } catch (error) {
            showToast(errorMessage(error), 'error');
          } finally {
            setBusy(false);
            if (ref.current) ref.current.value = '';
          }
        }}
      />
      <button type="button" className={smallButtonClass} disabled={busy} onClick={() => ref.current?.click()}>
        <FileUp size={14} aria-hidden="true" />
        {label}
      </button>
    </>
  );
}

function Contracts({ orgId, items, canEdit }: { orgId: string; items: PartnerContract[]; canEdit: boolean }) {
  const dict = useDictionary();
  const lang = useLang();
  const t = dict.admin.partners;
  const errorMessage = useAdminErrorMessage();
  const { showToast } = useToast();
  const { add, remove } = useChildMutations(orgId, 'contracts');
  const empty: ContractForm = { title: '', value_czk: '', starts_on: '', ends_on: '', renewal_notice_days: 30, file_path: null, notes: '' };
  const [form, setForm] = useState<ContractForm>(empty);
  const today = todayPrague();
  const money = new Intl.NumberFormat(lang === 'en' ? 'en-GB' : 'cs-CZ', { style: 'currency', currency: 'CZK', maximumFractionDigits: 0 });
  const download = async (id: string) => {
    try {
      const { url } = await authFetch<{ url: string }>(`/api/admin/partners/contracts/${id}/file`);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (error) {
      showToast(errorMessage(error), 'error');
    }
  };
  return (
    <EditorCard title={t.contractsTitle} hint={t.contractsHint}>
      {items.length ? (
        <ul className="divide-y-2 divide-black/10 dark:divide-white/15">
          {items.map((c) => (
            <li key={c.id} className="flex flex-wrap items-start justify-between gap-3 py-3 text-sm">
              <span className="min-w-0">
                <span className="flex flex-wrap items-center gap-2 font-extrabold text-black dark:text-white">
                  {c.title}
                  {contractExpiring(c, today) ? <StatusPill tone="red">{t.contractBadge}</StatusPill> : null}
                </span>
                <span className="block font-medium text-stone-600 dark:text-stone-300">
                  {c.starts_on ?? '…'} – {c.ends_on ?? t.indefinite}
                  {c.value_czk !== null ? ` · ${money.format(c.value_czk)}` : ''}
                </span>
                {c.notes ? <span className="block text-xs text-stone-500 dark:text-stone-400">{c.notes}</span> : null}
              </span>
              <span className="flex gap-1">
                {c.has_file ? (
                  <button type="button" className={smallButtonClass} onClick={() => void download(c.id)}>
                    <Download size={14} aria-hidden="true" />
                    {t.downloadPdf}
                  </button>
                ) : null}
                {canEdit ? (
                  <button type="button" className={smallButtonClass} aria-label={t.delete} onClick={() => window.confirm(fmt(t.confirmDeleteItem, { name: c.title })) && remove.mutate(c.id)}>
                    <Trash2 size={14} aria-hidden="true" />
                  </button>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm font-bold text-stone-500 dark:text-stone-400">{t.contractsEmpty}</p>
      )}
      {canEdit ? (
        <form
          className="grid gap-2 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            add.mutate(
              {
                title: form.title,
                value_czk: form.value_czk.trim() ? Number(form.value_czk.replace(',', '.')) : null,
                starts_on: form.starts_on || null,
                ends_on: form.ends_on || null,
                renewal_notice_days: form.renewal_notice_days,
                file_path: form.file_path,
                notes: form.notes,
              },
              { onSuccess: () => setForm(empty) },
            );
          }}
        >
          <input aria-label={t.contractTitle} placeholder={t.contractTitle} required maxLength={200} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className={`${inputClass} sm:col-span-2`} />
          <label className="text-xs font-bold text-black dark:text-white">
            {t.contractStart}
            <input type="date" value={form.starts_on} onChange={(e) => setForm({ ...form, starts_on: e.target.value })} className={inputClass} />
          </label>
          <label className="text-xs font-bold text-black dark:text-white">
            {t.contractEnd}
            <input type="date" value={form.ends_on} onChange={(e) => setForm({ ...form, ends_on: e.target.value })} className={inputClass} />
          </label>
          <label className="text-xs font-bold text-black dark:text-white">
            {t.contractValue}
            <input inputMode="decimal" pattern="[0-9 ]*([.,][0-9]{1,2})?" value={form.value_czk} onChange={(e) => setForm({ ...form, value_czk: e.target.value })} className={inputClass} />
          </label>
          <label className="text-xs font-bold text-black dark:text-white">
            {t.contractNotice}
            <input type="number" min={1} max={365} value={form.renewal_notice_days} onChange={(e) => setForm({ ...form, renewal_notice_days: Math.min(365, Math.max(1, Number(e.target.value) || 30)) })} className={inputClass} />
          </label>
          <input aria-label={t.contractNotes} placeholder={t.contractNotes} maxLength={2000} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className={`${inputClass} sm:col-span-2`} />
          <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
            <PdfUpload target="partners_contract" label={form.file_path ? t.pdfReplace : t.pdfUpload} onUploaded={(path) => setForm((f) => ({ ...f, file_path: path }))} />
            {form.file_path ? <span className="text-xs font-bold text-green-700 dark:text-green-400">{t.pdfReady}</span> : null}
            <button type="submit" className={secondaryButtonClass} disabled={add.isPending}>
              <Plus size={14} aria-hidden="true" />
              {t.addContract}
            </button>
          </div>
        </form>
      ) : null}
    </EditorCard>
  );
}

function PageEditor({ canEdit }: { canEdit: boolean }) {
  const t = useDictionary().admin.partners;
  const errorMessage = useAdminErrorMessage();
  const { showToast } = useToast();
  const query = useQuery({ queryKey: ['admin', 'partners', 'page'], queryFn: () => authFetch<{ page: PartnerPage }>('/api/admin/partners/page') });
  const [draft, setDraft] = useState<PartnerPage | null>(null);
  if (query.data && !draft) setDraft(query.data.page);
  const save = useMutation({
    mutationFn: () => authFetch('/api/admin/partners/page', { method: 'PATCH', body: JSON.stringify(draft) }),
    onSuccess: () => showToast(t.saved, 'success'),
    onError: (e) => showToast(errorMessage(e), 'error'),
  });
  if (query.isPending) return <Loading />;
  if (query.isError) return <LoadError message={errorMessage(query.error)} onRetry={() => void query.refetch()} />;
  if (!draft) return <Loading />;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <EditorCard title={t.pageTitle} hint={t.pageHint}>
        <fieldset disabled={!canEdit} className="space-y-4">
          <Bilingual>
            <TextArea label={t.introCs} value={draft.intro_cs} rows={3} maxLength={4000} onChange={(v) => setDraft({ ...draft, intro_cs: v })} />
            <TextArea label={t.introEn} value={draft.intro_en} rows={3} maxLength={4000} onChange={(v) => setDraft({ ...draft, intro_en: v })} />
          </Bilingual>
          <Bilingual>
            <TextArea label={t.offerCs} value={draft.offer_cs} rows={6} maxLength={4000} onChange={(v) => setDraft({ ...draft, offer_cs: v })} />
            <TextArea label={t.offerEn} value={draft.offer_en} rows={6} maxLength={4000} onChange={(v) => setDraft({ ...draft, offer_en: v })} />
          </Bilingual>
          <div>
            <label htmlFor="partner-contact-email" className={labelClass}>
              {t.contactEmailPublic}
            </label>
            <input id="partner-contact-email" type="email" maxLength={254} value={draft.contact_email ?? ''} onChange={(e) => setDraft({ ...draft, contact_email: e.target.value.trim() || null })} className={inputClass} />
          </div>
          <div className="space-y-2">
            <p className={labelClass}>{t.mediaKit}</p>
            {draft.media_kit_url ? (
              <p className="flex flex-wrap items-center gap-2 text-sm font-bold text-black dark:text-white">
                <a href={draft.media_kit_url} target="_blank" rel="noreferrer" className="break-all underline-offset-2 hover:underline">
                  {draft.media_kit_url.split('/').pop()}
                </a>
                <button type="button" className={smallButtonClass} onClick={() => setDraft({ ...draft, media_kit_url: null })}>
                  <Trash2 size={14} aria-hidden="true" />
                  {t.remove}
                </button>
              </p>
            ) : (
              <Notice tone="info">{t.mediaKitEmpty}</Notice>
            )}
            <PdfUpload target="partners_kit" label={draft.media_kit_url ? t.pdfReplace : t.pdfUpload} onUploaded={(url) => setDraft((d) => (d ? { ...d, media_kit_url: url } : d))} />
          </div>
        </fieldset>
        {canEdit ? (
          <div className="flex justify-end">
            <button type="submit" className={primaryButtonClass} disabled={save.isPending}>
              <Save size={16} aria-hidden="true" />
              {t.save}
            </button>
          </div>
        ) : null}
      </EditorCard>
    </form>
  );
}

