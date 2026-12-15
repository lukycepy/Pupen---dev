'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowLeft, ArrowUp, CalendarPlus, Copy, ExternalLink, Plus, Save, Trash2, X } from 'lucide-react';
import PollResults from '@/app/components/polls/PollResults';
import Notice from '@/app/components/ui/Notice';
import { dangerButtonClass, inputClass, labelClass, linkClass, primaryButtonClass, secondaryButtonClass, smallButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { useToast } from '@/app/context/ToastContext';
import { authFetch } from '@/lib/auth-fetch';
import { fmt } from '@/lib/format';
import {
  POLL_AUDIENCES,
  POLL_KINDS,
  POLL_MAX_OPTIONS,
  POLL_RESULTS,
  POLL_STATUSES,
  POLL_VOTE_MODES,
  isPollFinished,
  isPollOpen,
  pollTitle,
  scaleOptions,
  type Poll,
  type PollKind,
  type PollOption,
  type PollTally,
} from '@/lib/polls';
import { useAdminErrorMessage } from '../useAdminErrorMessage';
import { Bilingual, CheckboxField, DateTimeField, EditorCard, ImageField, SelectField, StatusPill, TextArea } from './editor';
import { LoadError, Loading, formatDateTime } from './shared';

type OptionDraft = { key: string; id?: string; label_cs: string; label_en: string; image_url: string | null; starts_at: string | null; ends_at: string | null };
type Draft = Omit<Poll, 'id' | 'created_at' | 'updated_at' | 'calendar_entry_id'> & { options: OptionDraft[] };

let keySeq = 0;
const nextKey = () => `o${++keySeq}`;

function slugify(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 70);
}

/** Veřejné ankety v adminu: seznam, editor, průběžné výsledky, export a převod termínu do kalendáře. */
export default function PollsTab({ canEdit, canEditCalendar }: { canEdit: boolean; canEditCalendar: boolean }) {
  const [openId, setOpenId] = useState<string | 'new' | null>(null);
  if (openId) return <PollEditor id={openId} canEdit={canEdit} canEditCalendar={canEditCalendar} onBack={() => setOpenId(null)} onCreated={(id) => setOpenId(id)} />;
  return <PollList canEdit={canEdit} onOpen={setOpenId} />;
}

function statusTone(poll: Poll): 'green' | 'amber' | 'neutral' {
  if (isPollOpen(poll)) return 'green';
  if (isPollFinished(poll)) return 'neutral';
  return 'amber';
}

function PollList({ canEdit, onOpen }: { canEdit: boolean; onOpen: (id: string | 'new') => void }) {
  const dict = useDictionary();
  const lang = useLang();
  const t = dict.admin.polls;
  const errorMessage = useAdminErrorMessage();
  const query = useQuery({ queryKey: ['admin', 'polls'], queryFn: () => authFetch<{ items: Poll[] }>('/api/admin/polls') });
  if (query.isPending) return <Loading />;
  if (query.isError) return <LoadError message={errorMessage(query.error)} onRetry={() => void query.refetch()} />;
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
      {query.data.items.length ? (
        <ul className="divide-y-2 divide-black/10 dark:divide-white/15">
          {query.data.items.map((p) => (
            <li key={p.id}>
              <button type="button" onClick={() => onOpen(p.id)} className="flex w-full flex-wrap items-center justify-between gap-3 py-3 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500">
                <span className="min-w-0">
                  <span className="block font-extrabold text-black dark:text-white">{pollTitle(p, lang)}</span>
                  <span className="block text-xs font-medium text-stone-500 dark:text-stone-400">
                    {dict.pollsPage.kinds[p.kind]} · /{p.slug} · {formatDateTime(p.created_at, lang)}
                  </span>
                </span>
                <StatusPill tone={statusTone(p)}>{isPollOpen(p) ? t.statuses.open : isPollFinished(p) ? t.statuses.closed : t.statuses[p.status === 'open' ? 'scheduled' : p.status]}</StatusPill>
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

function emptyDraft(): Draft {
  return {
    slug: '',
    title_cs: '',
    title_en: '',
    description_cs: '',
    description_en: '',
    kind: 'choice',
    audience: 'public',
    vote_mode: 'device',
    multiple: false,
    max_choices: 1,
    results_visibility: 'after_vote',
    status: 'draft',
    opens_at: null,
    closes_at: null,
    options: [
      { key: nextKey(), label_cs: '', label_en: '', image_url: null, starts_at: null, ends_at: null },
      { key: nextKey(), label_cs: '', label_en: '', image_url: null, starts_at: null, ends_at: null },
    ],
  };
}

function toDraft(poll: Poll & { options: PollOption[] }): Draft {
  const { id: _id, created_at: _c, updated_at: _u, calendar_entry_id: _e, options, ...rest } = poll;
  void _id;
  void _c;
  void _u;
  void _e;
  return { ...rest, options: options.map((o) => ({ key: nextKey(), id: o.id, label_cs: o.label_cs, label_en: o.label_en, image_url: o.image_url, starts_at: o.starts_at, ends_at: o.ends_at })) };
}

function PollEditor({ id, canEdit, canEditCalendar, onBack, onCreated }: { id: string | 'new'; canEdit: boolean; canEditCalendar: boolean; onBack: () => void; onCreated: (id: string) => void }) {
  const dict = useDictionary();
  const lang = useLang();
  const t = dict.admin.polls;
  const p = dict.pollsPage;
  const errorMessage = useAdminErrorMessage();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const isNew = id === 'new';
  const query = useQuery({
    queryKey: ['admin', 'polls', id],
    queryFn: () => authFetch<{ poll: Poll & { options: PollOption[] }; tally: PollTally }>(`/api/admin/polls/${id}`),
    enabled: !isNew,
  });
  const [draft, setDraft] = useState<Draft | null>(isNew ? emptyDraft() : null);
  const [loadedAt, setLoadedAt] = useState<string | null>(null);
  if (!isNew && query.data && loadedAt !== query.data.poll.updated_at) {
    setLoadedAt(query.data.poll.updated_at);
    setDraft(toDraft(query.data.poll));
  }
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['admin', 'polls'] });

  const save = useMutation({
    mutationFn: () => {
      if (!draft) throw new Error('no_draft');
      const body = JSON.stringify({ ...draft, options: draft.options.map(({ key: _k, ...o }) => (void _k, o)) });
      return isNew ? authFetch<{ id: string }>('/api/admin/polls', { method: 'POST', body }) : authFetch<{ id?: string }>(`/api/admin/polls/${id}`, { method: 'PATCH', body });
    },
    onSuccess: (res) => {
      showToast(t.saved, 'success');
      refresh();
      if (isNew && res.id) onCreated(res.id);
    },
    onError: (e) => showToast(errorMessage(e), 'error'),
  });
  const remove = useMutation({
    mutationFn: () => authFetch(`/api/admin/polls/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      showToast(t.deleted, 'success');
      refresh();
      onBack();
    },
    onError: (e) => showToast(errorMessage(e), 'error'),
  });
  const duplicate = useMutation({
    mutationFn: () => authFetch<{ id: string }>(`/api/admin/polls/${id}/duplicate`, { method: 'POST' }),
    onSuccess: (res) => {
      showToast(t.duplicated, 'success');
      refresh();
      onCreated(res.id);
    },
    onError: (e) => showToast(errorMessage(e), 'error'),
  });
  const toCalendar = useMutation({
    mutationFn: () => authFetch(`/api/admin/polls/${id}/calendar`, { method: 'POST' }),
    onSuccess: () => {
      showToast(t.calendarCreated, 'success');
      refresh();
    },
    onError: (e) => showToast(errorMessage(e), 'error'),
  });

  if (!isNew && query.isPending) return <Loading />;
  if (!isNew && query.isError) return <LoadError message={errorMessage(query.error)} onRetry={() => void query.refetch()} />;
  if (!draft) return <Loading />;

  const poll = query.data?.poll;
  const tally = query.data?.tally;
  const locked = (tally?.voters ?? 0) > 0;
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => (d ? { ...d, [key]: value } : d));
  const setOption = (key: string, patch: Partial<OptionDraft>) => setDraft((d) => (d ? { ...d, options: d.options.map((o) => (o.key === key ? { ...o, ...patch } : o)) } : d));
  const moveOption = (index: number, dir: -1 | 1) =>
    setDraft((d) => {
      if (!d) return d;
      const list = [...d.options];
      const target = index + dir;
      if (target < 0 || target >= list.length) return d;
      [list[index], list[target]] = [list[target], list[index]];
      return { ...d, options: list };
    });
  const setKind = (kind: PollKind) =>
    setDraft((d) => {
      if (!d) return d;
      if (kind !== 'scale') return { ...d, kind };
      const labels = { cs: t.scaleLabelsCs, en: t.scaleLabelsEn };
      return { ...d, kind, multiple: false, max_choices: 1, options: scaleOptions(labels).map((o) => ({ key: nextKey(), ...o, image_url: null, starts_at: null, ends_at: null })) };
    });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button type="button" className={smallButtonClass} onClick={onBack}>
          <ArrowLeft size={14} aria-hidden="true" />
          {t.back}
        </button>
        {poll && poll.status !== 'draft' ? (
          <a href={`/${lang}/ankety/${poll.slug}`} target="_blank" rel="noreferrer" className={linkClass}>
            <ExternalLink size={14} className="mr-1 inline" aria-hidden="true" />
            {t.publicLink}
          </a>
        ) : null}
      </div>

      {poll && tally ? (
        <EditorCard
          title={t.resultsTitle}
          hint={t.resultsHint}
          actions={
            canEdit && canEditCalendar && poll.kind === 'date' && isPollFinished(poll) && !poll.calendar_entry_id ? (
              <button type="button" className={secondaryButtonClass} disabled={toCalendar.isPending} onClick={() => toCalendar.mutate()}>
                <CalendarPlus size={14} aria-hidden="true" />
                {t.toCalendar}
              </button>
            ) : poll.calendar_entry_id ? (
              <span className="text-xs font-bold text-green-700 dark:text-green-400">{t.inCalendar}</span>
            ) : null
          }
        >
          <PollResults poll={poll} options={poll.options} tally={tally} />
        </EditorCard>
      ) : null}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <EditorCard title={isNew ? t.add : t.edit}>
          <fieldset disabled={!canEdit} className="space-y-5">
            {locked ? <Notice tone="info">{t.lockedHint}</Notice> : null}
            <Bilingual>
              <div>
                <label htmlFor="poll-title-cs" className={labelClass}>
                  {t.titleCs}
                </label>
                <input
                  id="poll-title-cs"
                  required
                  maxLength={200}
                  value={draft.title_cs}
                  onChange={(e) => setDraft({ ...draft, title_cs: e.target.value, slug: isNew && (!draft.slug || draft.slug === slugify(draft.title_cs)) ? slugify(e.target.value) : draft.slug })}
                  className={inputClass}
                />
              </div>
              <div>
                <label htmlFor="poll-title-en" className={labelClass}>
                  {t.titleEn}
                </label>
                <input id="poll-title-en" maxLength={200} value={draft.title_en} onChange={(e) => set('title_en', e.target.value)} className={inputClass} />
              </div>
            </Bilingual>
            <Bilingual>
              <TextArea label={t.descriptionCs} value={draft.description_cs} rows={3} maxLength={4000} onChange={(v) => set('description_cs', v)} />
              <TextArea label={t.descriptionEn} value={draft.description_en} rows={3} maxLength={4000} onChange={(v) => set('description_en', v)} />
            </Bilingual>
            <div>
              <label htmlFor="poll-slug" className={labelClass}>
                {t.slug}
              </label>
              <input id="poll-slug" required pattern="[a-z0-9]+(-[a-z0-9]+)*" maxLength={80} value={draft.slug} onChange={(e) => set('slug', e.target.value)} className={`${inputClass} font-mono`} />
            </div>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <SelectField label={t.kind} value={draft.kind} disabled={locked} options={POLL_KINDS.map((k) => ({ value: k, label: p.kinds[k] }))} onChange={setKind} hint={t.kindHints[draft.kind]} />
              <SelectField label={t.audience} value={draft.audience} options={POLL_AUDIENCES.map((a) => ({ value: a, label: t.audiences[a] }))} onChange={(v) => set('audience', v)} />
              <SelectField label={t.voteMode} value={draft.vote_mode} disabled={locked} options={POLL_VOTE_MODES.map((m) => ({ value: m, label: t.voteModes[m] }))} onChange={(v) => set('vote_mode', v)} hint={t.voteModeHints[draft.vote_mode]} />
              <SelectField label={t.resultsVisibility} value={draft.results_visibility} options={POLL_RESULTS.map((r) => ({ value: r, label: t.resultsOptions[r] }))} onChange={(v) => set('results_visibility', v)} />
              <SelectField label={t.status} value={draft.status} options={POLL_STATUSES.map((s) => ({ value: s, label: t.statuses[s] }))} onChange={(v) => set('status', v)} />
            </div>
            {draft.kind !== 'scale' ? (
              <div className="flex flex-wrap items-end gap-4">
                <CheckboxField label={t.multiple} checked={draft.multiple} disabled={locked} onChange={(v) => setDraft({ ...draft, multiple: v, max_choices: v ? Math.max(2, draft.max_choices) : 1 })} />
                {draft.multiple ? (
                  <div className="w-32">
                    <label htmlFor="poll-max" className={labelClass}>
                      {t.maxChoices}
                    </label>
                    <input id="poll-max" type="number" min={1} max={20} disabled={locked} value={draft.max_choices} onChange={(e) => set('max_choices', Math.min(20, Math.max(1, Number(e.target.value) || 1)))} className={inputClass} />
                  </div>
                ) : null}
              </div>
            ) : null}
            <div className="grid gap-4 sm:grid-cols-2">
              <DateTimeField label={t.opensAt} value={draft.opens_at} onChange={(v) => set('opens_at', v)} hint={t.opensAtHint} />
              <DateTimeField label={t.closesAt} value={draft.closes_at} onChange={(v) => set('closes_at', v)} hint={t.closesAtHint} />
            </div>

            <fieldset className="space-y-3">
              <legend className={labelClass}>{t.options}</legend>
              {draft.options.map((o, i) => (
                <div key={o.key} className="space-y-3 rounded-xl border-2 border-black p-3 dark:border-white">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-black text-black dark:text-white">#{i + 1}</span>
                    <div className="flex gap-1">
                      <button type="button" className={smallButtonClass} aria-label={t.moveUp} disabled={i === 0} onClick={() => moveOption(i, -1)}>
                        <ArrowUp size={14} aria-hidden="true" />
                      </button>
                      <button type="button" className={smallButtonClass} aria-label={t.moveDown} disabled={i === draft.options.length - 1} onClick={() => moveOption(i, 1)}>
                        <ArrowDown size={14} aria-hidden="true" />
                      </button>
                      {!locked && draft.kind !== 'scale' ? (
                        <button type="button" className={smallButtonClass} aria-label={t.removeOption} disabled={draft.options.length <= 2} onClick={() => set('options', draft.options.filter((x) => x.key !== o.key))}>
                          <X size={14} aria-hidden="true" />
                        </button>
                      ) : null}
                    </div>
                  </div>
                  <Bilingual>
                    <input aria-label={t.optionCs} required maxLength={200} value={o.label_cs} placeholder={t.optionCs} onChange={(e) => setOption(o.key, { label_cs: e.target.value })} className={inputClass} />
                    <input aria-label={t.optionEn} maxLength={200} value={o.label_en} placeholder={t.optionEn} onChange={(e) => setOption(o.key, { label_en: e.target.value })} className={inputClass} />
                  </Bilingual>
                  {draft.kind === 'date' ? (
                    <div className="grid gap-3 sm:grid-cols-2">
                      <DateTimeField label={t.optionStart} required value={o.starts_at} onChange={(v) => setOption(o.key, { starts_at: v })} />
                      <DateTimeField label={t.optionEnd} value={o.ends_at} onChange={(v) => setOption(o.key, { ends_at: v })} />
                    </div>
                  ) : null}
                  {draft.kind === 'photo' ? <ImageField module="polls" label={t.optionImage} value={o.image_url} onChange={(url) => setOption(o.key, { image_url: url })} /> : null}
                </div>
              ))}
              {!locked && draft.kind !== 'scale' && draft.options.length < POLL_MAX_OPTIONS ? (
                <button type="button" className={smallButtonClass} onClick={() => set('options', [...draft.options, { key: nextKey(), label_cs: '', label_en: '', image_url: null, starts_at: null, ends_at: null }])}>
                  <Plus size={14} aria-hidden="true" />
                  {t.addOption}
                </button>
              ) : null}
            </fieldset>
          </fieldset>
          {canEdit ? (
            <div className="flex flex-wrap justify-between gap-2 border-t-2 border-black/10 pt-4 dark:border-white/15">
              <div className="flex flex-wrap gap-2">
                {!isNew ? (
                  <>
                    <button type="button" className={dangerButtonClass} disabled={remove.isPending} onClick={() => window.confirm(fmt(t.confirmDelete, { title: draft.title_cs })) && remove.mutate()}>
                      <Trash2 size={14} aria-hidden="true" />
                      {t.delete}
                    </button>
                    <button type="button" className={secondaryButtonClass} disabled={duplicate.isPending} onClick={() => duplicate.mutate()}>
                      <Copy size={14} aria-hidden="true" />
                      {t.duplicate}
                    </button>
                  </>
                ) : null}
              </div>
              <button type="submit" className={primaryButtonClass} disabled={save.isPending}>
                <Save size={16} aria-hidden="true" />
                {t.save}
              </button>
            </div>
          ) : null}
        </EditorCard>
      </form>
    </div>
  );
}
