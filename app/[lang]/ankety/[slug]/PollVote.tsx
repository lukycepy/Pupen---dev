'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, LogIn } from 'lucide-react';
import PollResults from '@/app/components/polls/PollResults';
import Notice from '@/app/components/ui/Notice';
import { primaryButtonClass, secondaryButtonClass } from '@/app/components/ui/formStyles';
import { useAuth } from '@/app/context/AuthContext';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { ApiError, authFetch } from '@/lib/auth-fetch';
import { fmt } from '@/lib/format';
import { optionLabel, type PublicPoll } from '@/lib/polls';

/** Hlasování v anketě: jedna nebo více možností, výsledky podle nastavení ankety. */
export default function PollVote({ slug }: { slug: string }) {
  const dict = useDictionary();
  const lang = useLang();
  const t = dict.pollsPage;
  const errors = dict.admin.errors as Record<string, string>;
  const { status: authStatus } = useAuth();
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<string[]>([]);
  const key = ['poll', slug, authStatus];
  const query = useQuery({ queryKey: key, queryFn: () => authFetch<{ poll: PublicPoll }>(`/api/polls/${slug}`), enabled: authStatus !== 'loading' });

  const vote = useMutation({
    mutationFn: () => authFetch<{ poll: PublicPoll }>(`/api/polls/${slug}/vote`, { method: 'POST', body: JSON.stringify({ options: selected }) }),
    onSuccess: (data) => queryClient.setQueryData(key, data),
    onError: () => void query.refetch(),
  });

  if (query.isPending) return <p className="text-sm font-bold text-stone-500 dark:text-stone-400">{t.loading}</p>;
  if (query.isError) return <Notice tone="error">{errors[(query.error as ApiError).code] ?? errors.server_error}</Notice>;
  const poll = query.data.poll;
  const needsLogin = poll.vote_mode === 'account' && authStatus !== 'authenticated';
  const voteError = vote.error instanceof ApiError ? (vote.error.code === 'already_voted' ? t.alreadyVoted : vote.error.code === 'closed' ? t.closedNotice : (errors[vote.error.code] ?? errors.server_error)) : null;
  const toggle = (id: string) =>
    setSelected((list) => (poll.multiple ? (list.includes(id) ? list.filter((x) => x !== id) : list.length < poll.max_choices ? [...list, id] : list) : [id]));
  const dateFmt = new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'cs-CZ', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Prague' });

  return (
    <div className="space-y-6">
      {poll.closes_at && poll.open ? <p className="text-xs font-bold text-stone-500 dark:text-stone-400">{fmt(t.closesAt, { date: dateFmt.format(new Date(poll.closes_at)) })}</p> : null}
      {!poll.open && !poll.hasVoted ? <Notice tone="info">{poll.opens_at && new Date(poll.opens_at) > new Date() ? fmt(t.opensAt, { date: dateFmt.format(new Date(poll.opens_at)) }) : t.closedNotice}</Notice> : null}
      {poll.hasVoted ? (
        <Notice tone="success">
          <Check size={14} className="mr-1 inline" aria-hidden="true" />
          {t.thanks}
        </Notice>
      ) : null}

      {poll.open && !poll.hasVoted ? (
        <form
          className="space-y-4 rounded-2xl border-2 border-black bg-white p-5 dark:border-white dark:bg-black"
          onSubmit={(e) => {
            e.preventDefault();
            vote.mutate();
          }}
        >
          <fieldset className="space-y-2">
            <legend className="mb-3 text-sm font-black text-black dark:text-white">{poll.multiple ? fmt(t.pickMany, { max: poll.max_choices }) : t.pickOne}</legend>
            <div className={poll.kind === 'photo' ? 'grid gap-3 sm:grid-cols-2' : 'space-y-2'}>
              {poll.options.map((o) => {
                const on = selected.includes(o.id);
                return (
                  <label
                    key={o.id}
                    className={`flex cursor-pointer flex-col gap-2 rounded-xl border-2 p-3 text-sm font-bold transition ${
                      on ? 'border-green-600 bg-green-50 text-black dark:border-green-500 dark:bg-green-950 dark:text-white' : 'border-black text-black hover:border-green-600 dark:border-white dark:text-white dark:hover:border-green-500'
                    }`}
                  >
                    {poll.kind === 'photo' && o.image_url ? (
                      // eslint-disable-next-line @next/next/no-img-element -- obrázek z veřejného bucketu, velikost nastavuje CSS
                      <img decoding="async" src={o.image_url} alt={optionLabel(o, lang)} loading="lazy" className="aspect-[4/3] w-full rounded-lg border-2 border-black object-cover dark:border-white" />
                    ) : null}
                    <span className="flex items-center gap-3">
                      <input
                        type={poll.multiple ? 'checkbox' : 'radio'}
                        name="poll-option"
                        checked={on}
                        onChange={() => toggle(o.id)}
                        className="h-4 w-4 accent-green-600 dark:accent-green-500"
                      />
                      <span className="min-w-0 break-words">
                        {optionLabel(o, lang)}
                        {poll.kind === 'date' && o.starts_at ? <span className="block text-xs font-medium text-stone-500 dark:text-stone-400">{dateFmt.format(new Date(o.starts_at))}</span> : null}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>
          {voteError ? <Notice tone="error">{voteError}</Notice> : null}
          {needsLogin ? (
            <Link href={`/${lang}/prihlaseni?next=${encodeURIComponent(`/${lang}/ankety/${slug}`)}`} className={secondaryButtonClass}>
              <LogIn size={16} aria-hidden="true" />
              {t.loginToVote}
            </Link>
          ) : (
            <button type="submit" className={primaryButtonClass} disabled={!selected.length || vote.isPending}>
              {t.vote}
            </button>
          )}
          <p className="text-xs font-medium text-stone-500 dark:text-stone-400">{poll.vote_mode === 'account' ? t.modeAccount : t.modeDevice}</p>
        </form>
      ) : null}

      <section className="space-y-3 rounded-2xl border-2 border-black bg-white p-5 dark:border-white dark:bg-black">
        <h2 className="text-base font-extrabold text-black dark:text-white">{t.results}</h2>
        {poll.results ? <PollResults poll={poll} options={poll.options} tally={poll.results} /> : <p className="text-sm font-medium text-stone-600 dark:text-stone-300">{t.resultsHidden[poll.results_visibility]}</p>}
      </section>
    </div>
  );
}
