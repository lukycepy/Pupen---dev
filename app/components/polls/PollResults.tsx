'use client';

import React from 'react';
import { Download } from 'lucide-react';
import { smallButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { fmt } from '@/lib/format';
import { buildPollChartSvg, optionLabel, pollTitle, rankedResults, scaleAverage, type Poll, type PollOption, type PollTally } from '@/lib/polls';

/** Výsledky ankety (sloupcový graf) s exportem do SVG / PNG pro Instagram Stories (VOT-039). */
export default function PollResults({ poll, options, tally, exportable = true }: { poll: Poll; options: PollOption[]; tally: PollTally; exportable?: boolean }) {
  const dict = useDictionary();
  const lang = useLang();
  const t = dict.pollsPage;
  const rows = rankedResults(poll, options, tally);
  const average = poll.kind === 'scale' ? scaleAverage(options, tally) : null;

  const svg = (dark: boolean) =>
    buildPollChartSvg({
      title: pollTitle(poll, lang),
      rows: rows.map((r) => ({ label: optionLabel(r.option, lang), votes: r.votes, share: r.share })),
      footer: fmt(t.chartFooter, { voters: tally.voters }),
      votesLabel: t.votesShort,
      dark,
    });

  const download = (blob: Blob, ext: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `anketa-${poll.slug}.${ext}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const exportSvg = () => download(new Blob([svg(false)], { type: 'image/svg+xml' }), 'svg');
  const exportPng = () => {
    const img = new Image();
    const url = URL.createObjectURL(new Blob([svg(false)], { type: 'image/svg+xml' }));
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = 1080;
      canvas.height = 1920;
      canvas.getContext('2d')?.drawImage(img, 0, 0);
      URL.revokeObjectURL(url);
      canvas.toBlob((blob) => blob && download(blob, 'png'), 'image/png');
    };
    img.src = url;
  };

  return (
    <div className="space-y-4">
      <p className="text-xs font-black uppercase tracking-[0.12em] text-stone-500 dark:text-stone-400">
        {fmt(t.voters, { count: tally.voters })}
        {average !== null ? ` · ${fmt(t.average, { value: average.toFixed(2) })}` : ''}
      </p>
      <ol className="space-y-3">
        {rows.map((r) => (
          <li key={r.option.id}>
            <div className="mb-1 flex items-baseline justify-between gap-3 text-sm font-bold text-black dark:text-white">
              <span className="min-w-0 break-words">{optionLabel(r.option, lang)}</span>
              <span className="shrink-0 tabular-nums text-stone-600 dark:text-stone-300">
                {Math.round(r.share * 100)} % · {r.votes}
              </span>
            </div>
            <div className="h-4 overflow-hidden rounded-full border-2 border-black dark:border-white" role="presentation">
              <div className="h-full bg-green-600 dark:bg-green-500" style={{ width: `${Math.round(r.share * 100)}%` }} />
            </div>
          </li>
        ))}
      </ol>
      {exportable && tally.voters > 0 ? (
        <div className="flex flex-wrap gap-2">
          <button type="button" className={smallButtonClass} onClick={exportPng}>
            <Download size={14} aria-hidden="true" />
            {t.exportPng}
          </button>
          <button type="button" className={smallButtonClass} onClick={exportSvg}>
            <Download size={14} aria-hidden="true" />
            {t.exportSvg}
          </button>
        </div>
      ) : null}
    </div>
  );
}
