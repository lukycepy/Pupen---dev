'use client';

/* eslint-disable @next/next/no-img-element -- QR kód je lokálně vygenerovaný data URI */
import React, { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import QRCode from 'qrcode';
import { ArrowLeft, Copy, Download, ExternalLink, Plus, RefreshCw, RotateCcw, Save, Trash2 } from 'lucide-react';
import FormField from '@/app/components/ui/FormField';
import Notice from '@/app/components/ui/Notice';
import { checkboxClass, dangerButtonClass, inputClass, primaryButtonClass, secondaryButtonClass, smallButtonClass } from '@/app/components/ui/formStyles';
import { useToast } from '@/app/context/ToastContext';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { ApiError, authFetch } from '@/lib/auth-fetch';
import {
  CHECKLIST_PHASES,
  EVENT_STATUSES,
  EVENT_TYPES,
  EVENT_VISIBILITIES,
  SLUG_RE,
  eventQuality,
  type AdminEvent,
  type ChecklistItem,
  type ChecklistPhase,
  type CoOrganizer,
  type EventStatus,
  type EventType,
  type EventVisibility,
  type OrganizerShift,
} from '@/lib/content';
import { fmt } from '@/lib/format';
import { ADMIN_OVERVIEW_QUERY_KEY } from './DashboardTab';
import { useAdminErrorMessage } from '../useAdminErrorMessage';
import { Bilingual, CheckboxField, DateTimeField, EditorCard, ImageField, ListTrashSwitch, QualityPanel, SelectField, StatusPill, TextArea, TrashHint } from './editor';
import { useDraftAutosave } from './useDraftAutosave';
import RefundsPanel from './RefundsPanel';
import { useAuth } from '@/app/context/AuthContext';
import { useEditLock } from './useEditLock';
import EventAttendancePanel from './EventAttendance';
import { LoadError, Loading, cardClass, formatDateTime } from './shared';
import EventExport from './EventExport';
import FeedbackSection from './EventFeedback';
import EventExtrasSection from './EventExtras';
import EventProgramSection from './EventProgram';
import EventEquipment from './EventEquipment';
import EventBudget from './EventBudget';
import { ParticipantsSection, RegistrationSettings, regFields, toRegForm, validateRegForm, type RegForm } from './EventRegistrations';

type ListResponse = { items: AdminEvent[]; canEdit: boolean };
type DetailResponse = { item: AdminEvent; checklist: ChecklistItem[]; shifts: OrganizerShift[] };

const LIST_KEY = ['admin', 'events'] as const;
const detailKey = (id: string) => ['admin', 'events', 'detail', id] as const;

const STATUS_TONE: Record<EventStatus, 'neutral' | 'green' | 'amber' | 'red'> = {
  draft: 'neutral',
  planned: 'amber',
  registration_open: 'green',
  sold_out: 'green',
  finished: 'neutral',
  cancelled: 'red',
};

/** Akce v adminu (EVT-001/020/021/024/025/037/042/045/048/054/058, ADM-019, ADM-051). */
export default function EventsTab() {
  const t = useDictionary().admin;
  const errorMessage = useAdminErrorMessage();
  const [trash, setTrash] = useState(false);
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  const query = useQuery({ queryKey: [...LIST_KEY, trash], queryFn: () => authFetch<ListResponse>(`/api/admin/events${trash ? '?trash=1' : ''}`) });

  if (query.isPending) return <Loading />;
  if (query.isError) return <LoadError message={errorMessage(query.error)} onRetry={() => void query.refetch()} />;
  const { items, canEdit } = query.data;

  if (editing === 'new') return <EventEditor initial={null} canEdit={canEdit} onClose={() => setEditing(null)} onSaved={(e) => setEditing(e.id)} />;
  if (editing) return <EventDetail id={editing} canEdit={canEdit} onClose={() => setEditing(null)} onOpen={setEditing} />;

  return (
    <div className="space-y-6">
      {!canEdit ? <Notice tone="info">{t.editor.readOnly}</Notice> : null}
      <ListTrashSwitch
        trash={trash}
        onChange={setTrash}
        extra={
          canEdit && !trash ? (
            <button type="button" className={smallButtonClass} onClick={() => setEditing('new')}>
              <Plus size={14} aria-hidden="true" />
              {t.events.newEvent}
            </button>
          ) : null
        }
      />
      {trash ? <TrashHint /> : null}
      {trash ? <TrashList items={items} canEdit={canEdit} /> : <EventList items={items} onEdit={setEditing} />}
      {trash ? null : <RefundsPanel canEdit={canEdit} />}
      {trash ? null : <EventAttendancePanel />}
    </div>
  );
}

function EventList({ items, onEdit }: { items: AdminEvent[]; onEdit: (id: string) => void }) {
  const dict = useDictionary();
  const lang = useLang();
  const t = dict.admin;
  const [search, setSearch] = useState('');
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((e) => !q || `${e.title_cs} ${e.title_en} ${e.slug} ${e.location_name}`.toLowerCase().includes(q));
  }, [items, search]);

  return (
    <div className={cardClass}>
      <div className="mb-5 max-w-md">
        <FormField label={t.editor.search} type="search" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      {filtered.length === 0 ? (
        <p className="text-sm font-medium text-stone-500 dark:text-stone-400">{t.editor.emptyList}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[40rem] text-left text-sm">
            <thead>
              <tr className="border-b-2 border-black text-[11px] font-black uppercase tracking-[0.12em] text-stone-600 dark:border-white dark:text-stone-300">
                <th scope="col" className="py-2 pr-4">{t.events.colTitle}</th>
                <th scope="col" className="py-2 pr-4">{t.events.colDate}</th>
                <th scope="col" className="py-2 pr-4">{t.events.colStatus}</th>
                <th scope="col" className="py-2">{t.events.colVisibility}</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((e) => (
                <tr key={e.id} className="border-b border-stone-200 last:border-0 dark:border-stone-800">
                  <td className="py-3 pr-4">
                    <button type="button" onClick={() => onEdit(e.id)} className="text-left font-bold text-black hover:text-green-700 hover:underline dark:text-white dark:hover:text-green-400">
                      {e.title_cs}
                    </button>
                    <p className="font-mono text-xs text-stone-500 dark:text-stone-400">
                      {e.slug}
                      {e.series_id ? ` · ${t.events.series}` : ''}
                    </p>
                  </td>
                  <td className="whitespace-nowrap py-3 pr-4 text-stone-700 dark:text-stone-300">{formatDateTime(e.starts_at, lang)}</td>
                  <td className="py-3 pr-4">
                    <StatusPill tone={STATUS_TONE[e.status]}>{dict.taxonomy.eventStatuses[e.status]}</StatusPill>
                  </td>
                  <td className="py-3 text-stone-700 dark:text-stone-300">{dict.taxonomy.eventVisibilities[e.visibility]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function TrashList({ items, canEdit }: { items: AdminEvent[]; canEdit: boolean }) {
  const t = useDictionary().admin;
  const lang = useLang();
  const errorMessage = useAdminErrorMessage();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: ({ id, kind }: { id: string; kind: 'restore' | 'delete' }) =>
      kind === 'restore'
        ? authFetch(`/api/admin/events/${id}`, { method: 'PATCH', body: JSON.stringify({ action: 'restore' }) })
        : authFetch(`/api/admin/events/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: LIST_KEY });
      void queryClient.invalidateQueries({ queryKey: ADMIN_OVERVIEW_QUERY_KEY });
      showToast(t.editor.saved, 'success');
    },
    onError: (error) => showToast(errorMessage(error), 'error'),
  });

  if (!items.length) return <p className="text-sm font-medium text-stone-500 dark:text-stone-400">{t.editor.emptyTrash}</p>;
  return (
    <ul className="space-y-3">
      {items.map((e) => (
        <li key={e.id} className={`${cardClass} flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between`}>
          <div>
            <p className="font-bold text-black dark:text-white">{e.title_cs}</p>
            <p className="text-xs font-medium text-stone-500 dark:text-stone-400">{e.deleted_at ? formatDateTime(e.deleted_at, lang) : ''}</p>
          </div>
          {canEdit ? (
            <div className="flex flex-wrap gap-2">
              <button type="button" className={smallButtonClass} disabled={mutation.isPending} onClick={() => mutation.mutate({ id: e.id, kind: 'restore' })}>
                <RotateCcw size={14} aria-hidden="true" />
                {t.editor.restore}
              </button>
              <button
                type="button"
                className={dangerButtonClass}
                disabled={mutation.isPending}
                onClick={() => {
                  if (window.confirm(t.editor.confirmDelete)) mutation.mutate({ id: e.id, kind: 'delete' });
                }}
              >
                <Trash2 size={14} aria-hidden="true" />
                {t.editor.deleteForever}
              </button>
            </div>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

// ---------------------------------------------------------------------------
// Detail akce = editor + interní nástroje (po prvním uložení)
// ---------------------------------------------------------------------------
function EventDetail({ id, canEdit, onClose, onOpen }: { id: string; canEdit: boolean; onClose: () => void; onOpen: (id: string) => void }) {
  const errorMessage = useAdminErrorMessage();
  const query = useQuery({ queryKey: detailKey(id), queryFn: () => authFetch<DetailResponse>(`/api/admin/events/${id}`) });
  if (query.isPending) return <Loading />;
  if (query.isError) return <LoadError message={errorMessage(query.error)} onRetry={() => void query.refetch()} />;
  const { item, checklist, shifts } = query.data;
  return (
    <div className="space-y-6">
      <EventEditor initial={item} canEdit={canEdit} onClose={onClose} onSaved={() => undefined} />
      <ParticipantsSection eventId={item.id} />
      {canEdit ? <EventExport event={item} /> : null}
      <FeedbackSection eventId={item.id} />
      <EventExtrasSection eventId={item.id} />
      <EventProgramSection eventId={item.id} startsAt={item.starts_at} />
      <EventEquipment eventId={item.id} startsAt={item.starts_at} />
      <EventBudget eventId={item.id} />
      <PrivateLinkSection event={item} canEdit={canEdit} />
      <QrSection event={item} />
      {canEdit ? <DuplicateSection event={item} onOpen={onOpen} /> : null}
      <ChecklistSection eventId={item.id} items={checklist} canEdit={canEdit} />
      <ShiftsSection eventId={item.id} items={shifts} canEdit={canEdit} />
    </div>
  );
}

type Form = {
  slug: string;
  title_cs: string;
  title_en: string;
  description_cs: string;
  description_en: string;
  event_type: EventType;
  location_name: string;
  location_address: string;
  location_instructions_cs: string;
  location_instructions_en: string;
  lat: string;
  lng: string;
  mapy_cz: string;
  google_maps: string;
  osm: string;
  starts_at: string | null;
  ends_at: string | null;
  capacity: string;
  cover_image_url: string | null;
  status: EventStatus;
  visibility: EventVisibility;
  is_featured: boolean;
  co_organizers: CoOrganizer[];
  lessons_learned: string;
  registration: RegForm;
};

function toForm(e: AdminEvent | null): Form {
  return {
    slug: e?.slug ?? '',
    title_cs: e?.title_cs ?? '',
    title_en: e?.title_en ?? '',
    description_cs: e?.description_cs ?? '',
    description_en: e?.description_en ?? '',
    event_type: e?.event_type ?? 'other',
    location_name: e?.location_name ?? '',
    location_address: e?.location_address ?? '',
    location_instructions_cs: e?.location_instructions_cs ?? '',
    location_instructions_en: e?.location_instructions_en ?? '',
    lat: typeof e?.map_links?.lat === 'number' ? String(e.map_links.lat) : '',
    lng: typeof e?.map_links?.lng === 'number' ? String(e.map_links.lng) : '',
    mapy_cz: e?.map_links?.mapy_cz ?? '',
    google_maps: e?.map_links?.google_maps ?? '',
    osm: e?.map_links?.osm ?? '',
    starts_at: e?.starts_at ?? null,
    ends_at: e?.ends_at ?? null,
    capacity: e?.capacity ? String(e.capacity) : '',
    cover_image_url: e?.cover_image_url ?? null,
    status: e?.status ?? 'draft',
    visibility: e?.visibility ?? 'public',
    is_featured: e?.is_featured ?? false,
    co_organizers: e?.co_organizers ?? [],
    lessons_learned: e?.lessons_learned ?? '',
    registration: toRegForm(e),
  };
}

const HTTPS_OR_EMPTY = /^(https:\/\/\S+)?$/;

function EventEditor({ initial, canEdit, onClose, onSaved }: { initial: AdminEvent | null; canEdit: boolean; onClose: () => void; onSaved: (e: AdminEvent) => void }) {
  const dict = useDictionary();
  const lang = useLang();
  const t = dict.admin;
  const errorMessage = useAdminErrorMessage();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const [form, setForm] = useState<Form>(() => toForm(initial));
  const [force, setForce] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    setForm(toForm(initial));
    setForce(false);
  }, [initial]);

  const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm((f) => ({ ...f, [key]: value }));
  const baseline = React.useMemo(() => toForm(initial), [initial]);
  const draft = useDraftAutosave<Form>(`event:${initial?.id ?? 'new'}`, form, baseline, setForm, canEdit);
  const { profile } = useAuth();
  const lock = useEditLock('events', initial?.id, canEdit, profile?.role === 'superadmin');
  const disabled = !canEdit || lock.blocked;
  const issues = eventQuality({
    cover_image_url: form.cover_image_url,
    description_cs: form.description_cs,
    description_en: form.description_en,
    title_en: form.title_en,
    location_name: form.location_name,
    location_address: form.location_address,
    ends_at: form.ends_at,
  });
  const publishing = (initial?.status ?? 'draft') === 'draft' && form.status !== 'draft';

  const validate = () => {
    const next: Record<string, string> = {};
    if (!form.title_cs.trim()) next.title_cs = t.editor.required;
    if (form.slug && !SLUG_RE.test(form.slug)) next.slug = t.editor.invalidSlug;
    if (!form.starts_at) next.starts_at = t.editor.required;
    if (form.starts_at && form.ends_at && Date.parse(form.ends_at) < Date.parse(form.starts_at)) next.ends_at = t.errors.invalid_input;
    const lat = form.lat.trim();
    const lng = form.lng.trim();
    if (!!lat !== !!lng || (lat && (Number.isNaN(Number(lat)) || Math.abs(Number(lat)) > 90)) || (lng && (Number.isNaN(Number(lng)) || Math.abs(Number(lng)) > 180))) next.gps = t.events.gpsHint;
    for (const key of ['mapy_cz', 'google_maps', 'osm'] as const) if (!HTTPS_OR_EMPTY.test(form[key].trim())) next[key] = t.editor.invalidUrl;
    if (form.capacity && !(Number.isInteger(Number(form.capacity)) && Number(form.capacity) >= 1)) next.capacity = t.errors.invalid_input;
    if (form.co_organizers.some((c) => !c.name.trim() || !HTTPS_OR_EMPTY.test(c.url.trim()))) next.co = t.editor.invalidUrl;
    Object.assign(next, validateRegForm(form.registration, { invalid: t.errors.invalid_input, iban: t.registrations.ibanInvalid, fields: t.registrations.fieldsInvalid }));
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const fields = () => ({
    slug: form.slug || undefined,
    title_cs: form.title_cs.trim(),
    title_en: form.title_en.trim(),
    description_cs: form.description_cs,
    description_en: form.description_en,
    event_type: form.event_type,
    location_name: form.location_name.trim(),
    location_address: form.location_address.trim(),
    location_instructions_cs: form.location_instructions_cs.trim(),
    location_instructions_en: form.location_instructions_en.trim(),
    map_links: {
      lat: form.lat.trim() ? Number(form.lat) : null,
      lng: form.lng.trim() ? Number(form.lng) : null,
      mapy_cz: form.mapy_cz.trim(),
      google_maps: form.google_maps.trim(),
      osm: form.osm.trim(),
    },
    starts_at: form.starts_at,
    ends_at: form.ends_at,
    capacity: form.capacity ? Number(form.capacity) : null,
    cover_image_url: form.cover_image_url,
    status: form.status,
    visibility: form.visibility,
    is_featured: form.is_featured,
    co_organizers: form.co_organizers.map((c) => ({ name: c.name.trim(), url: c.url.trim() })),
    lessons_learned: form.lessons_learned,
    ...regFields(form.registration),
  });

  const mutation = useMutation({
    mutationFn: async (action: 'save' | 'trash') => {
      if (!initial) return (await authFetch<{ item: AdminEvent }>('/api/admin/events', { method: 'POST', body: JSON.stringify(fields()) })).item;
      const body = action === 'trash' ? { action } : { action, fields: fields(), ...(force ? { force: true } : {}) };
      return (await authFetch<{ item: AdminEvent }>(`/api/admin/events/${initial.id}`, { method: 'PATCH', body: JSON.stringify(body) })).item;
    },
    onSuccess: (item, action) => {
      void queryClient.invalidateQueries({ queryKey: LIST_KEY });
      void queryClient.invalidateQueries({ queryKey: ADMIN_OVERVIEW_QUERY_KEY });
      showToast(t.editor.saved, 'success');
      draft.clear();
      if (action === 'trash') onClose();
      else onSaved(item);
    },
    onError: (error) => showToast(error instanceof ApiError && error.code === 'quality_issues' ? t.errors.quality_issues : errorMessage(error), 'error'),
  });

  const busy = mutation.isPending;
  const visibleOnWeb = initial && initial.status !== 'draft' && initial.visibility !== 'private_link';

  return (
    <form
      className="space-y-6"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (validate()) mutation.mutate('save');
      }}
    >
      {draft.notice}
      {lock.notice}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button type="button" onClick={onClose} className={smallButtonClass}>
          <ArrowLeft size={14} aria-hidden="true" />
          {t.editor.back}
        </button>
        <div className="flex flex-wrap items-center gap-2">
          {initial ? <StatusPill tone={STATUS_TONE[initial.status]}>{dict.taxonomy.eventStatuses[initial.status]}</StatusPill> : null}
          {initial ? <span className="text-xs font-medium text-stone-500 dark:text-stone-400">{fmt(t.editor.updatedAt, { date: formatDateTime(initial.updated_at, lang) })}</span> : null}
          {visibleOnWeb ? (
            <a href={`/${lang}/akce/${initial.slug}`} target="_blank" rel="noopener noreferrer" className={smallButtonClass}>
              <ExternalLink size={14} aria-hidden="true" />
              {t.editor.preview}
            </a>
          ) : null}
        </div>
      </div>
      {!canEdit ? <Notice tone="info">{t.editor.readOnly}</Notice> : null}

      <EditorCard title={initial ? t.events.basicsTitle : t.events.newEvent}>
        <Bilingual>
          <FormField label={t.editor.title} value={form.title_cs} onChange={(e) => set('title_cs', e.target.value)} maxLength={200} required disabled={disabled} error={errors.title_cs} />
          <FormField label={t.editor.title} value={form.title_en} onChange={(e) => set('title_en', e.target.value)} maxLength={200} disabled={disabled} hint={t.editor.englishHint} />
        </Bilingual>
        <Bilingual>
          <TextArea label={t.events.description} value={form.description_cs} onChange={(v) => set('description_cs', v)} rows={10} maxLength={20000} disabled={disabled} hint={t.editor.contentHint} />
          <TextArea label={t.events.description} value={form.description_en} onChange={(v) => set('description_en', v)} rows={10} maxLength={20000} disabled={disabled} />
        </Bilingual>
        <div className="grid gap-5 md:grid-cols-3">
          <SelectField label={t.events.type} value={form.event_type} onChange={(v) => set('event_type', v)} disabled={disabled} options={EVENT_TYPES.map((v) => ({ value: v, label: dict.taxonomy.eventTypes[v] }))} />
          <SelectField label={t.events.status} value={form.status} onChange={(v) => set('status', v)} disabled={disabled} hint={t.events.statusHint} options={EVENT_STATUSES.map((v) => ({ value: v, label: dict.taxonomy.eventStatuses[v] }))} />
          <FormField label={t.editor.slug} value={form.slug} onChange={(e) => set('slug', e.target.value.toLowerCase())} disabled={disabled} hint={t.editor.slugHint} error={errors.slug} />
        </div>
        <div className="grid gap-5 md:grid-cols-3">
          <div>
            <DateTimeField label={t.events.startsAt} value={form.starts_at} onChange={(v) => set('starts_at', v)} disabled={disabled} required />
            {errors.starts_at ? <p className="mt-2 text-xs font-bold text-red-600 dark:text-red-400">{errors.starts_at}</p> : null}
          </div>
          <div>
            <DateTimeField label={t.events.endsAt} value={form.ends_at} onChange={(v) => set('ends_at', v)} disabled={disabled} />
            {errors.ends_at ? <p className="mt-2 text-xs font-bold text-red-600 dark:text-red-400">{errors.ends_at}</p> : null}
          </div>
          <FormField label={t.events.capacity} type="number" min={1} value={form.capacity} onChange={(e) => set('capacity', e.target.value)} disabled={disabled} hint={t.events.capacityHint} error={errors.capacity} />
        </div>
        <ImageField module="events" label={t.editor.cover} value={form.cover_image_url} onChange={(url) => set('cover_image_url', url)} disabled={disabled} />
        <CheckboxField label={t.editor.featured} checked={form.is_featured} onChange={(v) => set('is_featured', v)} disabled={disabled} />
      </EditorCard>

      <EditorCard title={t.events.locationTitle}>
        <div className="grid gap-5 md:grid-cols-2">
          <FormField label={t.events.locationName} value={form.location_name} onChange={(e) => set('location_name', e.target.value)} maxLength={200} disabled={disabled} />
          <FormField label={t.events.locationAddress} value={form.location_address} onChange={(e) => set('location_address', e.target.value)} maxLength={300} disabled={disabled} />
        </div>
        <Bilingual>
          <TextArea label={t.events.instructions} value={form.location_instructions_cs} onChange={(v) => set('location_instructions_cs', v)} rows={3} maxLength={2000} disabled={disabled} />
          <TextArea label={t.events.instructions} value={form.location_instructions_en} onChange={(v) => set('location_instructions_en', v)} rows={3} maxLength={2000} disabled={disabled} />
        </Bilingual>
        <div className="grid gap-5 md:grid-cols-2">
          <FormField label={t.events.lat} inputMode="decimal" value={form.lat} onChange={(e) => set('lat', e.target.value)} disabled={disabled} hint={t.events.gpsHint} error={errors.gps} />
          <FormField label={t.events.lng} inputMode="decimal" value={form.lng} onChange={(e) => set('lng', e.target.value)} disabled={disabled} />
        </div>
        <fieldset className="space-y-4 rounded-2xl border-2 border-black p-5 dark:border-white">
          <legend className="px-2 text-xs font-black uppercase tracking-[0.12em] text-black dark:text-white">{t.events.customMaps}</legend>
          <div className="grid gap-5 md:grid-cols-3">
            <FormField label={t.events.mapyCz} type="url" value={form.mapy_cz} onChange={(e) => set('mapy_cz', e.target.value)} disabled={disabled} error={errors.mapy_cz} />
            <FormField label={t.events.googleMaps} type="url" value={form.google_maps} onChange={(e) => set('google_maps', e.target.value)} disabled={disabled} error={errors.google_maps} />
            <FormField label={t.events.osm} type="url" value={form.osm} onChange={(e) => set('osm', e.target.value)} disabled={disabled} error={errors.osm} />
          </div>
        </fieldset>
      </EditorCard>

      <EditorCard title={t.events.visibilityTitle}>
        <SelectField
          label={t.events.visibility}
          value={form.visibility}
          onChange={(v) => set('visibility', v)}
          disabled={disabled}
          options={EVENT_VISIBILITIES.map((v) => ({ value: v, label: dict.taxonomy.eventVisibilities[v] }))}
        />
        {form.visibility === 'private_link' && !initial?.private_token ? <p className="text-xs font-medium text-stone-600 dark:text-stone-300">{t.events.privateAfterSave}</p> : null}
      </EditorCard>

      <RegistrationSettings value={form.registration} onChange={(v) => set('registration', v)} disabled={disabled} errors={errors} />

      <EditorCard title={t.events.coOrganizersTitle}>
        {form.co_organizers.map((c, i) => (
          <div key={i} className="grid gap-3 md:grid-cols-[1fr_1fr_auto] md:items-end">
            <FormField
              label={t.events.coName}
              value={c.name}
              maxLength={120}
              disabled={disabled}
              onChange={(e) => set('co_organizers', form.co_organizers.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))}
            />
            <FormField
              label={t.events.coUrl}
              type="url"
              value={c.url}
              disabled={disabled}
              onChange={(e) => set('co_organizers', form.co_organizers.map((x, j) => (j === i ? { ...x, url: e.target.value } : x)))}
            />
            {canEdit ? (
              <button type="button" className={dangerButtonClass} onClick={() => set('co_organizers', form.co_organizers.filter((_, j) => j !== i))}>
                <Trash2 size={14} aria-hidden="true" />
                {t.editor.remove}
              </button>
            ) : null}
          </div>
        ))}
        {errors.co ? <p className="text-xs font-bold text-red-600 dark:text-red-400">{errors.co}</p> : null}
        {canEdit && form.co_organizers.length < 10 ? (
          <button type="button" className={smallButtonClass} onClick={() => set('co_organizers', [...form.co_organizers, { name: '', url: '' }])}>
            <Plus size={14} aria-hidden="true" />
            {t.events.addCoOrganizer}
          </button>
        ) : null}
      </EditorCard>

      <EditorCard title={t.events.lessonsTitle} hint={t.events.lessonsHint}>
        <TextArea label={t.events.lessonsTitle} value={form.lessons_learned} onChange={(v) => set('lessons_learned', v)} rows={5} maxLength={20000} disabled={disabled} />
      </EditorCard>

      <EditorCard title={t.editor.qualityTitle}>
        <QualityPanel issues={issues} />
        {publishing && issues.length ? <CheckboxField label={t.editor.forcePublish} checked={force} onChange={setForce} disabled={disabled} /> : null}
        {canEdit ? (
          <div className="flex flex-wrap gap-2">
            <button type="submit" className={primaryButtonClass} disabled={busy || (publishing && issues.length > 0 && !force && !!initial)}>
              <Save size={16} aria-hidden="true" />
              {busy ? t.editor.saving : t.editor.save}
            </button>
            {initial ? (
              <button
                type="button"
                className={dangerButtonClass}
                disabled={busy}
                onClick={() => {
                  if (window.confirm(t.editor.confirmDelete)) mutation.mutate('trash');
                }}
              >
                <Trash2 size={14} aria-hidden="true" />
                {t.editor.moveToTrash}
              </button>
            ) : null}
          </div>
        ) : null}
        {!initial ? <p className="text-xs font-medium text-stone-600 dark:text-stone-300">{t.events.saveFirst}</p> : null}
      </EditorCard>
    </form>
  );
}

// ---------------------------------------------------------------------------
// Tajný odkaz (EVT-037), QR na plakát (EVT-054), duplikace (EVT-020/021)
// ---------------------------------------------------------------------------
function useEventLink(event: AdminEvent, extra: Record<string, string> = {}) {
  const lang = useLang();
  const [origin, setOrigin] = useState('');
  useEffect(() => setOrigin(window.location.origin), []);
  const params = new URLSearchParams(extra);
  if (event.visibility === 'private_link' && event.private_token) params.set('token', event.private_token);
  const q = params.toString();
  return origin ? `${origin}/${lang}/akce/${event.slug}${q ? `?${q}` : ''}` : '';
}

function PrivateLinkSection({ event, canEdit }: { event: AdminEvent; canEdit: boolean }) {
  const t = useDictionary().admin;
  const errorMessage = useAdminErrorMessage();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const link = useEventLink(event);
  const mutation = useMutation({
    mutationFn: () => authFetch(`/api/admin/events/${event.id}`, { method: 'PATCH', body: JSON.stringify({ action: 'regenerate_token' }) }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: detailKey(event.id) });
      showToast(t.editor.saved, 'success');
    },
    onError: (error) => showToast(errorMessage(error), 'error'),
  });
  if (event.visibility !== 'private_link' || !event.private_token) return null;

  return (
    <EditorCard title={t.events.privateLink} hint={t.events.privateLinkHint}>
      <input readOnly value={link} aria-label={t.events.privateLink} className={`${inputClass} font-mono text-xs`} onFocus={(e) => e.target.select()} />
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={smallButtonClass}
          onClick={() => {
            void navigator.clipboard?.writeText(link).then(() => showToast(t.events.copied, 'success'));
          }}
        >
          <Copy size={14} aria-hidden="true" />
          {t.events.copyLink}
        </button>
        {canEdit ? (
          <button
            type="button"
            className={dangerButtonClass}
            disabled={mutation.isPending}
            onClick={() => {
              if (window.confirm(t.events.confirmRegenerate)) mutation.mutate();
            }}
          >
            <RefreshCw size={14} aria-hidden="true" />
            {t.events.regenerate}
          </button>
        ) : null}
      </div>
    </EditorCard>
  );
}

function QrSection({ event }: { event: AdminEvent }) {
  const t = useDictionary().admin;
  const [campaign, setCampaign] = useState(event.slug);
  const link = useEventLink(event, { utm_source: 'plakat', utm_medium: 'qr', utm_campaign: campaign.trim() || event.slug });
  const [png, setPng] = useState('');
  const [svg, setSvg] = useState('');

  useEffect(() => {
    if (!link) return;
    let cancelled = false;
    Promise.all([
      QRCode.toDataURL(link, { width: 1024, margin: 2, errorCorrectionLevel: 'M' }),
      QRCode.toString(link, { type: 'svg', margin: 2, errorCorrectionLevel: 'M' }),
    ])
      .then(([p, s]) => {
        if (cancelled) return;
        setPng(p);
        setSvg(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(s)}`);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [link]);

  return (
    <EditorCard title={t.events.qrTitle} hint={t.events.qrHint}>
      <div className="grid gap-6 md:grid-cols-[12rem_1fr]">
        {png ? <img src={png} alt={t.events.qrAlt} width={192} height={192} className="rounded-xl border-2 border-black bg-white p-2 dark:border-white" /> : <div className="h-48 w-48" />}
        <div className="space-y-4">
          <FormField label={t.events.qrCampaign} value={campaign} maxLength={60} onChange={(e) => setCampaign(e.target.value.replace(/[^a-zA-Z0-9_-]/g, ''))} />
          <p className="break-all font-mono text-xs text-stone-600 dark:text-stone-300">{link}</p>
          <div className="flex flex-wrap gap-2">
            <a href={png || undefined} download={`qr-${event.slug}.png`} className={smallButtonClass} aria-disabled={!png}>
              <Download size={14} aria-hidden="true" />
              {t.events.qrDownloadPng}
            </a>
            <a href={svg || undefined} download={`qr-${event.slug}.svg`} className={smallButtonClass} aria-disabled={!svg}>
              <Download size={14} aria-hidden="true" />
              {t.events.qrDownloadSvg}
            </a>
          </div>
        </div>
      </div>
    </EditorCard>
  );
}

function DuplicateSection({ event, onOpen }: { event: AdminEvent; onOpen: (id: string) => void }) {
  const t = useDictionary().admin;
  const errorMessage = useAdminErrorMessage();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const [repeat, setRepeat] = useState(false);
  const [count, setCount] = useState('4');
  const [intervalDays, setIntervalDays] = useState('7');
  const [copyChecklist, setCopyChecklist] = useState(true);
  const mutation = useMutation({
    mutationFn: () =>
      authFetch<{ items: AdminEvent[] }>(`/api/admin/events/${event.id}/duplicate`, {
        method: 'POST',
        body: JSON.stringify(repeat ? { count: Number(count), interval_days: Number(intervalDays), copy_checklist: copyChecklist } : { count: 1, interval_days: 0, copy_checklist: copyChecklist }),
      }),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: LIST_KEY });
      showToast(fmt(t.events.duplicated, { count: res.items.length }), 'success');
      if (res.items.length === 1) onOpen(res.items[0].id);
    },
    onError: (error) => showToast(errorMessage(error), 'error'),
  });
  const valid = !repeat || (Number.isInteger(Number(count)) && Number(count) >= 1 && Number(count) <= 12 && Number.isInteger(Number(intervalDays)) && Number(intervalDays) >= 1 && Number(intervalDays) <= 365);

  return (
    <EditorCard title={t.events.duplicateTitle} hint={t.events.duplicateHint}>
      <fieldset className="space-y-3">
        <legend className="sr-only">{t.events.duplicateTitle}</legend>
        <label className="flex items-center gap-3 text-sm font-bold text-black dark:text-white">
          <input type="radio" name={`dup-${event.id}`} className={checkboxClass} checked={!repeat} onChange={() => setRepeat(false)} />
          {t.events.duplicateOnce}
        </label>
        <label className="flex items-center gap-3 text-sm font-bold text-black dark:text-white">
          <input type="radio" name={`dup-${event.id}`} className={checkboxClass} checked={repeat} onChange={() => setRepeat(true)} />
          {t.events.duplicateRepeat}
        </label>
      </fieldset>
      {repeat ? (
        <div className="grid gap-5 md:grid-cols-2">
          <FormField label={t.events.repeatCount} type="number" min={1} max={12} value={count} onChange={(e) => setCount(e.target.value)} />
          <FormField label={t.events.repeatInterval} type="number" min={1} max={365} value={intervalDays} onChange={(e) => setIntervalDays(e.target.value)} />
        </div>
      ) : null}
      <CheckboxField label={t.events.copyChecklist} checked={copyChecklist} onChange={setCopyChecklist} />
      <button type="button" className={secondaryButtonClass} disabled={mutation.isPending || !valid} onClick={() => mutation.mutate()}>
        <Copy size={14} aria-hidden="true" />
        {t.events.duplicate}
      </button>
    </EditorCard>
  );
}

// ---------------------------------------------------------------------------
// Checklist (EVT-025) a směny (EVT-024)
// ---------------------------------------------------------------------------
function useEventSubMutation(eventId: string, path: 'checklist' | 'shifts') {
  const t = useDictionary().admin;
  const errorMessage = useAdminErrorMessage();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ method, body }: { method: 'POST' | 'PATCH' | 'DELETE'; body: Record<string, unknown> }) =>
      authFetch(`/api/admin/events/${eventId}/${path}`, { method, body: JSON.stringify(body) }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: detailKey(eventId) }),
    onError: (error) => showToast(errorMessage(error) || t.errors.server_error, 'error'),
  });
}

function ChecklistSection({ eventId, items, canEdit }: { eventId: string; items: ChecklistItem[]; canEdit: boolean }) {
  const dict = useDictionary();
  const t = dict.admin;
  const mutation = useEventSubMutation(eventId, 'checklist');
  const [phase, setPhase] = useState<ChecklistPhase>('before');
  const [title, setTitle] = useState('');
  const [assignee, setAssignee] = useState('');
  const done = items.filter((i) => i.is_done).length;

  return (
    <EditorCard title={t.events.checklistTitle} hint={items.length ? fmt(t.events.progress, { done, total: items.length }) : undefined}>
      {items.length === 0 ? <p className="text-sm font-medium text-stone-500 dark:text-stone-400">{t.events.checklistEmpty}</p> : null}
      {CHECKLIST_PHASES.map((p) => {
        const list = items.filter((i) => i.phase === p);
        if (!list.length) return null;
        return (
          <div key={p}>
            <h3 className="mb-2 text-xs font-black uppercase tracking-[0.12em] text-green-700 dark:text-green-400">{dict.taxonomy.checklistPhases[p]}</h3>
            <ul className="space-y-2">
              {list.map((item) => (
                <li key={item.id} className="flex items-center justify-between gap-3 rounded-xl border-2 border-black px-4 py-2 dark:border-white">
                  <label className="flex items-center gap-3 text-sm font-bold text-black dark:text-white">
                    <input
                      type="checkbox"
                      className={checkboxClass}
                      checked={item.is_done}
                      disabled={!canEdit || mutation.isPending}
                      onChange={(e) => mutation.mutate({ method: 'PATCH', body: { item_id: item.id, is_done: e.target.checked } })}
                    />
                    <span className={item.is_done ? 'line-through opacity-70' : ''}>{item.title}</span>
                    {item.assignee ? <span className="text-xs font-medium text-stone-500 dark:text-stone-400">({item.assignee})</span> : null}
                  </label>
                  {canEdit ? (
                    <button type="button" className={dangerButtonClass} disabled={mutation.isPending} aria-label={`${t.editor.remove}: ${item.title}`} onClick={() => mutation.mutate({ method: 'DELETE', body: { item_id: item.id } })}>
                      <Trash2 size={14} aria-hidden="true" />
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        );
      })}
      {canEdit ? (
        <div className="grid gap-3 rounded-2xl border-2 border-dashed border-black/40 p-4 md:grid-cols-[10rem_1fr_12rem_auto] md:items-end dark:border-white/40">
          <SelectField label={t.events.checklistNew} value={phase} onChange={setPhase} options={CHECKLIST_PHASES.map((p) => ({ value: p, label: dict.taxonomy.checklistPhases[p] }))} />
          <FormField label={t.editor.title} value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
          <FormField label={t.events.assignee} value={assignee} maxLength={120} onChange={(e) => setAssignee(e.target.value)} />
          <button
            type="button"
            className={smallButtonClass}
            disabled={!title.trim() || mutation.isPending}
            onClick={() =>
              mutation.mutate(
                { method: 'POST', body: { phase, title: title.trim(), assignee: assignee.trim(), position: items.filter((i) => i.phase === phase).length } },
                {
                  onSuccess: () => {
                    setTitle('');
                    setAssignee('');
                  },
                },
              )
            }
          >
            <Plus size={14} aria-hidden="true" />
            {t.editor.add}
          </button>
        </div>
      ) : null}
    </EditorCard>
  );
}

function ShiftsSection({ eventId, items, canEdit }: { eventId: string; items: OrganizerShift[]; canEdit: boolean }) {
  const t = useDictionary().admin;
  const lang = useLang();
  const mutation = useEventSubMutation(eventId, 'shifts');
  const [role, setRole] = useState('');
  const [person, setPerson] = useState('');
  const [from, setFrom] = useState<string | null>(null);
  const [to, setTo] = useState<string | null>(null);
  const [note, setNote] = useState('');

  return (
    <EditorCard title={t.events.shiftsTitle}>
      {items.length === 0 ? (
        <p className="text-sm font-medium text-stone-500 dark:text-stone-400">{t.events.shiftsEmpty}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[36rem] text-left text-sm">
            <thead>
              <tr className="border-b-2 border-black text-[11px] font-black uppercase tracking-[0.12em] text-stone-600 dark:border-white dark:text-stone-300">
                <th scope="col" className="py-2 pr-4">{t.events.shiftRole}</th>
                <th scope="col" className="py-2 pr-4">{t.events.shiftPerson}</th>
                <th scope="col" className="py-2 pr-4">{t.events.shiftFrom}</th>
                <th scope="col" className="py-2 pr-4">{t.events.shiftTo}</th>
                <th scope="col" className="py-2 pr-4">{t.events.shiftNote}</th>
                <th scope="col" className="py-2"><span className="sr-only">{t.editor.remove}</span></th>
              </tr>
            </thead>
            <tbody>
              {items.map((s) => (
                <tr key={s.id} className="border-b border-stone-200 last:border-0 dark:border-stone-800">
                  <td className="py-2 pr-4 font-bold text-black dark:text-white">{s.role}</td>
                  <td className="py-2 pr-4 text-stone-700 dark:text-stone-300">{s.person_name}</td>
                  <td className="py-2 pr-4 text-stone-700 dark:text-stone-300">{s.starts_at ? formatDateTime(s.starts_at, lang) : ''}</td>
                  <td className="py-2 pr-4 text-stone-700 dark:text-stone-300">{s.ends_at ? formatDateTime(s.ends_at, lang) : ''}</td>
                  <td className="py-2 pr-4 text-stone-700 dark:text-stone-300">{s.note}</td>
                  <td className="py-2 text-right">
                    {canEdit ? (
                      <button type="button" className={dangerButtonClass} disabled={mutation.isPending} aria-label={`${t.editor.remove}: ${s.role}`} onClick={() => mutation.mutate({ method: 'DELETE', body: { shift_id: s.id } })}>
                        <Trash2 size={14} aria-hidden="true" />
                      </button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {canEdit ? (
        <div className="space-y-4 rounded-2xl border-2 border-dashed border-black/40 p-4 dark:border-white/40">
          <div className="grid gap-3 md:grid-cols-2">
            <FormField label={t.events.shiftRole} value={role} maxLength={80} onChange={(e) => setRole(e.target.value)} />
            <FormField label={t.events.shiftPerson} value={person} maxLength={120} onChange={(e) => setPerson(e.target.value)} />
            <DateTimeField label={t.events.shiftFrom} value={from} onChange={setFrom} />
            <DateTimeField label={t.events.shiftTo} value={to} onChange={setTo} />
          </div>
          <FormField label={t.events.shiftNote} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
          <button
            type="button"
            className={smallButtonClass}
            disabled={!role.trim() || mutation.isPending || (!!from && !!to && Date.parse(to) < Date.parse(from))}
            onClick={() =>
              mutation.mutate(
                { method: 'POST', body: { role: role.trim(), person_name: person.trim(), starts_at: from, ends_at: to, note: note.trim() } },
                {
                  onSuccess: () => {
                    setRole('');
                    setPerson('');
                    setFrom(null);
                    setTo(null);
                    setNote('');
                  },
                },
              )
            }
          >
            <Plus size={14} aria-hidden="true" />
            {t.events.addShift}
          </button>
        </div>
      ) : null}
    </EditorCard>
  );
}
