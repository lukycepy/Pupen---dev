'use client';

import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, CheckCircle2, Clock, Copy, EyeOff, Lock, PauseCircle, Pencil, Radio, ShieldCheck, Users, Vote } from 'lucide-react';
import { EmptyBox } from '@/app/components/content/PageIntro';
import Dialog from '@/app/components/ui/Dialog';
import Notice from '@/app/components/ui/Notice';
import Skeleton from '@/app/components/ui/Skeleton';
import { inputClass, labelClass, primaryButtonClass, secondaryButtonClass, smallButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { ApiError, authFetch } from '@/lib/auth-fetch';
import { pick } from '@/lib/content';
import { memberDocumentDownloadPath } from '@/lib/members';
import { fmt } from '@/lib/format';
import Discussion from './Discussion';
import { ABSTAIN, NO, RECEIPT_RE, VOTING_POLL_MS, choiceIds, choiceLabel, windowExpired, type MemberQuestionView, type MemberVotingPayload } from '@/lib/voting';
import ProposalBox from './ProposalBox';
import ResultBars, { verdictTone } from '../../components/voting/ResultBars';

const QUERY_KEY = ['member-voting'];

/**
 * VOT-027: potvrzení o hlasu si drží jen prohlížeč hlasujícího (sessionStorage, po zavření karty zmizí).
 * Potvrzení neprozrazuje volbu, jen umožní ověřit, že hlas je mezi započtenými.
 */
const RECEIPT_STORAGE = 'pupen_vote_receipt:';
function readReceipt(questionId: string): string {
  try {
    return window.sessionStorage.getItem(RECEIPT_STORAGE + questionId) ?? '';
  } catch {
    return '';
  }
}
function storeReceipt(questionId: string, receipt: string) {
  try {
    window.sessionStorage.setItem(RECEIPT_STORAGE + questionId, receipt);
  } catch {
    /* soukromý režim bez úložiště: kód se jen zobrazí */
  }
}

/** Zbývající čas do konce okna (VOT-007), obnovuje se každou sekundu. */
function useRemaining(closesAt: string | null): number | null {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!closesAt) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [closesAt]);
  return closesAt ? Math.max(0, Date.parse(closesAt) - now) : null;
}

function formatRemaining(ms: number): string {
  const total = Math.floor(ms / 1000);
  const d = Math.floor(total / 86400);
  const h = Math.floor((total % 86400) / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return d > 0 ? `${d} d ${pad(h)}:${pad(m)}:${pad(sec)}` : `${pad(h)}:${pad(m)}:${pad(sec)}`;
}

function Countdown({ closesAt }: { closesAt: string }) {
  const t = useDictionary().votingPage;
  const remaining = useRemaining(closesAt) ?? 0;
  return (
    <p className="inline-flex items-center gap-2 rounded-full border-2 border-black px-3 py-1 text-xs font-black tabular-nums text-black dark:border-white dark:text-white">
      <Clock size={14} aria-hidden="true" />
      {remaining > 0 ? fmt(t.closesIn, { time: formatRemaining(remaining) }) : t.windowEnded}
    </p>
  );
}

/** Zobrazení a ověření potvrzení o hlasu (VOT-027). */
function ReceiptBox({ questionId, fresh }: { questionId: string; fresh?: string | null }) {
  const t = useDictionary().votingPage.receipt;
  const [value, setValue] = useState('');
  const [state, setState] = useState<'idle' | 'checking' | 'counted' | 'missing' | 'error'>('idle');
  const [copied, setCopied] = useState(false);
  const inputId = React.useId();
  useEffect(() => setValue(fresh || readReceipt(questionId)), [questionId, fresh]);
  const saved = fresh || (typeof window !== 'undefined' ? readReceipt(questionId) : '');

  const verify = async () => {
    setState('checking');
    try {
      const res = await authFetch<{ counted: boolean }>('/api/voting/receipt', { method: 'POST', body: JSON.stringify({ question_id: questionId, receipt: value.trim().toLowerCase() }) });
      setState(res.counted ? 'counted' : 'missing');
    } catch {
      setState('error');
    }
  };

  return (
    <details className="rounded-2xl border-2 border-black p-4 dark:border-white" open={!!fresh}>
      <summary className="flex cursor-pointer items-center gap-2 text-xs font-black uppercase tracking-[0.12em] text-black dark:text-white">
        <ShieldCheck size={14} aria-hidden="true" />
        {t.title}
      </summary>
      <div className="mt-3 space-y-3">
        <p className="text-sm font-medium text-stone-600 dark:text-stone-300">{t.hint}</p>
        {saved ? (
          <div className="flex flex-wrap items-center gap-2">
            <code className="break-all rounded-xl border-2 border-black bg-stone-50 px-3 py-2 font-mono text-xs text-black dark:border-white dark:bg-stone-950 dark:text-white">{saved}</code>
            <button
              type="button"
              className={smallButtonClass}
              onClick={() => {
                void navigator.clipboard?.writeText(saved).then(() => setCopied(true));
              }}
            >
              <Copy size={14} aria-hidden="true" />
              {copied ? t.copied : t.copy}
            </button>
          </div>
        ) : null}
        <div>
          <label htmlFor={inputId} className={labelClass}>
            {t.label}
          </label>
          <input id={inputId} value={value} onChange={(e) => { setValue(e.target.value); setState('idle'); }} className={`${inputClass} font-mono`} autoComplete="off" spellCheck={false} />
        </div>
        <button type="button" className={smallButtonClass} disabled={!RECEIPT_RE.test(value.trim().toLowerCase()) || state === 'checking'} onClick={() => void verify()}>
          {state === 'checking' ? t.checking : t.verify}
        </button>
        <p role="status" className="text-sm font-bold">
          {state === 'counted' ? <span className="text-green-700 dark:text-green-400">{t.counted}</span> : null}
          {state === 'missing' ? <span className="text-red-700 dark:text-red-400">{t.missing}</span> : null}
          {state === 'error' ? <span className="text-red-700 dark:text-red-400">{t.error}</span> : null}
        </p>
      </div>
    </details>
  );
}

function SecrecyBadge({ secret }: { secret: boolean }) {
  const t = useDictionary().voting;
  return (
    <span
      className={`inline-flex items-center gap-2 rounded-full border-2 px-3 py-1 text-[11px] font-black uppercase tracking-[0.12em] ${
        secret ? 'border-black bg-black text-white dark:border-white dark:bg-white dark:text-black' : 'border-amber-600 text-amber-800 dark:border-amber-400 dark:text-amber-300'
      }`}
      title={secret ? t.secretHint : t.publicHint}
    >
      {secret ? <Lock size={12} aria-hidden="true" /> : <Users size={12} aria-hidden="true" />}
      {secret ? t.secret : t.public}
    </span>
  );
}

export default function VotingBooth() {
  const dict = useDictionary();
  const lang = useLang();
  const t = dict.votingPage;

  const query = useQuery({
    queryKey: QUERY_KEY,
    queryFn: () => authFetch<MemberVotingPayload>('/api/voting/current'),
    refetchInterval: VOTING_POLL_MS,
    refetchIntervalInBackground: false,
    retry: 1,
  });
  const data = query.data;
  const open = data?.questions.find((q) => q.status === 'open') ?? null;
  const paused = data?.session?.status === 'paused';
  const closed = data?.questions.filter((q) => q.status === 'closed' || q.status === 'annulled') ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 truncate text-lg font-extrabold text-black dark:text-white">
          {data?.session ? pick(data.session as unknown as Record<string, unknown>, 'title', lang) : null}
        </p>
        <p className="inline-flex shrink-0 items-center gap-2 text-xs font-bold text-stone-600 dark:text-stone-300" aria-live="polite">
          <Radio size={14} className={query.isError ? 'text-red-600 dark:text-red-400' : 'text-green-600 dark:text-green-400'} aria-hidden="true" />
          {query.isError ? t.offline : t.live}
        </p>
      </div>

      {query.isPending ? (
        <Skeleton cards={2} />
      ) : !data ? (
        <Notice tone="error">{t.errors.server_error}</Notice>
      ) : !data.session ? (
        <EmptyBox icon={Vote} text={`${t.noSessionTitle}. ${t.noSessionText}`} />
      ) : (
        <>
          {!data.eligible ? (
            <Notice tone="info">
              <strong>{t.notEligibleTitle}.</strong> {t.notEligibleText}
            </Notice>
          ) : null}

          {paused ? (
            <section role="status" className="flex items-start gap-4 rounded-2xl border-2 border-amber-600 bg-amber-50 p-5 dark:border-amber-400 dark:bg-amber-950">
              <PauseCircle size={32} className="shrink-0 text-amber-700 dark:text-amber-300" aria-hidden="true" />
              <div>
                <h2 className="text-lg font-extrabold text-black dark:text-white">{t.pausedTitle}</h2>
                {data.session.pause_reason ? <p className="mt-1 font-bold text-black dark:text-white">{data.session.pause_reason}</p> : null}
                <p className="mt-1 text-sm font-medium text-stone-700 dark:text-stone-300">{t.pausedText}</p>
              </div>
            </section>
          ) : null}

          <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_18rem]">
            <div className="min-w-0 space-y-6">
              {open ? (
                <OpenQuestion key={open.id} question={open} eligible={data.eligible} eligibleCount={data.eligibleCount} paused={paused} proxies={data.proxies ?? []} proxyGranted={!!data.proxy_granted} />
              ) : (
                <section className="rounded-2xl border-2 border-dashed border-black/30 p-6 text-center dark:border-white/30">
                  <h2 className="text-lg font-extrabold text-black dark:text-white">{t.waitingTitle}</h2>
                  <p className="mt-2 text-sm font-medium text-stone-600 dark:text-stone-300">{t.waitingText}</p>
                </section>
              )}

              {data.questions
                .filter((q) => q.status === 'pending' && q.discussion_enabled && data.eligible)
                .map((q) => (
                  <section key={q.id} className="space-y-3 rounded-2xl border-2 border-black p-5 dark:border-white">
                    <h2 className="text-lg font-extrabold text-black dark:text-white">{pick(q as unknown as Record<string, unknown>, 'title', lang)}</h2>
                    {pick(q as unknown as Record<string, unknown>, 'description', lang) ? <p className="whitespace-pre-line text-sm font-medium text-stone-700 dark:text-stone-300">{pick(q as unknown as Record<string, unknown>, 'description', lang)}</p> : null}
                    <Discussion questionId={q.id} />
                  </section>
                ))}

              {closed.length ? (
                <section aria-labelledby="closed-title" className="space-y-4">
                  <h2 id="closed-title" className="text-lg font-extrabold tracking-tight text-black dark:text-white">
                    {dict.voting.resultsTitle}
                  </h2>
                  {closed.map((q) => (
                    <ClosedQuestion key={q.id} question={q} />
                  ))}
                </section>
              ) : null}
            </div>

            <section aria-labelledby="agenda-title" className="h-fit rounded-2xl border-2 border-black p-5 dark:border-white">
              <h2 id="agenda-title" className="text-xs font-black uppercase tracking-[0.14em] text-black dark:text-white">
                {t.agendaTitle}
              </h2>
              <ol className="mt-3 space-y-2">
                {data.questions.map((q, i) => (
                  <li key={q.id} className="flex items-start justify-between gap-3 text-sm font-bold text-black dark:text-white">
                    <span className="min-w-0">
                      {i + 1}. {pick(q as unknown as Record<string, unknown>, 'title', lang)}
                    </span>
                    <span className="shrink-0 text-[10px] font-black uppercase tracking-[0.1em] text-stone-500 dark:text-stone-400">
                      {q.has_voted ? '✓ ' : ''}
                      {dict.taxonomy.questionStatuses[q.status]}
                    </span>
                  </li>
                ))}
              </ol>
            </section>
          </div>
        </>
      )}

      {!query.isPending && data ? <ProposalBox /> : null}
    </div>
  );
}

/** Štítek kola („2. hlasování (opakované)“) a navrhovatel bodu z řad členů. */
function RoundBadges({ question }: { question: Pick<MemberQuestionView, 'round_number' | 'proposer_name'> }) {
  const t = useDictionary().voting;
  if (question.round_number <= 1 && !question.proposer_name) return null;
  return (
    <>
      {question.round_number > 1 ? (
        <span className="inline-flex rounded-full border-2 border-green-600 px-3 py-1 text-[11px] font-black uppercase tracking-[0.12em] text-green-700 dark:border-green-400 dark:text-green-300">
          {fmt(t.roundLabel, { n: question.round_number })}
        </span>
      ) : null}
      {question.proposer_name ? <span className="text-xs font-bold text-stone-600 dark:text-stone-300">{fmt(t.proposedBy, { name: question.proposer_name })}</span> : null}
    </>
  );
}

function OpenQuestion({ question: original, eligible, eligibleCount, paused, proxies, proxyGranted }: { question: MemberQuestionView; eligible: boolean; eligibleCount: number; paused: boolean; proxies: { id: string; name: string }[]; proxyGranted: boolean }) {
  // VOT-023: prázdné = hlasuji za sebe; u zmocnitele se stav „hlasováno“ bere podle něj.
  const [behalf, setBehalf] = useState('');
  const question = behalf ? { ...original, has_voted: original.proxy_voted.includes(behalf), allow_vote_change: false, can_vote: true } : original;
  const dict = useDictionary();
  const lang = useLang();
  const t = dict.votingPage;
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<string[]>([]);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [changing, setChanging] = useState(false);
  const [receipt, setReceipt] = useState<string | null>(null);
  const fixed = { yes: dict.voting.yes, no: dict.voting.no, abstain: dict.voting.abstain };
  const multiple = question.question_type === 'multiple_choice';
  const ranked = question.question_type === 'ranked';
  const titleId = React.useId();
  const remaining = useRemaining(question.closes_at);
  const expired = remaining === 0 || windowExpired(question);
  const canChange = question.has_voted && question.allow_vote_change && !question.is_secret && !expired;

  useEffect(() => setError(null), [selected]);

  const vote = useMutation({
    mutationFn: () => authFetch<{ receipt: string | null; changed: boolean }>('/api/voting/vote', { method: 'POST', body: JSON.stringify({ question_id: question.id, selected, ...(behalf ? { on_behalf: behalf } : {}) }) }),
    onSuccess: (res) => {
      setConfirming(false);
      setChanging(false);
      setSelected([]);
      if (res.receipt) {
        storeReceipt(question.id, res.receipt);
        setReceipt(res.receipt);
      }
      void queryClient.invalidateQueries({ queryKey: QUERY_KEY });
    },
    onError: (e) => {
      setConfirming(false);
      const code = e instanceof ApiError ? e.code : 'server_error';
      setError((t.errors as Record<string, string>)[code] ?? t.errors.server_error);
      if (code === 'already_voted' || code === 'question_not_open' || code === 'session_paused') void queryClient.invalidateQueries({ queryKey: QUERY_KEY });
    },
  });

  const toggle = (id: string) => {
    if (ranked && id !== ABSTAIN) {
      // Pořadí klikání = pořadí preferencí, druhým klikem se volba odebere.
      setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s.filter((x) => x !== ABSTAIN), id]));
      return;
    }
    if (id === ABSTAIN || !multiple) {
      setSelected((s) => (s.length === 1 && s[0] === id ? [] : [id]));
      return;
    }
    setSelected((s) => {
      const base = s.filter((x) => x !== ABSTAIN);
      if (base.includes(id)) return base.filter((x) => x !== id);
      if (base.length >= question.max_choices) return base;
      return [...base, id];
    });
  };

  const tone = (id: string, active: boolean) => {
    if (!active) return 'border-black bg-white text-black hover:border-green-600 dark:border-white dark:bg-black dark:text-white dark:hover:border-green-500';
    if (id === NO) return 'border-red-600 bg-red-600 text-white dark:border-red-500 dark:bg-red-500 dark:text-black';
    if (id === ABSTAIN) return 'border-stone-600 bg-stone-600 text-white dark:border-stone-300 dark:bg-stone-300 dark:text-black';
    return 'border-green-600 bg-green-600 text-white dark:border-green-500 dark:bg-green-500 dark:text-black';
  };
  const choiceText = selected.map((id) => choiceLabel(id, question, lang, fixed)).join(', ');

  return (
    <section aria-labelledby={titleId} className="space-y-5 rounded-2xl border-2 border-green-600 bg-white p-5 sm:p-6 dark:border-green-500 dark:bg-black">
      <div className="flex flex-wrap items-center gap-3">
        <span className="inline-flex items-center gap-2 rounded-full border-2 border-green-600 bg-green-600 px-3 py-1 text-[11px] font-black uppercase tracking-[0.12em] text-white dark:border-green-500 dark:bg-green-500 dark:text-black">
          <Radio size={12} aria-hidden="true" />
          {t.openNow}
        </span>
        <SecrecyBadge secret={question.is_secret} />
        <RoundBadges question={question} />
        {question.closes_at ? <Countdown closesAt={question.closes_at} /> : null}
      </div>
      <h2 id={titleId} className="text-xl font-extrabold tracking-tight text-black sm:text-2xl dark:text-white">
        {pick(question as unknown as Record<string, unknown>, 'title', lang)}
      </h2>
      {pick(question as unknown as Record<string, unknown>, 'description', lang) ? (
        <p className="whitespace-pre-line font-medium text-stone-700 dark:text-stone-300">{pick(question as unknown as Record<string, unknown>, 'description', lang)}</p>
      ) : null}
      <p className="text-sm font-bold text-stone-600 dark:text-stone-300">{fmt(dict.voting.participation, { count: question.participants, total: question.eligible_snapshot ?? eligibleCount })}</p>
      {question.discussion_enabled ? <Discussion questionId={question.id} /> : null}
      {proxyGranted ? <Notice tone="info">{t.proxyGranted}</Notice> : null}
      {proxies.length ? (
        <label className={labelClass}>
          {t.voteAs}
          <select
            value={behalf}
            onChange={(e) => {
              setBehalf(e.target.value);
              setSelected([]);
              setReceipt(null);
            }}
            className={inputClass}
          >
            <option value="">{t.voteAsMe}</option>
            {proxies.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
        </label>
      ) : null}
      <p className="flex items-center gap-2 text-xs font-medium text-stone-500 dark:text-stone-400">
        {question.is_secret ? <EyeOff size={14} aria-hidden="true" /> : <Users size={14} aria-hidden="true" />}
        {question.is_secret ? dict.voting.secretHint : dict.voting.publicHint}
      </p>

      {question.attachment_docs.length ? (
        <div>
          <p className="text-[11px] font-black uppercase tracking-[0.12em] text-stone-600 dark:text-stone-400">{t.attachments}</p>
          <ul className="mt-1 space-y-1">
            {question.attachment_docs.map((d) => (
              <li key={d.id}>
                <a href={memberDocumentDownloadPath(d.id)} target="_blank" rel="noopener noreferrer" className="text-sm font-bold text-green-700 underline-offset-4 hover:underline dark:text-green-400">
                  {pick(d as unknown as Record<string, unknown>, 'title', lang)}
                </a>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {question.allow_vote_change && !question.is_secret ? <p className="text-xs font-bold text-stone-600 dark:text-stone-300">{t.changeAllowedHint}</p> : null}

      {question.has_voted && !changing ? (
        <div className="space-y-4">
          <div className="flex items-start gap-3 rounded-2xl border-2 border-green-600 bg-green-50 p-5 dark:border-green-500 dark:bg-green-950">
            <CheckCircle2 size={28} className="shrink-0 text-green-600 dark:text-green-400" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="text-lg font-extrabold text-black dark:text-white">{t.votedTitle}</p>
              <p className="font-medium text-stone-700 dark:text-stone-300">{t.votedText}</p>
              {canChange ? (
                <button type="button" className={`${smallButtonClass} mt-3`} disabled={paused} onClick={() => setChanging(true)}>
                  <Pencil size={14} aria-hidden="true" />
                  {t.changeVote}
                </button>
              ) : null}
            </div>
          </div>
          <ReceiptBox questionId={question.id} fresh={receipt} />
        </div>
      ) : expired && !question.has_voted ? (
        <Notice tone="info">{t.windowEnded}</Notice>
      ) : proxyGranted && !behalf ? null : eligible && !question.can_vote ? (
        <Notice tone="info">{fmt(t.notInGroup, { group: dict.voting.groups[question.audience_group!] })}</Notice>
      ) : eligible ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (selected.length && !paused) setConfirming(true);
          }}
          className="space-y-5"
        >
          <fieldset disabled={paused} className={paused ? 'opacity-50' : ''}>
            <legend className="mb-3 text-xs font-black uppercase tracking-[0.12em] text-black dark:text-white">
              {ranked ? t.chooseRanked : multiple ? fmt(t.chooseUpTo, { max: question.max_choices }) : t.chooseOne}
            </legend>
            <div className={`grid gap-3 ${question.question_type === 'yes_no_abstain' ? 'sm:grid-cols-3' : ''}`}>
              {choiceIds(question).map((id) => {
                const active = selected.includes(id);
                return (
                  <button
                    key={id}
                    type="button"
                    role={(multiple || ranked) && id !== ABSTAIN ? 'checkbox' : 'radio'}
                    aria-checked={active}
                    onClick={() => toggle(id)}
                    className={`min-h-16 rounded-2xl border-2 px-5 py-4 text-left text-lg font-black transition focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500 sm:text-xl ${tone(id, active)} ${
                      question.question_type === 'yes_no_abstain' ? 'text-center' : ''
                    }`}
                  >
                    {ranked && active && id !== ABSTAIN ? `${selected.indexOf(id) + 1}. ` : ''}
                    {choiceLabel(id, question, lang, fixed)}
                  </button>
                );
              })}
            </div>
          </fieldset>
          {error ? <Notice tone="error">{error}</Notice> : null}
          <button type="submit" disabled={!selected.length || vote.isPending || paused} className={`${primaryButtonClass} w-full py-4 text-sm`}>
            <Vote size={18} aria-hidden="true" />
            {vote.isPending ? t.submitting : changing ? t.submitChange : t.submit}
          </button>
          {changing ? (
            <button type="button" className={`${secondaryButtonClass} w-full`} onClick={() => setChanging(false)}>
              {t.cancel}
            </button>
          ) : null}
        </form>
      ) : null}

      {confirming ? (
        <Dialog open onClose={() => setConfirming(false)} labelledBy={`${titleId}-confirm`}>
          <div className="space-y-5 p-7 sm:p-10">
            <h3 id={`${titleId}-confirm`} className="text-2xl font-extrabold tracking-tight text-black dark:text-white">
              {t.confirmTitle}
            </h3>
            <p className="font-medium text-stone-700 dark:text-stone-300">{fmt(t.confirmText, { choice: choiceText })}</p>
            <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
              <button type="button" onClick={() => setConfirming(false)} className={secondaryButtonClass}>
                {t.cancel}
              </button>
              <button type="button" disabled={vote.isPending} onClick={() => vote.mutate()} className={primaryButtonClass}>
                {vote.isPending ? t.submitting : t.confirm}
              </button>
            </div>
          </div>
        </Dialog>
      ) : null}
    </section>
  );
}

function ClosedQuestion({ question }: { question: MemberQuestionView }) {
  const dict = useDictionary();
  const lang = useLang();
  const fixed = { yes: dict.voting.yes, no: dict.voting.no, abstain: dict.voting.abstain };
  const result = question.result;
  if (question.status === 'annulled') {
    return (
      <article className="space-y-3 rounded-2xl border-2 border-red-600 bg-red-50 p-5 dark:border-red-400 dark:bg-red-950">
        <div className="flex flex-wrap items-center gap-3">
          <Ban size={22} className="shrink-0 text-red-700 dark:text-red-300" aria-hidden="true" />
          <h3 className="text-lg font-extrabold text-black dark:text-white">{pick(question as unknown as Record<string, unknown>, 'title', lang)}</h3>
        </div>
        <p className="text-sm font-black uppercase tracking-[0.12em] text-red-800 dark:text-red-300">{dict.voting.annulledTitle}</p>
        {question.annulled_reason ? <p className="text-sm font-bold text-black dark:text-white">{fmt(dict.voting.reasonLine, { reason: question.annulled_reason })}</p> : null}
        <RoundBadges question={question} />
      </article>
    );
  }
  return (
    <article className="space-y-4 rounded-2xl border-2 border-black p-5 dark:border-white">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-lg font-extrabold text-black dark:text-white">{pick(question as unknown as Record<string, unknown>, 'title', lang)}</h3>
        {result ? (
          <span className={`inline-flex rounded-full border-2 px-3 py-1 text-[11px] font-black uppercase tracking-[0.12em] ${verdictTone[result.verdict]}`}>{dict.voting.verdicts[result.verdict]}</span>
        ) : null}
      </div>
      <SecrecyBadge secret={question.is_secret} />
      {result ? <ResultBars question={question} result={result} /> : null}
      {question.has_voted ? <ReceiptBox questionId={question.id} /> : null}
      {question.named_votes && question.named_votes.length ? (
        <details className="rounded-2xl border-2 border-black p-4 dark:border-white">
          <summary className="cursor-pointer text-xs font-black uppercase tracking-[0.12em] text-black dark:text-white">{dict.voting.namedVotes}</summary>
          <ul className="mt-3 space-y-1 text-sm font-medium text-stone-700 dark:text-stone-300">
            {question.named_votes.map((v, i) => (
              <li key={`${v.name}-${i}`}>
                <strong className="text-black dark:text-white">{v.name}</strong>: {v.selected.map((id) => choiceLabel(id, question, lang, fixed)).join(', ')}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </article>
  );
}

