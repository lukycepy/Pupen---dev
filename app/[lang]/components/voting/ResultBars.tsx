'use client';

import React from 'react';
import { CheckCircle2 } from 'lucide-react';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { fmt } from '@/lib/format';
import { ABSTAIN, choiceIds, choiceLabel, type QuestionResult, type Verdict, type VotingQuestion } from '@/lib/voting';

export const verdictTone: Record<Verdict, string> = {
  approved: 'border-green-600 bg-green-600 text-white dark:border-green-500 dark:bg-green-500 dark:text-black',
  decided: 'border-green-600 bg-green-600 text-white dark:border-green-500 dark:bg-green-500 dark:text-black',
  rejected: 'border-red-600 bg-red-600 text-white dark:border-red-500 dark:bg-red-500 dark:text-black',
  inquorate: 'border-amber-600 bg-amber-500 text-black dark:border-amber-400 dark:bg-amber-400 dark:text-black',
  tie: 'border-black bg-white text-black dark:border-white dark:bg-black dark:text-white',
  no_votes: 'border-black bg-white text-black dark:border-white dark:bg-black dark:text-white',
};

/**
 * Sloupcový graf výsledků (vodorovné pruhy s popiskem a počtem, aby šel číst i bez barev).
 * `size="xl"` je pro 16:9 projekci (velikosti v jednotkách kontejneru cqw).
 */
export default function ResultBars({
  question,
  result,
  size = 'md',
}: {
  question: Pick<VotingQuestion, 'question_type' | 'options'>;
  result: QuestionResult;
  size?: 'md' | 'xl';
}) {
  const dict = useDictionary();
  const lang = useLang();
  const fixed = { yes: dict.voting.yes, no: dict.voting.no, abstain: dict.voting.abstain };
  const ids = choiceIds(question);
  const max = Math.max(1, ...ids.map((id) => result.tally.counts[id] ?? 0));
  const xl = size === 'xl';

  return (
    <div className={xl ? 'space-y-[1.2cqw]' : 'space-y-3'}>
    <ul className={xl ? 'space-y-[1.2cqw]' : 'space-y-3'}>
      {ids.map((id) => {
        const n = result.tally.counts[id] ?? 0;
        const pct = result.tally.ballots ? Math.round((n / result.tally.ballots) * 100) : 0;
        const winner = result.winners.includes(id);
        const bar = winner
          ? 'bg-green-600 dark:bg-green-500'
          : id === ABSTAIN
            ? 'bg-stone-300 dark:bg-stone-700'
            : 'bg-black dark:bg-white';
        return (
          <li key={id}>
            <div className={`flex items-baseline justify-between gap-3 font-black text-black dark:text-white ${xl ? 'text-[2cqw]' : 'text-sm'}`}>
              <span className="flex min-w-0 items-center gap-2 truncate">
                {winner ? <CheckCircle2 className={`shrink-0 text-green-600 dark:text-green-400 ${xl ? 'h-[2cqw] w-[2cqw]' : 'h-4 w-4'}`} aria-hidden="true" /> : null}
                {choiceLabel(id, question, lang, fixed)}
              </span>
              <span className="shrink-0 tabular-nums">
                {fmt(dict.voting.votes, { count: n })} · {pct} %
              </span>
            </div>
            <div className={`mt-1 overflow-hidden rounded-full border-2 border-black dark:border-white ${xl ? 'h-[2.2cqw]' : 'h-4'}`} aria-hidden="true">
              <div className={`h-full ${bar}`} style={{ width: `${(n / max) * 100}%` }} />
            </div>
          </li>
        );
      })}
    </ul>
    {result.chairDecided ? <p className={`font-bold text-stone-700 dark:text-stone-300 ${xl ? 'text-[1.8cqw]' : 'text-sm'}`}>{dict.voting.chairDecided}</p> : null}
    </div>
  );
}
