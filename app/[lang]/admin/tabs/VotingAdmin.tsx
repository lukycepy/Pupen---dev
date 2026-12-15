'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ChevronRight, Copy, Download, ExternalLink, Lock, Pencil, Play, Plus, Printer, RefreshCw, SkipForward, Square, Trash2, Users } from 'lucide-react';
import Notice from '@/app/components/ui/Notice';
import { dangerButtonClass, inputClass, labelClass, primaryButtonClass, secondaryButtonClass, smallButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { useToast } from '@/app/context/ToastContext';
import { authFetch } from '@/lib/auth-fetch';
import { pick } from '@/lib/content';
import { fmt } from '@/lib/format';
import { getSupabase } from '@/lib/supabase';
import {
  QUESTION_TYPES,
  VOTING_LIMITS,
  VOTING_POLL_MS,
  choiceLabel,
  majorityQuorum,
  newOptionId,
  projectionPath,
  type NamedVote,
  type QuestionResult,
  type QuestionType,
  type VotingOption,
  type VotingQuestion,
  type VotingSession,
} from '@/lib/voting';
import { useAdminErrorMessage } from '../useAdminErrorMessage';
import ResultBars, { verdictTone } from '../../components/voting/ResultBars';
import { Bilingual, CheckboxField, DateTimeField, EditorCard, SelectField, StatusPill, TextArea } from './editor';
import { LoadError, Loading, cardClass, formatDateTime } from './shared';

type SessionsResponse = { items: VotingSession[]; eligibleCount: number; canEdit: boolean };
type AdminQuestion = VotingQuestion & { participants: number; result: QuestionResult | null; named_votes: NamedVote[] | null };
type DetailResponse = { session: VotingSession; questions: AdminQuestion[]; eligibleCount: number; projection: { token: string; live: boolean }; canEdit: boolean };

const STATUS_TONE = { draft: 'neutral', active: 'green', closed: 'amber', archived: 'neutral' } as const;

/** Správa schůzí a hlasování (ADM-014, VOT-001/004/005/012). Všechny akce jdou přes /api/admin/voting/* s auditem. */
export default function VotingAdmin({ canEdit }: { canEdit: boolean }) {
  const [selected, setSelected] = useState<string | null>(null);
  return selected ? <SessionDetail id={selected} canEdit={canEdit} onBack={() => setSelected(null)} /> : <SessionList canEdit={canEdit} onOpen={setSelected} />;
}

type SessionForm = { title_cs: string; title_en: string; description_cs: string; description_en: string; starts_at: string | null; quorum_required: number };
const EMPTY_SESSION: SessionForm = { title_cs: '', title_en: '', description_cs: '', description_en: '', starts_at: null, quorum_required: 0 };

function SessionList({ canEdit, onOpen }: { canEdit: boolean; onOpen: (id: string) => void }) {
  const dict = useDictionary();
  const lang = useLang();
  const t = dict.admin.members.voting;
  const errorMessage = useAdminErrorMessage();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const [creating, setCreating] = useState(false);
  const query = useQuery({ queryKey: ['admin', 'voting-sessions'], queryFn: () => authFetch<SessionsResponse>('/api/admin/voting/sessions') });
  const create = useMutation({
    mutationFn: (f: SessionForm) => authFetch<{ item: VotingSession }>('/api/admin/voting/sessions', { method: 'POST', body: JSON.stringify(f) }),
    onSuccess: (res) => {
      showToast(t.saved, 'success');
      setCreating(false);
      void queryClient.invalidateQueries({ queryKey: ['admin', 'voting-sessions'] });
      onOpen(res.item.id);
    },
    onError: (e) => showToast(errorMessage(e), 'error'),
  });

  return (
    <div className="space-y-6">
      <EditorCard
        title={t.sessionsTitle}
        hint={t.sessionsHint}
        actions={
          canEdit && !creating ? (
            <button type="button" className={primaryButtonClass} onClick={() => setCreating(true)}>
              <Plus size={16} aria-hidden="true" />
              {t.newSession}
            </button>
          ) : null
        }
      >
        {query.data ? <p className="text-sm font-bold text-stone-600 dark:text-stone-300">{fmt(t.eligible, { count: query.data.eligibleCount })}</p> : null}
        {!canEdit ? <Notice tone="info">{dict.admin.states.readOnly}</Notice> : null}
        {creating ? (
          <SessionFields initial={EMPTY_SESSION} eligibleCount={query.data?.eligibleCount ?? 0} saving={create.isPending} submitLabel={t.create} onCancel={() => setCreating(false)} onSave={(f) => create.mutate(f)} />
        ) : null}
      </EditorCard>

      {query.isPending ? (
        <Loading />
      ) : query.isError ? (
        <LoadError message={errorMessage(query.error)} onRetry={() => void query.refetch()} />
      ) : !query.data.items.length ? (
        <div className={`${cardClass} text-center text-sm font-bold text-stone-500 dark:text-stone-400`}>{t.empty}</div>
      ) : (
        <ul className="space-y-3">
          {query.data.items.map((s) => (
            <li key={s.id}>
              <button
                type="button"
                onClick={() => onOpen(s.id)}
                className="flex w-full items-center justify-between gap-4 rounded-[2rem] border-2 border-black bg-white p-5 text-left transition hover:border-green-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500 dark:border-white dark:bg-black dark:hover:border-green-500"
              >
                <span className="min-w-0">
                  <span className="block truncate font-extrabold text-black dark:text-white">{pick(s as unknown as Record<string, unknown>, 'title', lang)}</span>
                  <span className="mt-1 block text-xs font-medium text-stone-500 dark:text-stone-400">{s.starts_at ? formatDateTime(s.starts_at, lang) : formatDateTime(s.created_at, lang)}</span>
                </span>
                <span className="flex shrink-0 items-center gap-3">
                  <StatusPill tone={STATUS_TONE[s.status]}>{dict.taxonomy.votingSessionStatuses[s.status]}</StatusPill>
                  <ChevronRight size={18} className="text-black dark:text-white" aria-hidden="true" />
                  <span className="sr-only">{t.openDetail}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function SessionFields({
  initial,
  eligibleCount,
  saving,
  submitLabel,
  disabled,
  onCancel,
  onSave,
}: {
  initial: SessionForm;
  eligibleCount: number;
  saving: boolean;
  submitLabel: string;
  disabled?: boolean;
  onCancel?: () => void;
  onSave: (f: SessionForm) => void;
}) {
  const t = useDictionary().admin.members.voting;
  const [form, setForm] = useState<SessionForm>(initial);
  const id = React.useId();
  const set = <K extends keyof SessionForm>(k: K, v: SessionForm[K]) => setForm((f) => ({ ...f, [k]: v }));
  return (
    <form
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        onSave({ ...form, title_cs: form.title_cs.trim(), title_en: form.title_en.trim(), description_cs: form.description_cs.trim(), description_en: form.description_en.trim() });
      }}
    >
      <Bilingual>
        <div>
          <label htmlFor={`${id}-tcs`} className={labelClass}>
            {t.titleCs}
          </label>
          <input id={`${id}-tcs`} required disabled={disabled} maxLength={VOTING_LIMITS.sessionTitle} value={form.title_cs} onChange={(e) => set('title_cs', e.target.value)} className={inputClass} />
        </div>
        <div>
          <label htmlFor={`${id}-ten`} className={labelClass}>
            {t.titleEn}
          </label>
          <input id={`${id}-ten`} disabled={disabled} maxLength={VOTING_LIMITS.sessionTitle} value={form.title_en} onChange={(e) => set('title_en', e.target.value)} className={inputClass} />
        </div>
      </Bilingual>
      <Bilingual>
        <TextArea label={t.descCs} value={form.description_cs} onChange={(v) => set('description_cs', v)} maxLength={VOTING_LIMITS.description} rows={3} disabled={disabled} />
        <TextArea label={t.descEn} value={form.description_en} onChange={(v) => set('description_en', v)} maxLength={VOTING_LIMITS.description} rows={3} disabled={disabled} />
      </Bilingual>
      <div className="grid gap-5 sm:grid-cols-2">
        <DateTimeField label={t.startsAt} value={form.starts_at} onChange={(v) => set('starts_at', v)} disabled={disabled} />
        <div>
          <label htmlFor={`${id}-q`} className={labelClass}>
            {t.quorum}
          </label>
          <div className="flex gap-2">
            <input
              id={`${id}-q`}
              type="number"
              min={0}
              max={VOTING_LIMITS.quorumMax}
              disabled={disabled}
              value={form.quorum_required}
              onChange={(e) => set('quorum_required', Math.max(0, Math.min(VOTING_LIMITS.quorumMax, Math.trunc(Number(e.target.value) || 0))))}
              aria-describedby={`${id}-q-hint`}
              className={inputClass}
            />
            <button type="button" disabled={disabled} className={`${smallButtonClass} shrink-0`} onClick={() => set('quorum_required', majorityQuorum(eligibleCount))}>
              {fmt(t.quorumMajority, { count: majorityQuorum(eligibleCount) })}
            </button>
          </div>
          <p id={`${id}-q-hint`} className="mt-2 text-xs font-medium text-stone-500 dark:text-stone-400">
            {t.quorumHint}
          </p>
        </div>
      </div>
      {!disabled ? (
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          {onCancel ? (
            <button type="button" className={secondaryButtonClass} onClick={onCancel}>
              {t.cancel}
            </button>
          ) : null}
          <button type="submit" className={primaryButtonClass} disabled={saving}>
            {saving ? t.saving : submitLabel}
          </button>
        </div>
      ) : null}
    </form>
  );
}

function SessionDetail({ id, canEdit, onBack }: { id: string; canEdit: boolean; onBack: () => void }) {
  const dict = useDictionary();
  const lang = useLang();
  const t = dict.admin.members.voting;
  const errorMessage = useAdminErrorMessage();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const key = ['admin', 'voting-session', id];
  const query = useQuery({
    queryKey: key,
    queryFn: () => authFetch<DetailResponse>(`/api/admin/voting/sessions/${id}`),
    // Živé počítadlo hlasujících na pultu moderátora (CUST-005: polling).
    refetchInterval: (q) => (q.state.data?.session.status === 'active' ? VOTING_POLL_MS : false),
  });
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: key });
    void queryClient.invalidateQueries({ queryKey: ['admin', 'voting-sessions'] });
  };
  const onError = (e: unknown) => showToast(errorMessage(e), 'error');

  const patch = useMutation({
    mutationFn: (body: Record<string, unknown>) => authFetch(`/api/admin/voting/sessions/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
    onSuccess: () => {
      showToast(t.saved, 'success');
      refresh();
    },
    onError,
  });
  const remove = useMutation({
    mutationFn: () => authFetch(`/api/admin/voting/sessions/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      refresh();
      onBack();
    },
    onError,
  });
  const control = useMutation({
    mutationFn: (body: { action: 'open' | 'close' | 'next'; question_id?: string }) => authFetch(`/api/admin/voting/sessions/${id}/control`, { method: 'POST', body: JSON.stringify(body) }),
    onSuccess: refresh,
    onError,
  });
  const regenerate = useMutation({
    mutationFn: () => authFetch<{ token: string }>(`/api/admin/voting/sessions/${id}/token`, { method: 'POST' }),
    onSuccess: () => {
      showToast(t.regenerated, 'success');
      refresh();
    },
    onError,
  });

  const [editingQuestion, setEditingQuestion] = useState<AdminQuestion | 'new' | null>(null);
  const [exporting, setExporting] = useState(false);

  if (query.isPending) return <Loading />;
  if (query.isError) return <LoadError message={errorMessage(query.error)} onRetry={() => void query.refetch()} />;
  const { session, questions, eligibleCount, projection } = query.data;
  const editable = canEdit && query.data.canEdit;
  const open = questions.find((q) => q.status === 'open') ?? null;
  const nextPending = questions.find((q) => q.status === 'pending') ?? null;
  const projectionUrl = typeof window !== 'undefined' ? `${window.location.origin}${projectionPath(lang, projection.token)}` : projectionPath(lang, projection.token);

  const setStatus = (status: VotingSession['status']) => {
    if (status === 'closed' && session.status === 'active' && !window.confirm(t.confirmClose)) return;
    patch.mutate({ status });
  };

  const exportCsv = async () => {
    setExporting(true);
    try {
      const { data } = await getSupabase().auth.getSession();
      const res = await fetch(`/api/admin/voting/sessions/${id}/export`, { headers: data.session ? { Authorization: `Bearer ${data.session.access_token}` } : {}, cache: 'no-store' });
      if (!res.ok) throw new Error(String(res.status));
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') || '')?.[1] ?? 'hlasovani.csv';
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      showToast(t.exportError, 'error');
    } finally {
      setExporting(false);
    }
  };

  const fixed = { yes: dict.voting.yes, no: dict.voting.no, abstain: dict.voting.abstain };

  return (
    <div className="space-y-6">
      <button type="button" onClick={onBack} className={smallButtonClass}>
        <ArrowLeft size={14} aria-hidden="true" />
        {t.back}
      </button>

      <EditorCard
        title={pick(session as unknown as Record<string, unknown>, 'title', lang)}
        hint={fmt(t.eligible, { count: eligibleCount })}
        actions={<StatusPill tone={STATUS_TONE[session.status]}>{dict.taxonomy.votingSessionStatuses[session.status]}</StatusPill>}
      >
        <div className="flex flex-wrap gap-2">
          {editable && session.status === 'draft' ? (
            <button type="button" className={primaryButtonClass} disabled={patch.isPending} onClick={() => setStatus('active')}>
              <Play size={16} aria-hidden="true" />
              {t.activate}
            </button>
          ) : null}
          {editable && session.status === 'active' ? (
            <button type="button" className={secondaryButtonClass} disabled={patch.isPending} onClick={() => setStatus('closed')}>
              <Square size={16} aria-hidden="true" />
              {t.close}
            </button>
          ) : null}
          {editable && session.status === 'closed' ? (
            <>
              <button type="button" className={secondaryButtonClass} disabled={patch.isPending} onClick={() => setStatus('active')}>
                <Play size={16} aria-hidden="true" />
                {t.reopen}
              </button>
              <button type="button" className={secondaryButtonClass} disabled={patch.isPending} onClick={() => setStatus('archived')}>
                {t.archive}
              </button>
            </>
          ) : null}
          {editable && session.status === 'archived' ? (
            <button type="button" className={secondaryButtonClass} disabled={patch.isPending} onClick={() => setStatus('closed')}>
              {t.unarchive}
            </button>
          ) : null}
          <button type="button" className={secondaryButtonClass} disabled={exporting} onClick={() => void exportCsv()}>
            <Download size={16} aria-hidden="true" />
            {t.exportCsv}
          </button>
          <Link href={`/${lang}/admin/hlasovani/${id}/zapis`} target="_blank" className={secondaryButtonClass}>
            <Printer size={16} aria-hidden="true" />
            {t.printMinutes}
          </Link>
          {editable && session.status === 'draft' ? (
            <button type="button" className={dangerButtonClass} disabled={remove.isPending} onClick={() => window.confirm(t.confirmDelete) && remove.mutate()}>
              <Trash2 size={14} aria-hidden="true" />
              {t.delete}
            </button>
          ) : null}
        </div>
      </EditorCard>

      <EditorCard title={t.consoleTitle} hint={t.consoleHint}>
        {session.status !== 'active' ? (
          <Notice tone="info">{t.consoleInactive}</Notice>
        ) : (
          <div className="space-y-4">
            <div className="rounded-2xl border-2 border-green-600 p-5 dark:border-green-500">
              <p className="text-[11px] font-black uppercase tracking-[0.12em] text-green-700 dark:text-green-400">{t.current}</p>
              {open ? (
                <>
                  <p className="mt-1 text-xl font-extrabold text-black dark:text-white">{pick(open as unknown as Record<string, unknown>, 'title', lang)}</p>
                  <p className="mt-2 text-3xl font-extrabold tabular-nums text-black dark:text-white" aria-live="polite">
                    {fmt(t.liveCount, { count: open.participants, total: eligibleCount })}
                  </p>
                </>
              ) : (
                <p className="mt-1 font-bold text-stone-600 dark:text-stone-300">{t.none}</p>
              )}
            </div>
            {editable ? (
              <div className="flex flex-wrap gap-2">
                {open ? (
                  <button type="button" className={secondaryButtonClass} disabled={control.isPending} onClick={() => control.mutate({ action: 'close' })}>
                    <Square size={16} aria-hidden="true" />
                    {t.closeBtn}
                  </button>
                ) : null}
                {!open && nextPending ? (
                  <button type="button" className={primaryButtonClass} disabled={control.isPending} onClick={() => control.mutate({ action: 'open', question_id: nextPending.id })}>
                    <Play size={16} aria-hidden="true" />
                    {t.openBtn}
                  </button>
                ) : null}
                {open && nextPending ? (
                  <button type="button" className={primaryButtonClass} disabled={control.isPending} onClick={() => control.mutate({ action: 'next' })}>
                    <SkipForward size={16} aria-hidden="true" />
                    {t.nextBtn}
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>
        )}
      </EditorCard>

      <EditorCard title={t.projectionTitle} hint={t.projectionHint}>
        {!projection.live ? <Notice tone="info">{t.notLive}</Notice> : null}
        <input readOnly value={projectionUrl} aria-label={t.projectionTitle} onFocus={(e) => e.target.select()} className={`${inputClass} font-mono text-xs`} />
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={smallButtonClass}
            onClick={() =>
              void navigator.clipboard
                .writeText(projectionUrl)
                .then(() => showToast(t.copied, 'success'))
                .catch(() => undefined)
            }
          >
            <Copy size={14} aria-hidden="true" />
            {t.copy}
          </button>
          <a href={projectionUrl} target="_blank" rel="noopener noreferrer" className={smallButtonClass}>
            <ExternalLink size={14} aria-hidden="true" />
            {t.openProjection}
          </a>
          {editable ? (
            <button type="button" className={dangerButtonClass} disabled={regenerate.isPending} onClick={() => window.confirm(t.confirmRegenerate) && regenerate.mutate()}>
              <RefreshCw size={14} aria-hidden="true" />
              {t.regenerate}
            </button>
          ) : null}
        </div>
      </EditorCard>

      <EditorCard
        title={t.questionsTitle}
        actions={
          editable && session.status !== 'archived' && !editingQuestion ? (
            <button type="button" className={primaryButtonClass} onClick={() => setEditingQuestion('new')}>
              <Plus size={16} aria-hidden="true" />
              {t.addQuestion}
            </button>
          ) : null
        }
      >
        {editingQuestion ? (
          <QuestionEditor
            sessionId={id}
            question={editingQuestion === 'new' ? null : editingQuestion}
            nextOrder={(questions.at(-1)?.sort_order ?? -10) + 10}
            onDone={() => {
              setEditingQuestion(null);
              refresh();
            }}
          />
        ) : null}
        {!questions.length ? (
          <p className="text-sm font-bold text-stone-500 dark:text-stone-400">{t.noQuestions}</p>
        ) : (
          <ol className="space-y-4">
            {questions.map((q, i) => (
              <li key={q.id} className="space-y-3 rounded-2xl border-2 border-black p-5 dark:border-white">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-extrabold text-black dark:text-white">
                      {i + 1}. {pick(q as unknown as Record<string, unknown>, 'title', lang)}
                    </p>
                    <p className="mt-1 flex flex-wrap items-center gap-2 text-xs font-bold text-stone-500 dark:text-stone-400">
                      {dict.taxonomy.questionTypes[q.question_type]} ·{' '}
                      {q.is_secret ? (
                        <span className="inline-flex items-center gap-1">
                          <Lock size={12} aria-hidden="true" />
                          {dict.voting.secret}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1">
                          <Users size={12} aria-hidden="true" />
                          {dict.voting.public}
                        </span>
                      )}
                      {q.status !== 'pending' ? ` · ${fmt(dict.voting.participation, { count: q.participants, total: eligibleCount })}` : ''}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusPill tone={q.status === 'open' ? 'green' : q.status === 'closed' ? 'amber' : 'neutral'}>{dict.taxonomy.questionStatuses[q.status]}</StatusPill>
                    {q.result ? <span className={`inline-flex rounded-full border-2 px-2.5 py-0.5 text-[10px] font-black uppercase tracking-[0.1em] ${verdictTone[q.result.verdict]}`}>{dict.voting.verdicts[q.result.verdict]}</span> : null}
                    {editable && !editingQuestion ? (
                      <button type="button" className={smallButtonClass} onClick={() => setEditingQuestion(q)}>
                        <Pencil size={14} aria-hidden="true" />
                        {t.editQuestion}
                      </button>
                    ) : null}
                    {editable && session.status === 'active' && q.status === 'pending' && !open ? (
                      <button type="button" className={smallButtonClass} disabled={control.isPending} onClick={() => control.mutate({ action: 'open', question_id: q.id })}>
                        <Play size={14} aria-hidden="true" />
                        {t.openBtn}
                      </button>
                    ) : null}
                  </div>
                </div>
                {q.result ? <ResultBars question={q} result={q.result} /> : null}
                {q.named_votes && q.named_votes.length ? (
                  <details className="rounded-xl border-2 border-black p-3 dark:border-white">
                    <summary className="cursor-pointer text-xs font-black uppercase tracking-[0.12em] text-black dark:text-white">{dict.voting.namedVotes}</summary>
                    <ul className="mt-2 space-y-1 text-sm font-medium text-stone-700 dark:text-stone-300">
                      {q.named_votes.map((v, idx) => (
                        <li key={`${v.name}-${idx}`}>
                          <strong className="text-black dark:text-white">{v.name}</strong>: {v.selected.map((c) => choiceLabel(c, q, lang, fixed)).join(', ')}
                        </li>
                      ))}
                    </ul>
                  </details>
                ) : null}
              </li>
            ))}
          </ol>
        )}
      </EditorCard>

      <EditorCard title={t.settingsTitle}>
        <SessionFields
          key={session.updated_at}
          initial={{
            title_cs: session.title_cs,
            title_en: session.title_en,
            description_cs: session.description_cs,
            description_en: session.description_en,
            starts_at: session.starts_at,
            quorum_required: session.quorum_required,
          }}
          eligibleCount={eligibleCount}
          saving={patch.isPending}
          submitLabel={t.save}
          disabled={!editable}
          onSave={(f) => patch.mutate(f)}
        />
      </EditorCard>
    </div>
  );
}

type QuestionForm = Omit<VotingQuestion, 'id' | 'session_id' | 'status' | 'opened_at' | 'closed_at'>;

function QuestionEditor({ sessionId, question, nextOrder, onDone }: { sessionId: string; question: AdminQuestion | null; nextOrder: number; onDone: () => void }) {
  const dict = useDictionary();
  const t = dict.admin.members.voting;
  const errorMessage = useAdminErrorMessage();
  const { showToast } = useToast();
  const locked = !!question && question.status !== 'pending';
  const [form, setForm] = useState<QuestionForm>(
    question
      ? {
          sort_order: question.sort_order,
          title_cs: question.title_cs,
          title_en: question.title_en,
          description_cs: question.description_cs,
          description_en: question.description_en,
          question_type: question.question_type,
          options: question.options,
          max_choices: question.max_choices,
          is_secret: question.is_secret,
        }
      : { sort_order: Math.max(0, nextOrder), title_cs: '', title_en: '', description_cs: '', description_en: '', question_type: 'yes_no_abstain', options: [], max_choices: 1, is_secret: true },
  );
  const id = React.useId();
  const set = <K extends keyof QuestionForm>(k: K, v: QuestionForm[K]) => setForm((f) => ({ ...f, [k]: v }));
  const setOption = (i: number, patch: Partial<VotingOption>) => set('options', form.options.map((o, idx) => (idx === i ? { ...o, ...patch } : o)));

  const save = useMutation({
    mutationFn: () => {
      const body = JSON.stringify({ ...form, options: form.options.map((o) => ({ ...o, label_cs: o.label_cs.trim(), label_en: o.label_en.trim() })) });
      return question
        ? authFetch(`/api/admin/voting/questions/${question.id}`, { method: 'PATCH', body })
        : authFetch(`/api/admin/voting/sessions/${sessionId}/questions`, { method: 'POST', body });
    },
    onSuccess: () => {
      showToast(t.saved, 'success');
      onDone();
    },
    onError: (e) => showToast(errorMessage(e), 'error'),
  });
  const remove = useMutation({
    mutationFn: () => authFetch(`/api/admin/voting/questions/${question?.id}`, { method: 'DELETE' }),
    onSuccess: onDone,
    onError: (e) => showToast(errorMessage(e), 'error'),
  });

  const needsOptions = form.question_type !== 'yes_no_abstain';

  return (
    <form
      className="space-y-5 rounded-2xl border-2 border-green-600 p-5 dark:border-green-500"
      onSubmit={(e) => {
        e.preventDefault();
        if (needsOptions && form.options.filter((o) => o.label_cs.trim()).length < 2) {
          showToast(t.optionsMin, 'error');
          return;
        }
        save.mutate();
      }}
    >
      <p className="text-sm font-extrabold text-black dark:text-white">{question ? t.editQuestion : t.addQuestion}</p>
      {locked ? <Notice tone="info">{t.locked}</Notice> : null}
      <Bilingual>
        <TextArea label={t.qTitleCs} value={form.title_cs} onChange={(v) => set('title_cs', v)} rows={2} maxLength={VOTING_LIMITS.title} required />
        <TextArea label={t.qTitleEn} value={form.title_en} onChange={(v) => set('title_en', v)} rows={2} maxLength={VOTING_LIMITS.title} />
      </Bilingual>
      <Bilingual>
        <TextArea label={t.descCs} value={form.description_cs} onChange={(v) => set('description_cs', v)} rows={3} maxLength={VOTING_LIMITS.description} />
        <TextArea label={t.descEn} value={form.description_en} onChange={(v) => set('description_en', v)} rows={3} maxLength={VOTING_LIMITS.description} />
      </Bilingual>
      <div className="grid gap-5 sm:grid-cols-3">
        <SelectField<QuestionType>
          label={t.type}
          value={form.question_type}
          disabled={locked}
          options={QUESTION_TYPES.map((q) => ({ value: q, label: dict.taxonomy.questionTypes[q] }))}
          onChange={(v) => setForm((f) => ({ ...f, question_type: v, options: v !== 'yes_no_abstain' && f.options.length < 2 ? [...f.options, ...Array.from({ length: 2 - f.options.length }, () => ({ id: newOptionId(), label_cs: '', label_en: '' }))] : f.options }))}
        />
        <div>
          <label htmlFor={`${id}-order`} className={labelClass}>
            {t.sortOrder}
          </label>
          <input id={`${id}-order`} type="number" min={0} max={10000} value={form.sort_order} onChange={(e) => set('sort_order', Math.max(0, Math.trunc(Number(e.target.value) || 0)))} className={inputClass} />
        </div>
        {form.question_type === 'multiple_choice' ? (
          <div>
            <label htmlFor={`${id}-max`} className={labelClass}>
              {t.maxChoices}
            </label>
            <input
              id={`${id}-max`}
              type="number"
              min={1}
              max={Math.max(1, form.options.length)}
              disabled={locked}
              value={form.max_choices}
              onChange={(e) => set('max_choices', Math.max(1, Math.trunc(Number(e.target.value) || 1)))}
              className={inputClass}
            />
          </div>
        ) : null}
      </div>
      <CheckboxField label={t.isSecret} hint={t.isSecretHint} checked={form.is_secret} disabled={locked} onChange={(v) => set('is_secret', v)} />
      {needsOptions ? (
        <fieldset className="space-y-3 rounded-2xl border-2 border-black p-4 dark:border-white">
          <legend className="px-2 text-xs font-black uppercase tracking-[0.12em] text-black dark:text-white">{t.options}</legend>
          {form.options.map((o, i) => (
            <div key={o.id} className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
              <input aria-label={`${t.optionCs} ${i + 1}`} placeholder={t.optionCs} disabled={locked} maxLength={VOTING_LIMITS.optionLabel} value={o.label_cs} onChange={(e) => setOption(i, { label_cs: e.target.value })} className={inputClass} />
              <input aria-label={`${t.optionEn} ${i + 1}`} placeholder={t.optionEn} disabled={locked} maxLength={VOTING_LIMITS.optionLabel} value={o.label_en} onChange={(e) => setOption(i, { label_en: e.target.value })} className={inputClass} />
              <button type="button" disabled={locked} className={dangerButtonClass} aria-label={t.removeOption} title={t.removeOption} onClick={() => set('options', form.options.filter((_, idx) => idx !== i))}>
                <Trash2 size={14} aria-hidden="true" />
              </button>
            </div>
          ))}
          {!locked && form.options.length < VOTING_LIMITS.options ? (
            <button type="button" className={smallButtonClass} onClick={() => set('options', [...form.options, { id: newOptionId(), label_cs: '', label_en: '' }])}>
              <Plus size={14} aria-hidden="true" />
              {t.addOption}
            </button>
          ) : null}
        </fieldset>
      ) : (
        <p className="text-xs font-medium text-stone-500 dark:text-stone-400">{dict.voting.majorityRule}</p>
      )}
      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-between">
        <div>
          {question && question.status === 'pending' ? (
            <button
              type="button"
              className={dangerButtonClass}
              disabled={remove.isPending}
              onClick={() => window.confirm(fmt(t.confirmDeleteQuestion, { title: question.title_cs })) && remove.mutate()}
            >
              <Trash2 size={14} aria-hidden="true" />
              {t.deleteQuestion}
            </button>
          ) : null}
        </div>
        <div className="flex flex-col-reverse gap-3 sm:flex-row">
          <button type="button" className={secondaryButtonClass} onClick={onDone}>
            {t.cancel}
          </button>
          <button type="submit" className={primaryButtonClass} disabled={save.isPending}>
            {save.isPending ? t.saving : t.save}
          </button>
        </div>
      </div>
    </form>
  );
}
