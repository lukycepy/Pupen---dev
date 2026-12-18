import React from 'react';
import type { StatusReport } from '@/lib/status';

type Labels = { title: string; subtitle: string; allOk: string; someDown: string; updated: string; ok: string; down: string; off: string; services: Record<string, string> };

/** Seznam služeb se stavem; sdílí ho `/[lang]/stav` i samostatná stránka `status.pupen.org`. */
export default function StatusBoard({ report, labels, lang }: { report: StatusReport; labels: Labels; lang: 'cs' | 'en' }) {
  const when = new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'cs-CZ', { dateStyle: 'medium', timeStyle: 'medium', timeZone: 'Europe/Prague' }).format(new Date(report.checked_at));
  const tone = (state: string) =>
    state === 'ok' ? 'text-green-700 dark:text-green-400' : state === 'down' ? 'text-red-700 dark:text-red-400' : 'text-stone-600 dark:text-stone-300';
  return (
    <div className="mx-auto max-w-xl space-y-4 px-4 py-10 text-black dark:text-white">
      <h1 className="border-b-2 border-black pb-5 text-3xl font-extrabold tracking-tight dark:border-white">{labels.title}</h1>
      <p role="status" className={`rounded-xl border-2 p-4 font-bold ${report.overall === 'ok' ? 'border-green-600 text-green-700 dark:border-green-500 dark:text-green-400' : 'border-red-600 text-red-700 dark:border-red-500 dark:text-red-400'}`}>
        {report.overall === 'ok' ? labels.allOk : labels.someDown}
      </p>
      <ul className="space-y-3">
        {report.services.map((s) => (
          <li key={s.key} className="flex justify-between rounded-xl border-2 border-black p-4 font-bold dark:border-white">
            <span>{labels.services[s.key]}</span>
            <span className={tone(s.state)}>{s.state === 'ok' ? labels.ok : s.state === 'down' ? labels.down : labels.off}</span>
          </li>
        ))}
      </ul>
      <p className="text-xs font-medium text-stone-600 dark:text-stone-300">{labels.updated.replace('{time}', when)}</p>
    </div>
  );
}
