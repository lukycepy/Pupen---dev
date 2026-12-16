'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Lightbulb } from 'lucide-react';
import Notice from '@/app/components/ui/Notice';
import { checkboxClass, inputClass, labelClass, primaryButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary } from '@/app/context/DictionaryContext';
import { ApiError, authFetch } from '@/lib/auth-fetch';
import { fmt } from '@/lib/format';
import { PROPOSAL_QUESTION_TYPES, VOTING_LIMITS, type MemberProposal, type QuestionType } from '@/lib/voting';

type ProposalsResponse = { enabled: boolean; canPropose: boolean; session: { id: string; title_cs: string; title_en: string } | null; items: MemberProposal[]; maxPending: number };
const KEY = ['member-voting', 'proposals'] as const;

const STATUS_TONE: Record<MemberProposal['status'], string> = {
  pending: 'border-amber-500 bg-amber-50 text-amber-800 dark:border-amber-400 dark:bg-amber-950 dark:text-amber-200',
  approved: 'border-green-600 bg-green-50 text-green-700 dark:border-green-500 dark:bg-green-950 dark:text-green-300',
  rejected: 'border-red-600 bg-red-50 text-red-700 dark:border-red-500 dark:bg-red-950 dark:text-red-300',
};

/** „Navrhnout bod k hlasování“ (jen když schůze povolila členské návrhy, CUST-001) + stav mých návrhů. */
export default function ProposalBox() {
  const dict = useDictionary();
  const t = dict.votingPage.proposals;
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: KEY, queryFn: () => authFetch<ProposalsResponse>('/api/voting/proposals'), refetchInterval: 15_000, retry: 1 });
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [type, setType] = useState<QuestionType>('yes_no_abstain');
  const [optionsText, setOptionsText] = useState('');
  const [maxChoices, setMaxChoices] = useState(1);
  const [secret, setSecret] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  const options = optionsText.split('\n').map((o) => o.trim()).filter(Boolean);
  const submit = useMutation({
    mutationFn: () =>
      authFetch('/api/voting/proposals', {
        method: 'POST',
        body: JSON.stringify({ title_cs: title, description_cs: description, question_type: type, options: type === 'yes_no_abstain' ? [] : options, max_choices: type === 'multiple_choice' ? maxChoices : 1, is_secret: secret }),
      }),
    onSuccess: () => {
      setTitle('');
      setDescription('');
      setOptionsText('');
      setError(null);
      setSent(true);
      void queryClient.invalidateQueries({ queryKey: KEY });
    },
    onError: (e) => {
      setSent(false);
      const code = e instanceof ApiError ? e.code : 'server_error';
      setError((t.errors as Record<string, string>)[code] ?? t.errors.server_error);
    },
  });

  const data = query.data;
  if (!data?.enabled) return null;
  const pending = data.items.filter((i) => i.status === 'pending').length;
  const full = pending >= data.maxPending;
  const needsOptions = type !== 'yes_no_abstain';
  const valid = title.trim().length >= 3 && (!needsOptions || options.length >= 2);

  return (
    <section aria-labelledby="proposal-title" className="space-y-4 rounded-2xl border-2 border-black p-5 dark:border-white">
      <h2 id="proposal-title" className="flex items-center gap-2 text-lg font-extrabold tracking-tight text-black dark:text-white">
        <Lightbulb size={20} aria-hidden="true" />
        {t.title}
      </h2>
      <p className="text-sm font-medium text-stone-600 dark:text-stone-300">{t.hint}</p>

      {data.canPropose ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (valid && !full) submit.mutate();
          }}
          className="space-y-4"
        >
          <div>
            <label htmlFor="proposal-name" className={labelClass}>
              {t.name}
            </label>
            <input id="proposal-name" value={title} maxLength={VOTING_LIMITS.title} onChange={(e) => setTitle(e.target.value)} className={inputClass} />
          </div>
          <div>
            <label htmlFor="proposal-desc" className={labelClass}>
              {t.reason}
            </label>
            <textarea id="proposal-desc" value={description} maxLength={VOTING_LIMITS.description} rows={3} onChange={(e) => setDescription(e.target.value)} className={inputClass} />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="proposal-type" className={labelClass}>
                {t.type}
              </label>
              <select id="proposal-type" value={type} onChange={(e) => setType(e.target.value as QuestionType)} className={inputClass}>
                {PROPOSAL_QUESTION_TYPES.map((qt) => (
                  <option key={qt} value={qt}>
                    {qt === 'yes_no_abstain' ? t.typeYesNo : dict.taxonomy.questionTypes[qt]}
                  </option>
                ))}
              </select>
            </div>
            <label className="flex items-center gap-3 self-end text-sm font-bold text-black dark:text-white">
              <input type="checkbox" className={checkboxClass} checked={secret} onChange={(e) => setSecret(e.target.checked)} />
              {t.secret}
            </label>
          </div>
          {needsOptions ? (
            <div>
              <label htmlFor="proposal-options" className={labelClass}>
                {t.options}
              </label>
              <textarea id="proposal-options" value={optionsText} rows={4} onChange={(e) => setOptionsText(e.target.value)} className={inputClass} />
              <p className="mt-1 text-xs font-medium text-stone-500 dark:text-stone-400">{t.optionsHint}</p>
              {type === 'multiple_choice' ? (
                <div className="mt-3">
                  <label htmlFor="proposal-max" className={labelClass}>
                    {t.maxChoices}
                  </label>
                  <input id="proposal-max" type="number" min={1} max={Math.max(1, options.length)} value={maxChoices} onChange={(e) => setMaxChoices(Number(e.target.value) || 1)} className={`${inputClass} !w-24`} />
                </div>
              ) : null}
            </div>
          ) : null}
          {full ? <Notice tone="info">{fmt(t.limitReached, { max: data.maxPending })}</Notice> : null}
          {error ? <Notice tone="error">{error}</Notice> : null}
          {sent && !error ? <Notice tone="success">{t.sent}</Notice> : null}
          <button type="submit" disabled={!valid || full || submit.isPending} className={primaryButtonClass}>
            {submit.isPending ? t.submitting : t.submit}
          </button>
        </form>
      ) : (
        <Notice tone="info">{t.membersOnly}</Notice>
      )}

      {data.items.length ? (
        <div>
          <h3 className="mb-2 text-xs font-black uppercase tracking-[0.12em] text-black dark:text-white">{t.mine}</h3>
          <ul className="space-y-2">
            {data.items.map((p) => (
              <li key={p.id} className="flex flex-wrap items-start justify-between gap-2 rounded-xl border-2 border-black/30 p-3 dark:border-white/30">
                <div className="min-w-0">
                  <p className="font-bold text-black dark:text-white">{p.title_cs}</p>
                  {p.status === 'rejected' && p.rejection_reason ? <p className="text-sm font-medium text-stone-600 dark:text-stone-300">{fmt(dict.voting.reasonLine, { reason: p.rejection_reason })}</p> : null}
                </div>
                <span className={`shrink-0 rounded-full border-2 px-3 py-0.5 text-[11px] font-black uppercase tracking-[0.1em] ${STATUS_TONE[p.status]}`}>{t.statuses[p.status]}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
