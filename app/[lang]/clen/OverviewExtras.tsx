import React from 'react';
import Link from 'next/link';
import { Award, ListChecks, Newspaper } from 'lucide-react';
import { fmt } from '@/lib/format';
import type { ArticleListItem } from '@/lib/public-content';
import type { MemberProfile } from '@/lib/members';

type T = {
  newsTitle: string;
  newsAll: string;
  checklistTitle: string;
  checklistHint: string;
  steps: { phone: string; study: string; faculty: string; tshirt: string; event: string };
  badgesTitle: string;
  badgeNames: Record<'first' | 'five' | 'ten' | 'twentyfive', string>;
  attendedLine: string;
};

const MILESTONES = [['first', 1], ['five', 5], ['ten', 10], ['twentyfive', 25]] as const;
const box = 'space-y-3 rounded-2xl border-2 border-black bg-white p-5 sm:p-6 dark:border-white dark:bg-black';

/** Nástěnka novinek, onboarding checklist pro nového člena a odznaky za účast. Co není k zobrazení, se nevykreslí. */
export default function OverviewExtras({ lang, news, member, hasEvent, attended, t }: { lang: 'cs' | 'en'; news: ArticleListItem[]; member: MemberProfile | null; hasEvent: boolean; attended: number; t: T }) {
  const steps = member
    ? [
        { key: 'phone', done: !!member.phone, label: t.steps.phone },
        { key: 'study', done: !!member.study_program, label: t.steps.study },
        { key: 'faculty', done: !!member.faculty, label: t.steps.faculty },
        { key: 'tshirt', done: !!member.tshirt_size, label: t.steps.tshirt },
        { key: 'event', done: hasEvent, label: t.steps.event },
      ]
    : [];
  const open = steps.filter((s) => !s.done);
  const earned = MILESTONES.filter(([, n]) => attended >= n);
  return (
    <>
      {news.length ? (
        <section aria-label={t.newsTitle} className={box}>
          <h2 className="flex items-center gap-3 text-lg font-extrabold text-black dark:text-white"><Newspaper size={20} aria-hidden="true" />{t.newsTitle}</h2>
          <ul className="space-y-2 text-sm font-medium text-black dark:text-white">
            {news.map((a) => (
              <li key={a.id}>
                <Link href={`/${lang}/aktuality/${a.slug}`} className="font-bold underline">{lang === 'en' && a.title_en ? a.title_en : a.title_cs}</Link>
                {a.published_at ? <span className="ml-2 text-xs">{new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'cs-CZ', { dateStyle: 'medium', timeZone: 'Europe/Prague' }).format(new Date(a.published_at))}</span> : null}
              </li>
            ))}
          </ul>
          <Link href={`/${lang}/aktuality`} className="text-sm font-bold underline text-black dark:text-white">{t.newsAll}</Link>
        </section>
      ) : null}
      {member && open.length ? (
        <section aria-label={t.checklistTitle} className={box}>
          <h2 className="flex items-center gap-3 text-lg font-extrabold text-black dark:text-white"><ListChecks size={20} aria-hidden="true" />{t.checklistTitle} ({steps.length - open.length}/{steps.length})</h2>
          <p className="text-sm font-medium text-black dark:text-white">{t.checklistHint}</p>
          <ul className="space-y-1 text-sm font-bold text-black dark:text-white">
            {steps.map((s) => (
              <li key={s.key}>{s.done ? '✓' : '○'} {s.key === 'event' ? <Link href={`/${lang}/akce`} className="underline">{s.label}</Link> : s.done ? s.label : <Link href={`/${lang}/clen?sekce=profil`} className="underline">{s.label}</Link>}</li>
            ))}
          </ul>
        </section>
      ) : null}
      {earned.length ? (
        <section aria-label={t.badgesTitle} className={box}>
          <h2 className="flex items-center gap-3 text-lg font-extrabold text-black dark:text-white"><Award size={20} aria-hidden="true" />{t.badgesTitle}</h2>
          <p className="text-sm font-medium text-black dark:text-white">{fmt(t.attendedLine, { count: attended })}</p>
          <ul className="flex flex-wrap gap-2">
            {earned.map(([k]) => <li key={k} className="rounded-full border-2 border-green-600 px-3 py-1 text-xs font-black uppercase tracking-[0.1em] text-black dark:border-green-500 dark:text-white">{t.badgeNames[k]}</li>)}
          </ul>
        </section>
      ) : null}
    </>
  );
}
