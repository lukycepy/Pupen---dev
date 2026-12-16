'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Ban, ChevronRight, Copy, Download, ExternalLink, Lightbulb, Lock, Pause, Pencil, Play, Plus, Printer, RefreshCw, Repeat, SkipForward, Square, Trash2, Users } from 'lucide-react';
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
  VOTING_GROUPS,
  VOTING_LIMITS,
  VOTING_POLL_MS,
  choiceLabel,
  majorityQuorum,
  tiebreakChoices,
  type VotingAttachment,
  newOptionId,
  projectionPath,
  type NamedVote,
  type QuestionResult,
  type QuestionType,
  type VotingOption,
  type VotingQuestion,
  type MemberProposal,
  type VotingSession,
} from '@/lib/voting';
import { VOTING_TEMPLATE_KEYS, applyVotingTemplate, type VotingTemplateKey } from '@/lib/voting-templates';
import type { MemberDocument } from '@/lib/members';
import { FollowUp, VotingGroups, VotingProxies } from './VotingExtras';
import { useAdminErrorMessage } from '../useAdminErrorMessage';
import ResultBars, { verdictTone } from '../../components/voting/ResultBars';
import { Bilingual, CheckboxField, DateTimeField, EditorCard, SelectField, StatusPill, TextArea } from './editor';
import { LoadError, Loading, cardClass, formatDateTime } from './shared';

type SessionsResponse = { items: VotingSession[]; eligibleCount: number; canEdit: boolean };
type AdminQuestion = VotingQuestion & { participants: number; result: QuestionResult | null; named_votes: NamedVote[] | null };
type DetailResponse = { session: VotingSession; questions: AdminQuestion[]; eligibleCount: number; projection: { token: string; live: boolean }; canEdit: boolean; canDelete: boolean; proposals: MemberProposal[] };

const STATUS_TONE = { draft: 'neutral', active: 'green', paused: 'amber', closed: 'amber', archived: 'neutral' } as const;

/** Správa schůzí a hlasování (ADM-014, VOT-001/004/005/012). Všechny akce jdou přes /api/admin/voting/* s auditem. */
export default function VotingAdmin({ canEdit }: { canEdit: boolean }) {
  const [selected, setSelected] = useState<string | null>(null);
  return selected ? <SessionDetail id={selected} canEdit={canEdit} onBack={() => setSelected(null)} /> : <SessionList canEdit={canEdit} onOpen={setSelected} />;
}

/** Účast na schůzi (MEM-029): kdo hlasoval aspoň u jednoho bodu. */
function SessionAttendance({ id }: { id: string }) {
  const t = useDictionary().admin.members.voting;
  const query = useQuery({ queryKey: ['admin', 'voting-attendance', id], queryFn: () => authFetch<{ present: { id: string; name: string }[]; eligible: number }>(`/api/admin/voting/sessions/${id}/attendance`) });
  if (!query.data || query.data.present.length === 0) return null;
  return (
    <EditorCard title={t.attendanceTitle} hint={fmt(t.attendanceSummary, { present: query.data.present.length, total: query.data.eligible })}>
      <details>
        <summary className="cursor-pointer text-xs font-black uppercase tracking-[0.12em] text-black dark:text-white">{t.attendanceList}</summary>
        <ul className="mt-2 columns-2 gap-4 text-sm font-medium text-stone-700 dark:text-stone-300">
          {query.data.present.map((p) => (
            <li key={p.id}>{p.name}</li>
          ))}
        </ul>
      </details>
      <p className="mt-2 text-xs font-medium text-stone-500 dark:text-stone-400">{t.attendanceHint}</p>
    </EditorCard>
  );
}

type SessionForm = { title_cs: string; title_en: string; description_cs: string; description_en: string; starts_at: string | null; quorum_required: number; allow_member_proposals: boolean; remind_non_voters: boolean };
const EMPTY_SESSION: SessionForm = { title_cs: '', title_en: '', description_cs: '', description_en: '', starts_at: null, quorum_required: 0, allow_member_proposals: false, remind_non_voters: false };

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
      <CheckboxField label={t.allowProposals} hint={t.allowProposalsHint} checked={form.allow_member_proposals} disabled={disabled} onChange={(v) => set('allow_member_proposals', v)} />
      <CheckboxField label={t.remindNonVoters} hint={t.remindNonVotersHint} checked={form.remind_non_voters} disabled={disabled} onChange={(v) => set('remind_non_voters', v)} />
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
    refetchInterval: (q) => (q.state.data?.session.status === 'active' || q.state.data?.session.status === 'paused' ? VOTING_POLL_MS : false),
  });
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: key });
    void queryClient.invalidateQueries({ queryKey: ['admin', 'voting-sessions'] });
  };
  const onError = (e: unknown) => showToast(errorMessage(e), 'error');
  const [pauseReason, setPauseReason] = useState('');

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
    mutationFn: (body: { action: 'open' | 'close' | 'next' | 'pause' | 'resume'; question_id?: string; reason?: string }) => authFetch(`/api/admin/voting/sessions/${id}/control`, { method: 'POST', body: JSON.stringify(body) }),
    onSuccess: refresh,
    onError,
  });
  const pauseSession = useMutation({
    mutationFn: () => authFetch(`/api/admin/voting/sessions/${id}/control`, { method: 'POST', body: JSON.stringify({ action: 'pause', ...(pauseReason.trim() ? { reason: pauseReason.trim() } : {}) }) }),
    onSuccess: () => {
      setPauseReason('');
      refresh();
    },
    onError,
  });
  const annul = useMutation({
    mutationFn: (v: { id: string; reason: string }) => authFetch(`/api/admin/voting/questions/${v.id}/annul`, { method: 'POST', body: JSON.stringify({ reason: v.reason }) }),
    onSuccess: () => {
      showToast(t.annulled, 'success');
      refresh();
    },
    onError,
  });
  const tiebreak = useMutation({
    mutationFn: (v: { id: string; option: string }) => authFetch(`/api/admin/voting/questions/${v.id}/tiebreak`, { method: 'POST', body: JSON.stringify({ option: v.option }) }),
    onSuccess: () => {
      showToast(t.tiebreakSaved, 'success');
      refresh();
    },
    onError,
  });
  const revote = useMutation({
    mutationFn: (qid: string) => authFetch(`/api/admin/voting/questions/${qid}/revote`, { method: 'POST', body: JSON.stringify({}) }),
    onSuccess: () => {
      showToast(t.revoted, 'success');
      refresh();
    },
    onError,
  });
  const proposalAction = useMutation({
    mutationFn: (v: { id: string; body: Record<string, unknown> }) => authFetch(`/api/admin/voting/proposals/${v.id}`, { method: 'POST', body: JSON.stringify(v.body) }),
    onSuccess: (_d, v) => {
      showToast(v.body.action === 'approve' ? t.proposalApproved : t.proposalRejected, 'success');
      refresh();
    },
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
          {editable && (session.status === 'active' || session.status === 'paused') ? (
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
          {query.data.canDelete ? (
            <button
              type="button"
              className={dangerButtonClass}
              disabled={remove.isPending}
              onClick={() => window.confirm(fmt(t.confirmDeleteSession, { title: pick(session as unknown as Record<string, unknown>, 'title', lang) })) && remove.mutate()}
            >
              <Trash2 size={14} aria-hidden="true" />
              {t.deleteSession}
            </button>
          ) : null}
        </div>
      </EditorCard>

      <EditorCard title={t.consoleTitle} hint={t.consoleHint}>
        {session.status === 'paused' ? (
          <div role="status" className="space-y-3 rounded-2xl border-2 border-amber-600 bg-amber-50 p-5 dark:border-amber-400 dark:bg-amber-950">
            <p className="flex items-center gap-2 text-lg font-extrabold text-black dark:text-white">
              <Pause size={20} aria-hidden="true" />
              {t.pausedBanner}
            </p>
            {session.pause_reason ? <p className="font-bold text-black dark:text-white">{fmt(t.pauseReasonLine, { reason: session.pause_reason })}</p> : null}
            <p className="text-sm font-medium text-stone-700 dark:text-stone-300">{t.pausedHint}</p>
            {editable ? (
              <button type="button" className={primaryButtonClass} disabled={control.isPending} onClick={() => control.mutate({ action: 'resume' })}>
                <Play size={16} aria-hidden="true" />
                {t.resume}
              </button>
            ) : null}
          </div>
        ) : session.status !== 'active' ? (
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
            {editable ? (
              <div className="flex flex-wrap items-end gap-2 border-t-2 border-black/10 pt-4 dark:border-white/10">
                <div className="min-w-0 flex-1 basis-60">
                  <label htmlFor="pause-reason" className={labelClass}>
                    {t.pauseReasonLabel}
                  </label>
                  <input
                    id="pause-reason"
                    value={pauseReason}
                    maxLength={VOTING_LIMITS.pauseReason}
                    placeholder={t.pauseReasonPlaceholder}
                    onChange={(e) => setPauseReason(e.target.value)}
                    className={inputClass}
                  />
                </div>
                <button
                  type="button"
                  className={secondaryButtonClass}
                  disabled={pauseSession.isPending}
                  onClick={() => window.confirm(t.confirmPause) && pauseSession.mutate()}
                >
                  <Pause size={16} aria-hidden="true" />
                  {t.pause}
                </button>
              </div>
            ) : null}
          </div>
        )}
      </EditorCard>

      <VotingGroups canEdit={canEdit} />
      <VotingProxies sessionId={session.id} enabled={session.allow_proxies} canEdit={canEdit} />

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
          editable && session.status !== 'archived' && session.status !== 'closed' && !editingQuestion ? (
            <button type="button" className={primaryButtonClass} onClick={() => setEditingQuestion('new')}>
              <Plus size={16} aria-hidden="true" />
              {session.status === 'active' || session.status === 'paused' ? t.addQuestionLive : t.addQuestion}
            </button>
          ) : null
        }
      >
        {editingQuestion ? (
          <QuestionEditor
            sessionId={id}
            sessionStatus={session.status}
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
                    {q.round_number > 1 || q.proposer_name || q.status === 'annulled' ? (
                      <p className="mt-1 flex flex-wrap items-center gap-2 text-xs font-bold">
                        {q.round_number > 1 ? <span className="text-green-700 dark:text-green-400">{fmt(dict.voting.roundLabel, { n: q.round_number })}</span> : null}
                        {q.proposer_name ? <span className="text-stone-600 dark:text-stone-300">{fmt(dict.voting.proposedBy, { name: q.proposer_name })}</span> : null}
                        {q.status === 'annulled' ? (
                          <span className="text-red-700 dark:text-red-400">
                            {dict.voting.annulledStamp}
                            {q.annulled_reason ? `: ${q.annulled_reason}` : ''}
                          </span>
                        ) : null}
                      </p>
                    ) : null}
                    <p className="mt-1 flex flex-wrap items-center gap-2 text-xs font-bold text-stone-500 dark:text-stone-400">
                      {dict.taxonomy.questionTypes[q.question_type]} ·{' '}
                      {q.audience_group ? `${dict.voting.groups[q.audience_group]} · ` : ''}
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
                      {q.status !== 'pending' ? ` · ${fmt(dict.voting.participation, { count: q.participants, total: q.eligible_snapshot ?? eligibleCount })}` : ''}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusPill tone={q.status === 'open' ? 'green' : q.status === 'closed' ? 'amber' : q.status === 'annulled' ? 'red' : 'neutral'}>{dict.taxonomy.questionStatuses[q.status]}</StatusPill>
                    {q.result ? <span className={`inline-flex rounded-full border-2 px-2.5 py-0.5 text-[10px] font-black uppercase tracking-[0.1em] ${verdictTone[q.result.verdict]}`}>{dict.voting.verdicts[q.result.verdict]}</span> : null}
                    {editable && !editingQuestion ? (
                      <button type="button" className={smallButtonClass} onClick={() => setEditingQuestion(q)}>
                        <Pencil size={14} aria-hidden="true" />
                        {t.editQuestion}
                      </button>
                    ) : null}
                    {editable && session.status !== 'archived' && (q.status === 'open' || q.status === 'closed') ? (
                      <button
                        type="button"
                        className={dangerButtonClass}
                        disabled={annul.isPending}
                        onClick={() => {
                          const reason = window.prompt(t.annulPrompt)?.trim();
                          if (reason) annul.mutate({ id: q.id, reason });
                        }}
                      >
                        <Ban size={14} aria-hidden="true" />
                        {t.annulBtn}
                      </button>
                    ) : null}
                    {editable && session.status !== 'archived' && (q.status === 'closed' || q.status === 'annulled') ? (
                      <button type="button" className={smallButtonClass} disabled={revote.isPending} onClick={() => window.confirm(t.confirmRevote) && revote.mutate(q.id)}>
                        <Repeat size={14} aria-hidden="true" />
                        {t.revoteBtn}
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
                {editable && (q.result?.verdict === 'approved' || q.result?.verdict === 'decided') ? <FollowUp question={q} onDone={() => void query.refetch()} /> : null}
                {q.result && !q.tiebreak_option && tiebreakChoices(q, q.result).length ? (
                  <div className="space-y-2 rounded-xl border-2 border-amber-600 p-3 dark:border-amber-400">
                    <p className="text-sm font-extrabold text-black dark:text-white">{t.tiebreakTitle}</p>
                    <p className="text-xs font-medium text-stone-600 dark:text-stone-300">{t.tiebreakHint}</p>
                    {editable && session.status !== 'archived' ? (
                      <div className="flex flex-wrap gap-2">
                        {tiebreakChoices(q, q.result).map((c) => (
                          <button
                            key={c}
                            type="button"
                            className={smallButtonClass}
                            disabled={tiebreak.isPending}
                            onClick={() => window.confirm(fmt(t.tiebreakConfirm, { choice: choiceLabel(c, q, lang, fixed) })) && tiebreak.mutate({ id: q.id, option: c })}
                          >
                            {fmt(t.tiebreakChoose, { choice: choiceLabel(c, q, lang, fixed) })}
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ) : null}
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

      {session.status !== 'draft' ? <SessionAttendance id={id} /> : null}

      {session.allow_member_proposals || query.data.proposals.length ? (
        <EditorCard title={t.proposalsTitle} hint={fmt(t.proposalsPending, { count: query.data.proposals.filter((x) => x.status === 'pending').length })}>
          {!session.allow_member_proposals ? <Notice tone="info">{t.proposalsOff}</Notice> : null}
          {!query.data.proposals.length ? <p className="text-sm font-bold text-stone-500 dark:text-stone-400">{t.proposalsEmpty}</p> : null}
          <ul className="space-y-3">
            {query.data.proposals.map((p) => (
              <ProposalRow key={p.id} proposal={p} editable={editable && session.status !== 'closed' && session.status !== 'archived'} busy={proposalAction.isPending} onAction={(body) => proposalAction.mutate({ id: p.id, body })} />
            ))}
          </ul>
        </EditorCard>
      ) : null}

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
            allow_member_proposals: session.allow_member_proposals,
            remind_non_voters: session.remind_non_voters,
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

type QuestionForm = Pick<VotingQuestion, 'sort_order' | 'title_cs' | 'title_en' | 'description_cs' | 'description_en' | 'question_type' | 'options' | 'max_choices' | 'is_secret' | 'opens_at' | 'closes_at' | 'allow_vote_change' | 'attachments' | 'audience_group' | 'discussion_enabled'>;

function QuestionEditor({ sessionId, sessionStatus, question, nextOrder, onDone }: { sessionId: string; sessionStatus: VotingSession['status']; question: AdminQuestion | null; nextOrder: number; onDone: () => void }) {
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
          opens_at: question.opens_at,
          closes_at: question.closes_at,
          allow_vote_change: question.allow_vote_change,
          attachments: question.attachments ?? [],
          audience_group: question.audience_group,
          discussion_enabled: question.discussion_enabled,
        }
      : {
          sort_order: Math.max(0, nextOrder),
          title_cs: '',
          title_en: '',
          description_cs: '',
          description_en: '',
          question_type: 'yes_no_abstain',
          options: [],
          max_choices: 1,
          is_secret: true,
          opens_at: null,
          closes_at: null,
          allow_vote_change: false,
          attachments: [],
          audience_group: null,
          discussion_enabled: false,
        },
  );
  const [position, setPosition] = useState<'next' | 'end'>(sessionStatus === 'active' || sessionStatus === 'paused' ? 'next' : 'end');
  const id = React.useId();
  const set = <K extends keyof QuestionForm>(k: K, v: QuestionForm[K]) => setForm((f) => ({ ...f, [k]: v }));
  const setOption = (i: number, patch: Partial<VotingOption>) => set('options', form.options.map((o, idx) => (idx === i ? { ...o, ...patch } : o)));

  const save = useMutation({
    mutationFn: () => {
      const body = JSON.stringify({ ...form, ...(question ? {} : { position }), options: form.options.map((o) => ({ ...o, label_cs: o.label_cs.trim(), label_en: o.label_en.trim() })) });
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
  const docs = useQuery({ queryKey: ['admin', 'member-documents'], queryFn: () => authFetch<{ items: MemberDocument[] }>('/api/admin/members/documents'), staleTime: 60_000 });
  const toggleAttachment = (documentId: string) =>
    set('attachments', form.attachments.some((a) => a.document_id === documentId) ? form.attachments.filter((a) => a.document_id !== documentId) : [...form.attachments, { document_id: documentId } as VotingAttachment].slice(0, 10));
  const applyTemplate = (key: VotingTemplateKey | '') => {
    if (!key) return;
    if ((form.title_cs.trim() || form.description_cs.trim()) && !window.confirm(t.templateOverwrite)) return;
    setForm((f) => ({ ...f, ...applyVotingTemplate(key) }));
  };

  return (
    <form
      className="space-y-5 rounded-2xl border-2 border-green-600 p-5 dark:border-green-500"
      onSubmit={(e) => {
        e.preventDefault();
        if (needsOptions && form.options.filter((o) => o.label_cs.trim()).length < 2) {
          showToast(t.optionsMin, 'error');
          return;
        }
        if (form.opens_at && form.closes_at && Date.parse(form.closes_at) <= Date.parse(form.opens_at)) {
          showToast(t.windowInvalid, 'error');
          return;
        }
        save.mutate();
      }}
    >
      <p className="text-sm font-extrabold text-black dark:text-white">{question ? t.editQuestion : t.addQuestion}</p>
      {locked ? <Notice tone="info">{t.locked}</Notice> : null}
      {!question ? (
        <SelectField<VotingTemplateKey | ''>
          label={t.template}
          value=""
          onChange={applyTemplate}
          hint={t.templateHint}
          options={[{ value: '', label: t.templateNone }, ...VOTING_TEMPLATE_KEYS.map((k) => ({ value: k as VotingTemplateKey | '', label: t.templates[k] }))]}
        />
      ) : null}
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
        {question ? (
          <div>
            <label htmlFor={`${id}-order`} className={labelClass}>
              {t.sortOrder}
            </label>
            <input id={`${id}-order`} type="number" min={0} max={10000} value={form.sort_order} onChange={(e) => set('sort_order', Math.max(0, Math.trunc(Number(e.target.value) || 0)))} className={inputClass} />
          </div>
        ) : (
          <SelectField<'next' | 'end'>
            label={t.position}
            value={position}
            options={[
              { value: 'next', label: t.positionNext },
              { value: 'end', label: t.positionEnd },
            ]}
            onChange={setPosition}
          />
        )}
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
      <CheckboxField
        label={t.isSecret}
        hint={t.isSecretHint}
        checked={form.is_secret}
        disabled={locked}
        onChange={(v) => setForm((f) => ({ ...f, is_secret: v, allow_vote_change: v ? false : f.allow_vote_change }))}
      />
      <fieldset disabled={locked} className="space-y-2 rounded-xl border-2 border-black p-4 dark:border-white">
        <legend className="px-2 text-xs font-black uppercase tracking-[0.12em] text-black dark:text-white">{t.attachments}</legend>
        <p className="text-xs font-medium text-stone-600 dark:text-stone-300">{t.attachmentsHint}</p>
        {docs.isPending ? <p className="text-xs text-stone-500">…</p> : (docs.data?.items ?? []).length === 0 ? (
          <p className="text-xs font-medium text-stone-500 dark:text-stone-400">{t.attachmentsEmpty}</p>
        ) : (
          <ul className="max-h-48 space-y-1 overflow-y-auto">
            {(docs.data?.items ?? []).map((d) => (
              <li key={d.id}>
                <CheckboxField label={d.title_cs} checked={form.attachments.some((a) => a.document_id === d.id)} onChange={() => toggleAttachment(d.id)} />
              </li>
            ))}
          </ul>
        )}
      </fieldset>
      <SelectField
        label={dict.admin.votingExtras.audience}
        value={form.audience_group ?? ''}
        disabled={locked}
        options={[{ value: '', label: dict.voting.groups.all }, ...VOTING_GROUPS.map((g) => ({ value: g, label: dict.voting.groups[g] }))]}
        onChange={(v) => set('audience_group', (v || null) as QuestionForm['audience_group'])}
      />
      <CheckboxField label={dict.admin.votingExtras.discussion} checked={form.discussion_enabled} onChange={(v) => set('discussion_enabled', v)} />
      <CheckboxField label={t.allowVoteChange} hint={t.allowVoteChangeHint} checked={form.allow_vote_change && !form.is_secret} disabled={locked || form.is_secret} onChange={(v) => set('allow_vote_change', v)} />
      <div className="grid gap-5 sm:grid-cols-2">
        <DateTimeField label={t.opensAt} hint={t.opensAtHint} value={form.opens_at} onChange={(v) => set('opens_at', v)} disabled={locked} />
        <DateTimeField label={t.closesAt} hint={t.closesAtHint} value={form.closes_at} onChange={(v) => set('closes_at', v)} />
      </div>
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

/** Členský návrh bodu: rychlá úprava znění před zařazením, zařazení jako další bod / na konec, zamítnutí. */
function ProposalRow({ proposal, editable, busy, onAction }: { proposal: MemberProposal; editable: boolean; busy: boolean; onAction: (body: Record<string, unknown>) => void }) {
  const dict = useDictionary();
  const t = dict.admin.members.voting;
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(proposal.title_cs);
  const [description, setDescription] = useState(proposal.description_cs ?? '');
  const isPending = proposal.status === 'pending';
  const edit = () => {
    const out: Record<string, string> = {};
    if (title.trim() && title.trim() !== proposal.title_cs) out.title_cs = title.trim();
    if (description.trim() !== (proposal.description_cs ?? '')) out.description_cs = description.trim();
    return Object.keys(out).length ? { edit: out } : {};
  };
  return (
    <li className="space-y-2 rounded-2xl border-2 border-black p-4 dark:border-white">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-extrabold text-black dark:text-white">{proposal.title_cs}</p>
          <p className="text-xs font-bold text-stone-500 dark:text-stone-400">
            {fmt(dict.voting.proposedBy, { name: proposal.proposer_name ?? '—' })} · {dict.taxonomy.questionTypes[proposal.question_type]} · {proposal.is_secret ? dict.voting.secret : dict.voting.public}
          </p>
        </div>
        <StatusPill tone={proposal.status === 'pending' ? 'amber' : proposal.status === 'approved' ? 'green' : 'red'}>{t.proposalStatuses[proposal.status]}</StatusPill>
      </div>
      {proposal.description_cs && !editing ? <p className="whitespace-pre-line text-sm font-medium text-stone-700 dark:text-stone-300">{proposal.description_cs}</p> : null}
      {proposal.status === 'rejected' && proposal.rejection_reason ? <p className="text-sm font-medium text-stone-600 dark:text-stone-300">{fmt(dict.voting.reasonLine, { reason: proposal.rejection_reason })}</p> : null}
      {isPending && editable ? (
        <>
          {editing ? (
            <div className="space-y-3">
              <TextArea label={t.qTitleCs} value={title} onChange={setTitle} rows={2} maxLength={VOTING_LIMITS.title} />
              <TextArea label={t.descCs} value={description} onChange={setDescription} rows={3} maxLength={VOTING_LIMITS.description} />
            </div>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <button type="button" className={primaryButtonClass} disabled={busy} onClick={() => onAction({ action: 'approve', position: 'next', ...edit() })}>
              <Lightbulb size={16} aria-hidden="true" />
              {t.proposalNext}
            </button>
            <button type="button" className={secondaryButtonClass} disabled={busy} onClick={() => onAction({ action: 'approve', position: 'end', ...edit() })}>
              {t.proposalEnd}
            </button>
            <button type="button" className={smallButtonClass} onClick={() => setEditing((v) => !v)}>
              <Pencil size={14} aria-hidden="true" />
              {editing ? t.proposalEditDone : t.proposalEdit}
            </button>
            <button
              type="button"
              className={dangerButtonClass}
              disabled={busy}
              onClick={() => {
                const reason = window.prompt(t.proposalRejectPrompt);
                if (reason !== null) onAction({ action: 'reject', ...(reason.trim() ? { reason: reason.trim() } : {}) });
              }}
            >
              {t.proposalReject}
            </button>
          </div>
        </>
      ) : null}
    </li>
  );
}
