'use client';

import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CalendarPlus, Pencil, Trash2, Wand2 } from 'lucide-react';
import CalendarBoard from '@/app/components/calendar/CalendarBoard';
import CalendarFilterBar from '@/app/components/calendar/CalendarFilterBar';
import CalendarItemDetail from '@/app/components/calendar/CalendarItemDetail';
import Notice from '@/app/components/ui/Notice';
import { checkboxClass, dangerButtonClass, inputClass, labelClass, primaryButtonClass, secondaryButtonClass, smallButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { useToast } from '@/app/context/ToastContext';
import { authFetch } from '@/lib/auth-fetch';
import {
  addDays,
  applyFilters,
  CALENDAR_AUDIENCES,
  CALENDAR_CATEGORIES,
  CALENDAR_ROOMS,
  CALENDAR_SCOPES,
  CALENDAR_TEAMS,
  dateWarnings,
  daysBetween,
  EMPTY_FILTERS,
  entryToItem,
  findCollisions,
  formatItemRange,
  itemTitle,
  normalizeEntry,
  shiftMonth,
  sortItems,
  todayPrague,
  type CalendarAudience,
  type CalendarCategory,
  type CalendarEntry,
  type CalendarFilters,
  type CalendarItem,
  type CalendarRoomKey,
  type CalendarScope,
  type CalendarTeam,
  type CalendarView,
} from '@/lib/calendar';
import { parseQuickText } from '@/lib/calendar-parse';
import { fmt } from '@/lib/format';
import { useAdminErrorMessage } from '../useAdminErrorMessage';
import CalendarImports from './CalendarImports';
import { Bilingual, CheckboxField, EditorCard, SelectField, TextArea } from './editor';
import { LoadError, Loading, cardClass } from './shared';

type Section = 'entries' | 'imports';

/** Záložka Kalendář (modul calendar): položky a importy. Import vyžaduje oprávnění 'edit'. */
export default function CalendarTab({ canEdit }: { canEdit: boolean }) {
  const t = useDictionary().admin.calendar;
  const [active, setActive] = useState<Section>('entries');
  const pill = (on: boolean) =>
    `inline-flex items-center gap-2 rounded-xl border-2 px-4 py-2 text-[11px] font-black uppercase tracking-[0.1em] transition focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500 ${
      on
        ? 'border-green-600 bg-green-600 text-white dark:border-green-500 dark:bg-green-500 dark:text-black'
        : 'border-black bg-white text-black hover:border-green-600 hover:text-green-700 dark:border-white dark:bg-black dark:text-white dark:hover:border-green-500 dark:hover:text-green-400'
    }`;
  return (
    <div className="space-y-6">
      <div role="group" aria-label={t.sectionsLabel} className="flex flex-wrap gap-2">
        {(['entries', 'imports'] as const).map((s) => (
          <button key={s} type="button" aria-pressed={active === s} onClick={() => setActive(s)} className={pill(active === s)}>
            {t.sections[s]}
          </button>
        ))}
      </div>
      {active === 'entries' ? <CalendarEntriesAdmin canEdit={canEdit} /> : <CalendarImports canEdit={canEdit} />}
    </div>
  );
}

export type EntryForm = {
  id?: string;
  title_cs: string;
  title_en: string;
  description_cs: string;
  description_en: string;
  category: CalendarCategory;
  scope: CalendarScope;
  audience: CalendarAudience;
  team: CalendarTeam | null;
  location: string;
  room_key: CalendarRoomKey | null;
  start_day: string;
  end_day: string;
  start_time: string | null;
  end_time: string | null;
  is_tentative: boolean;
  is_background: boolean;
  tags: string;
  url: string;
};

function emptyForm(day: string): EntryForm {
  return {
    title_cs: '',
    title_en: '',
    description_cs: '',
    description_en: '',
    category: 'event',
    scope: 'pupen',
    audience: 'internal',
    team: null,
    location: '',
    room_key: null,
    start_day: day,
    end_day: day,
    start_time: null,
    end_time: null,
    is_tentative: false,
    is_background: false,
    tags: '',
    url: '',
  };
}

function entryToForm(entry: CalendarEntry): EntryForm | null {
  const item = entryToItem(entry);
  if (!item) return null;
  return {
    id: entry.id,
    title_cs: entry.title_cs,
    title_en: entry.title_en,
    description_cs: entry.description_cs,
    description_en: entry.description_en,
    category: entry.category,
    scope: entry.scope,
    audience: entry.audience,
    team: entry.team,
    location: entry.location,
    room_key: entry.room_key,
    start_day: item.startDay,
    end_day: item.endDay,
    start_time: item.startTime,
    end_time: item.endTime,
    is_tentative: entry.is_tentative,
    is_background: entry.is_background,
    tags: entry.tags.join(', '),
    url: entry.url ?? '',
  };
}

function formBody(f: EntryForm) {
  return JSON.stringify({
    title_cs: f.title_cs.trim(),
    title_en: f.title_en.trim(),
    description_cs: f.description_cs.trim(),
    description_en: f.description_en.trim(),
    category: f.category,
    scope: f.scope,
    audience: f.audience,
    team: f.team,
    location: f.location.trim(),
    room_key: f.room_key,
    start_day: f.start_day,
    end_day: f.end_day < f.start_day ? f.start_day : f.end_day,
    start_time: f.start_time || null,
    end_time: f.start_time ? f.end_time || null : null,
    is_tentative: f.is_tentative,
    is_background: f.is_background,
    tags: f.tags
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 10),
    url: f.url.trim() || null,
  });
}

type EntriesResponse = { from: string; to: string; entries: Record<string, unknown>[]; events: CalendarItem[]; canEdit: boolean };

function CalendarEntriesAdmin({ canEdit }: { canEdit: boolean }) {
  const dict = useDictionary();
  const lang = useLang();
  const t = dict.admin.calendar;
  const errorMessage = useAdminErrorMessage();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const today = useMemo(() => todayPrague(), []);
  const [view, setView] = useState<CalendarView>('month');
  const [anchor, setAnchor] = useState(today);
  const [filters, setFilters] = useState<CalendarFilters>(EMPTY_FILTERS);
  const [form, setForm] = useState<EntryForm | null>(null);
  const [open, setOpen] = useState<CalendarItem | null>(null);
  const [quick, setQuick] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const quickId = React.useId();

  // Okno: měsíc před až dva měsíce po zobrazeném měsíci (při posunu se načte další okno).
  const month = anchor.slice(0, 7);
  const from = `${shiftMonth(month, -1)}-01`;
  const to = addDays(`${shiftMonth(month, 3)}-01`, -1);
  const queryKey = ['admin', 'calendar', 'entries', from, to];
  const query = useQuery({ queryKey, queryFn: () => authFetch<EntriesResponse>(`/api/admin/calendar/entries?from=${from}&to=${to}&lang=${lang}`) });
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['admin', 'calendar', 'entries'] });

  const entries = useMemo(() => (query.data?.entries ?? []).map((row) => normalizeEntry(row)), [query.data]);
  const entryById = useMemo(() => new Map(entries.map((e) => [e.id, e])), [entries]);
  const allItems = useMemo(
    () => sortItems([...entries.map(entryToItem).filter((i): i is CalendarItem => i !== null), ...(query.data?.events ?? [])]),
    [entries, query.data],
  );
  const visible = useMemo(() => applyFilters(allItems, { ...filters, archive: true }, today), [allItems, filters, today]);
  const agenda = useMemo(() => applyFilters(allItems, filters, today), [allItems, filters, today]);
  const collisions = useMemo(() => findCollisions(allItems), [allItems]);
  const collisionMap = useMemo(() => {
    const map = new Map<string, 'room' | 'time'>();
    for (const c of collisions) {
      map.set(c.a, c.reason);
      map.set(c.b, c.reason);
    }
    return map;
  }, [collisions]);
  const itemByKey = useMemo(() => new Map(allItems.map((i) => [i.key, i])), [allItems]);
  const tags = useMemo(() => [...new Set(allItems.flatMap((i) => i.tags))].sort(), [allItems]);
  const ownItems = useMemo(() => agenda.filter((i) => i.source === 'calendar'), [agenda]);

  const showWarnings = (warnings: unknown) => {
    if (Array.isArray(warnings) && warnings.length) {
      const map = dict.calendar.warnings as Record<string, string>;
      showToast(warnings.map((w) => map[String(w)] ?? String(w)).join(' '), 'error');
    }
  };

  const save = useMutation({
    mutationFn: (f: EntryForm) =>
      f.id
        ? authFetch<{ warnings: string[] }>(`/api/admin/calendar/entries/${f.id}`, { method: 'PATCH', body: formBody(f) })
        : authFetch<{ warnings: string[] }>('/api/admin/calendar/entries', { method: 'POST', body: formBody(f) }),
    onSuccess: (res) => {
      showToast(t.saved, 'success');
      showWarnings(res.warnings);
      setForm(null);
      refresh();
    },
    onError: (e) => showToast(errorMessage(e), 'error'),
  });
  const move = useMutation({
    mutationFn: (f: EntryForm) => authFetch(`/api/admin/calendar/entries/${f.id}`, { method: 'PATCH', body: formBody(f) }),
    onSuccess: () => {
      showToast(t.moved, 'success');
      refresh();
    },
    onError: (e) => showToast(errorMessage(e), 'error'),
  });
  const remove = useMutation({
    mutationFn: (id: string) => authFetch(`/api/admin/calendar/entries/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      showToast(t.deleted, 'success');
      setOpen(null);
      refresh();
    },
    onError: (e) => showToast(errorMessage(e), 'error'),
  });
  const bulk = useMutation({
    mutationFn: (body: { action: string; value?: string | null }) =>
      authFetch<{ affected: number }>('/api/admin/calendar/entries/bulk', { method: 'POST', body: JSON.stringify({ ids: [...selected], ...body }) }),
    onSuccess: (res) => {
      showToast(fmt(t.bulkDone, { count: res.affected }), 'success');
      setSelected(new Set());
      refresh();
    },
    onError: (e) => showToast(errorMessage(e), 'error'),
  });

  const onMove = (item: CalendarItem, day: string) => {
    const entry = entryById.get(item.id);
    const base = entry ? entryToForm(entry) : null;
    if (!base) return;
    const delta = daysBetween(item.startDay, day);
    move.mutate({ ...base, start_day: day, end_day: addDays(base.end_day, delta) });
  };

  const runQuick = () => {
    const draft = parseQuickText(quick, today);
    if (!draft) {
      showToast(t.quickAddFailed, 'error');
      return;
    }
    setForm({
      ...emptyForm(draft.startDay),
      title_cs: draft.title,
      category: draft.category,
      room_key: draft.room_key,
      location: draft.room_key ? '' : draft.location,
      start_day: draft.startDay,
      end_day: draft.endDay,
      start_time: draft.startTime,
      end_time: draft.endTime,
      is_tentative: draft.is_tentative,
    });
    setQuick('');
  };

  const openEntry = open?.source === 'calendar' ? entryById.get(open.id) : undefined;

  return (
    <div className="space-y-6">
      <EditorCard
        title={t.title}
        hint={t.hint}
        actions={
          canEdit && !form ? (
            <button type="button" className={primaryButtonClass} onClick={() => setForm(emptyForm(anchor))}>
              <CalendarPlus size={16} aria-hidden="true" />
              {t.add}
            </button>
          ) : null
        }
      >
        {!canEdit ? <Notice tone="info">{dict.admin.states.readOnly}</Notice> : null}
        {canEdit && !form ? (
          <form
            className="flex flex-col gap-2 sm:flex-row sm:items-end"
            onSubmit={(e) => {
              e.preventDefault();
              runQuick();
            }}
          >
            <div className="flex-1">
              <label htmlFor={quickId} className={labelClass}>
                {t.quickAddLabel}
              </label>
              <input id={quickId} value={quick} maxLength={300} placeholder={t.quickAddPlaceholder} onChange={(e) => setQuick(e.target.value)} className={inputClass} />
            </div>
            <button type="submit" className={secondaryButtonClass} disabled={!quick.trim()}>
              <Wand2 size={14} aria-hidden="true" />
              {t.quickAddButton}
            </button>
          </form>
        ) : null}
        {form ? <EntryFormView initial={form} saving={save.isPending} today={today} onCancel={() => setForm(null)} onSave={(f) => save.mutate(f)} /> : null}
      </EditorCard>

      <CalendarFilterBar filters={filters} onChange={setFilters} availableTags={tags} />

      {query.isPending ? (
        <Loading />
      ) : query.isError ? (
        <LoadError message={errorMessage(query.error)} onRetry={() => void query.refetch()} />
      ) : (
        <>
          <section className={cardClass}>
            {canEdit ? <p className="mb-3 text-xs font-medium text-stone-500 dark:text-stone-400">{t.dragHint}</p> : null}
            <CalendarBoard
              items={visible}
              agendaItems={agenda}
              view={view}
              onViewChange={setView}
              anchor={anchor}
              onAnchorChange={setAnchor}
              today={today}
              onOpen={setOpen}
              canDrag={(i) => canEdit && i.source === 'calendar'}
              onMove={canEdit ? onMove : undefined}
              collisions={collisionMap}
            />
          </section>

          {collisions.length ? (
            <section className={`${cardClass} space-y-3`} aria-labelledby="calendar-collisions">
              <h2 id="calendar-collisions" className="flex items-center gap-2 text-base font-extrabold text-red-700 dark:text-red-400">
                <AlertTriangle size={18} aria-hidden="true" />
                {fmt(t.collisionsTitle, { count: collisions.length })}
              </h2>
              <ul className="space-y-2 text-sm font-medium text-black dark:text-white">
                {collisions.slice(0, 30).map((c) => {
                  const a = itemByKey.get(c.a);
                  const b = itemByKey.get(c.b);
                  if (!a || !b) return null;
                  return (
                    <li key={`${c.a}-${c.b}`}>
                      <span className="font-black">{c.reason === 'room' ? dict.calendar.collisionRoom : dict.calendar.collisionTime}:</span> {itemTitle(a, lang)} ({formatItemRange(a, lang)}) × {itemTitle(b, lang)} ({formatItemRange(b, lang)})
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : null}

          <EntryList items={ownItems} selected={selected} setSelected={setSelected} canEdit={canEdit} onOpen={setOpen} bulk={(action, value) => bulk.mutate({ action, value })} busy={bulk.isPending} />
        </>
      )}

      <CalendarItemDetail
        item={open}
        onClose={() => setOpen(null)}
        showAudience
        actions={
          open?.source === 'event' ? (
            <p className="w-full text-xs font-medium text-stone-500 dark:text-stone-400">{t.eventReadOnly}</p>
          ) : canEdit && openEntry ? (
            <>
              <button
                type="button"
                className={secondaryButtonClass}
                onClick={() => {
                  const f = entryToForm(openEntry);
                  setOpen(null);
                  if (f) setForm(f);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
              >
                <Pencil size={14} aria-hidden="true" />
                {t.edit}
              </button>
              <button type="button" className={dangerButtonClass} disabled={remove.isPending} onClick={() => window.confirm(fmt(t.confirmDelete, { title: openEntry.title_cs })) && remove.mutate(openEntry.id)}>
                <Trash2 size={14} aria-hidden="true" />
                {t.delete}
              </button>
            </>
          ) : null
        }
      />
    </div>
  );
}

function EntryList({
  items,
  selected,
  setSelected,
  canEdit,
  onOpen,
  bulk,
  busy,
}: {
  items: CalendarItem[];
  selected: Set<string>;
  setSelected: (s: Set<string>) => void;
  canEdit: boolean;
  onOpen: (i: CalendarItem) => void;
  bulk: (action: 'delete' | 'set_category' | 'set_audience' | 'set_team', value?: string | null) => void;
  busy: boolean;
}) {
  const dict = useDictionary();
  const lang = useLang();
  const t = dict.admin.calendar;
  const c = dict.calendar;
  const toggle = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelected(next);
  };
  const bulkSelect = (label: string, options: { value: string; label: string }[], action: 'set_category' | 'set_audience' | 'set_team') => (
    <select
      aria-label={label}
      value=""
      disabled={busy}
      onChange={(e) => {
        if (e.target.value) bulk(action, e.target.value === '__none' ? null : e.target.value);
      }}
      className="rounded-xl border-2 border-black bg-white px-3 py-2 text-[11px] font-black uppercase tracking-[0.08em] text-black dark:border-white dark:bg-black dark:text-white"
    >
      <option value="">{label}</option>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );

  return (
    <section className={`${cardClass} space-y-4`} aria-labelledby="calendar-list">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="calendar-list" className="text-base font-extrabold text-black dark:text-white">
          {fmt(t.listTitle, { count: items.length })}
        </h2>
        {canEdit && items.length ? (
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={smallButtonClass} onClick={() => setSelected(new Set(items.map((i) => i.id)))}>
              {t.selectAll}
            </button>
            {selected.size ? (
              <>
                <span className="text-xs font-black text-black dark:text-white">{fmt(t.selected, { count: selected.size })}</span>
                <button type="button" className={smallButtonClass} onClick={() => setSelected(new Set())}>
                  {t.clearSelection}
                </button>
                {bulkSelect(t.bulkCategory, CALENDAR_CATEGORIES.map((v) => ({ value: v, label: c.categories[v] })), 'set_category')}
                {bulkSelect(t.bulkAudience, CALENDAR_AUDIENCES.map((v) => ({ value: v, label: c.audiences[v] })), 'set_audience')}
                {bulkSelect(t.bulkTeam, [{ value: '__none', label: t.teamNone }, ...CALENDAR_TEAMS.map((v) => ({ value: v, label: c.teams[v] }))], 'set_team')}
                <button type="button" className={dangerButtonClass} disabled={busy} onClick={() => window.confirm(fmt(t.confirmBulkDelete, { count: selected.size })) && bulk('delete')}>
                  <Trash2 size={14} aria-hidden="true" />
                  {t.bulkDelete}
                </button>
              </>
            ) : null}
          </div>
        ) : null}
      </div>
      {items.length ? (
        <ul className="divide-y-2 divide-black/10 dark:divide-white/15">
          {items.map((item) => (
            <li key={item.key} className="flex items-center gap-3 py-2">
              {canEdit ? (
                <input type="checkbox" className={checkboxClass} checked={selected.has(item.id)} onChange={() => toggle(item.id)} aria-label={fmt(t.select, { title: itemTitle(item, lang) })} />
              ) : null}
              <button type="button" onClick={() => onOpen(item)} className="grid min-w-0 flex-1 gap-1 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500 sm:grid-cols-[12rem_minmax(0,1fr)_9rem]">
                <span className="text-xs font-black tabular-nums text-stone-600 dark:text-stone-300">{formatItemRange(item, lang)}</span>
                <span className="truncate text-sm font-extrabold text-black dark:text-white">
                  {item.is_tentative ? '? ' : ''}
                  {itemTitle(item, lang)}
                </span>
                <span className="text-[10px] font-black uppercase tracking-[0.08em] text-green-700 dark:text-green-400">
                  {c.categories[item.category]} · {c.audiences[item.audience]}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm font-bold text-stone-500 dark:text-stone-400">{t.listEmpty}</p>
      )}
    </section>
  );
}

function EntryFormView({ initial, saving, today, onCancel, onSave }: { initial: EntryForm; saving: boolean; today: string; onCancel: () => void; onSave: (f: EntryForm) => void }) {
  const dict = useDictionary();
  const t = dict.admin.calendar;
  const c = dict.calendar;
  const [form, setForm] = useState<EntryForm>(initial);
  const id = React.useId();
  const set = <K extends keyof EntryForm>(key: K, value: EntryForm[K]) => setForm((f) => ({ ...f, [key]: value }));
  const warnings = dateWarnings(form.start_day, form.end_day < form.start_day ? form.start_day : form.end_day, today).filter((w) => w !== 'in_past' || !form.id);

  return (
    <form
      className="space-y-5 rounded-2xl border-2 border-black p-5 dark:border-white"
      onSubmit={(e) => {
        e.preventDefault();
        onSave(form);
      }}
    >
      <p className="text-sm font-extrabold text-black dark:text-white">{form.id ? t.edit : t.add}</p>
      <Bilingual>
        <div>
          <label htmlFor={`${id}-tcs`} className={labelClass}>
            {t.titleCs}
          </label>
          <input id={`${id}-tcs`} required maxLength={200} value={form.title_cs} onChange={(e) => set('title_cs', e.target.value)} className={inputClass} />
        </div>
        <div>
          <label htmlFor={`${id}-ten`} className={labelClass}>
            {t.titleEn}
          </label>
          <input id={`${id}-ten`} maxLength={200} value={form.title_en} onChange={(e) => set('title_en', e.target.value)} className={inputClass} />
        </div>
      </Bilingual>
      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <label htmlFor={`${id}-sd`} className={labelClass}>
            {t.startDay}
          </label>
          <input id={`${id}-sd`} type="date" required value={form.start_day} onChange={(e) => set('start_day', e.target.value)} className={inputClass} />
        </div>
        <div>
          <label htmlFor={`${id}-st`} className={labelClass}>
            {t.startTime}
          </label>
          <input id={`${id}-st`} type="time" value={form.start_time ?? ''} onChange={(e) => set('start_time', e.target.value || null)} className={inputClass} aria-describedby={`${id}-th`} />
        </div>
        <div>
          <label htmlFor={`${id}-ed`} className={labelClass}>
            {t.endDay}
          </label>
          <input id={`${id}-ed`} type="date" required min={form.start_day} value={form.end_day} onChange={(e) => set('end_day', e.target.value)} className={inputClass} />
        </div>
        <div>
          <label htmlFor={`${id}-et`} className={labelClass}>
            {t.endTime}
          </label>
          <input id={`${id}-et`} type="time" disabled={!form.start_time} value={form.end_time ?? ''} onChange={(e) => set('end_time', e.target.value || null)} className={inputClass} />
        </div>
      </div>
      <p id={`${id}-th`} className="-mt-3 text-xs font-medium text-stone-500 dark:text-stone-400">
        {t.timeHint} · Europe/Prague
      </p>
      {warnings.length ? (
        <Notice tone="error">
          {t.warningsTitle}: {warnings.map((w) => c.warnings[w]).join(' ')}
        </Notice>
      ) : null}
      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
        <SelectField label={c.category} value={form.category} options={CALENDAR_CATEGORIES.map((v) => ({ value: v, label: c.categories[v] }))} onChange={(v) => set('category', v)} />
        <SelectField label={c.scope} value={form.scope} options={CALENDAR_SCOPES.map((v) => ({ value: v, label: c.scopes[v] }))} onChange={(v) => set('scope', v)} />
        <SelectField label={c.audience} value={form.audience} options={CALENDAR_AUDIENCES.map((v) => ({ value: v, label: c.audiences[v] }))} onChange={(v) => set('audience', v)} />
        <SelectField
          label={t.team}
          value={form.team ?? ''}
          options={[{ value: '', label: t.teamNone }, ...CALENDAR_TEAMS.map((v) => ({ value: v, label: c.teams[v] }))]}
          onChange={(v) => set('team', (v || null) as CalendarTeam | null)}
        />
      </div>
      <div className="grid gap-5 sm:grid-cols-2">
        <SelectField
          label={t.room}
          value={form.room_key ?? ''}
          options={[{ value: '', label: t.roomNone }, ...CALENDAR_ROOMS.map((r) => ({ value: r.key, label: r.label }))]}
          onChange={(v) => set('room_key', (v || null) as CalendarRoomKey | null)}
        />
        <div>
          <label htmlFor={`${id}-loc`} className={labelClass}>
            {t.location}
          </label>
          <input id={`${id}-loc`} maxLength={200} value={form.location} onChange={(e) => set('location', e.target.value)} className={inputClass} />
        </div>
      </div>
      <Bilingual>
        <TextArea label={t.descriptionCs} value={form.description_cs} maxLength={4000} onChange={(v) => set('description_cs', v)} />
        <TextArea label={t.descriptionEn} value={form.description_en} maxLength={4000} onChange={(v) => set('description_en', v)} />
      </Bilingual>
      <div className="grid gap-5 sm:grid-cols-2">
        <div>
          <label htmlFor={`${id}-tags`} className={labelClass}>
            {t.tags}
          </label>
          <input id={`${id}-tags`} maxLength={400} value={form.tags} onChange={(e) => set('tags', e.target.value)} className={inputClass} aria-describedby={`${id}-tags-h`} />
          <p id={`${id}-tags-h`} className="mt-2 text-xs font-medium text-stone-500 dark:text-stone-400">
            {t.tagsHint}
          </p>
        </div>
        <div>
          <label htmlFor={`${id}-url`} className={labelClass}>
            {t.url}
          </label>
          <input id={`${id}-url`} maxLength={500} pattern="(https://|/)\S*" value={form.url} onChange={(e) => set('url', e.target.value)} className={inputClass} aria-describedby={`${id}-url-h`} />
          <p id={`${id}-url-h`} className="mt-2 text-xs font-medium text-stone-500 dark:text-stone-400">
            {t.urlHint}
          </p>
        </div>
      </div>
      <div className="space-y-3">
        <CheckboxField label={t.tentative} checked={form.is_tentative} onChange={(v) => set('is_tentative', v)} />
        <CheckboxField label={t.background} checked={form.is_background} onChange={(v) => set('is_background', v)} />
      </div>
      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        <button type="button" className={secondaryButtonClass} onClick={onCancel}>
          {t.cancel}
        </button>
        <button type="submit" className={primaryButtonClass} disabled={saving}>
          {saving ? t.saving : t.save}
        </button>
      </div>
    </form>
  );
}
