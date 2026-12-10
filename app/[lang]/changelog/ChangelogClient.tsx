'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowUpRight, Lock, ShieldCheck } from 'lucide-react';
import type { ChangeArea, ChangeType, ChangelogRelease } from '@/lib/changelog';

type Lang = 'cs' | 'en';

const TYPE_META: Record<ChangeType, { cs: string; en: string; dot: string; chip: string }> = {
  added: { cs: 'Přidáno', en: 'Added', dot: 'bg-emerald-500', chip: 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950 dark:text-emerald-200 dark:border-emerald-800' },
  changed: { cs: 'Změněno', en: 'Changed', dot: 'bg-sky-500', chip: 'bg-sky-50 text-sky-800 border-sky-200 dark:bg-sky-950 dark:text-sky-200 dark:border-sky-800' },
  fixed: { cs: 'Opraveno', en: 'Fixed', dot: 'bg-amber-500', chip: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950 dark:text-amber-200 dark:border-amber-800' },
  removed: { cs: 'Odebráno', en: 'Removed', dot: 'bg-rose-500', chip: 'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-950 dark:text-rose-200 dark:border-rose-800' },
};

const AREA_LABELS: Record<ChangeArea, { cs: string; en: string }> = {
  web: { cs: 'Web', en: 'Website' },
  events: { cs: 'Akce', en: 'Events' },
  tickets: { cs: 'Vstupenky', en: 'Tickets' },
  membership: { cs: 'Členství', en: 'Membership' },
  finance: { cs: 'Finance', en: 'Finance' },
  newsletter: { cs: 'Novinky', en: 'Newsletter' },
  trustbox: { cs: 'Schránka důvěry', en: 'Trust box' },
  email: { cs: 'E-maily', en: 'Emails' },
  security: { cs: 'Bezpečnost', en: 'Security' },
  admin: { cs: 'Administrace', en: 'Admin' },
  system: { cs: 'Systém', en: 'System' },
};

const TYPES: ChangeType[] = ['added', 'changed', 'fixed', 'removed'];

/** Deterministické datum (stejné na serveru i v prohlížeči → žádný hydratační nesoulad). */
function formatDate(ymd: string, lang: Lang) {
  const [y, m, d] = ymd.split('-').map(Number);
  if (!y || !m || !d) return ymd;
  if (lang === 'en') {
    const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    return `${d} ${months[m - 1]} ${y}`;
  }
  return `${d}. ${m}. ${y}`;
}

export default function ChangelogClient({ lang, releases, emptyLabel }: { lang: Lang; releases: ChangelogRelease[]; emptyLabel: string }) {
  const [type, setType] = useState<ChangeType | 'all'>('all');
  const [area, setArea] = useState<ChangeArea | 'all'>('all');

  const counts = useMemo(() => {
    const byType: Record<string, number> = {};
    const byArea: Record<string, number> = {};
    for (const r of releases)
      for (const i of r.items) {
        byType[i.type] = (byType[i.type] || 0) + 1;
        byArea[i.area] = (byArea[i.area] || 0) + 1;
      }
    return { byType, byArea };
  }, [releases]);

  const areas = useMemo(() => (Object.keys(AREA_LABELS) as ChangeArea[]).filter((a) => counts.byArea[a]), [counts.byArea]);

  const visible = useMemo(
    () =>
      releases
        .map((r) => ({ ...r, items: r.items.filter((i) => (type === 'all' || i.type === type) && (area === 'all' || i.area === area)) }))
        .filter((r) => r.items.length > 0),
    [area, releases, type],
  );

  const chip = (active: boolean) =>
    `inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-black transition ${
      active
        ? 'bg-stone-900 text-white border-stone-900 dark:bg-white dark:text-stone-900 dark:border-white'
        : 'bg-white text-stone-600 border-stone-200 hover:border-stone-400 dark:bg-stone-900 dark:text-stone-300 dark:border-stone-700'
    }`;

  return (
    <div className="space-y-8">
      <div className="bg-white dark:bg-stone-900 border border-stone-100 dark:border-stone-800 rounded-[2rem] p-5 shadow-sm space-y-4">
        <div>
          <div className="text-[10px] font-black uppercase tracking-widest text-stone-400 mb-2">{lang === 'en' ? 'Change type' : 'Typ změny'}</div>
          <div className="flex flex-wrap gap-2" role="group" aria-label={lang === 'en' ? 'Change type' : 'Typ změny'}>
            <button type="button" className={chip(type === 'all')} aria-pressed={type === 'all'} onClick={() => setType('all')}>
              {lang === 'en' ? 'All' : 'Vše'}
            </button>
            {TYPES.filter((ty) => counts.byType[ty]).map((ty) => (
              <button key={ty} type="button" className={chip(type === ty)} aria-pressed={type === ty} onClick={() => setType(ty)}>
                <span className={`h-2 w-2 rounded-full ${TYPE_META[ty].dot}`} aria-hidden />
                {TYPE_META[ty][lang]}
                <span className="opacity-60">{counts.byType[ty]}</span>
              </button>
            ))}
          </div>
        </div>
        <div>
          <div className="text-[10px] font-black uppercase tracking-widest text-stone-400 mb-2">{lang === 'en' ? 'Area' : 'Oblast webu'}</div>
          <div className="flex flex-wrap gap-2" role="group" aria-label={lang === 'en' ? 'Area' : 'Oblast webu'}>
            <button type="button" className={chip(area === 'all')} aria-pressed={area === 'all'} onClick={() => setArea('all')}>
              {lang === 'en' ? 'All' : 'Vše'}
            </button>
            {areas.map((a) => (
              <button key={a} type="button" className={chip(area === a)} aria-pressed={area === a} onClick={() => setArea(a)}>
                {AREA_LABELS[a][lang]}
                <span className="opacity-60">{counts.byArea[a]}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {visible.length === 0 ? (
        <div className="text-center py-16 text-stone-400 font-bold">{emptyLabel || (lang === 'en' ? 'No changes match the filter.' : 'Filtru neodpovídají žádné změny.')}</div>
      ) : (
        <ol className="relative border-l-2 border-stone-200 dark:border-stone-800 ml-3 space-y-10">
          {visible.map((release) => (
            <li key={release.version} className="pl-8 relative">
              <span className="absolute -left-[11px] top-1.5 h-5 w-5 rounded-full border-4 border-stone-50 dark:border-stone-950 bg-emerald-600" aria-hidden />
              <article id={release.version} className="bg-white dark:bg-stone-900 border border-stone-100 dark:border-stone-800 rounded-[2rem] p-6 md:p-8 shadow-sm">
                <header className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <a href={`#${release.version}`} className="font-mono text-sm font-black text-emerald-700 dark:text-emerald-400 hover:underline">
                    {release.version}
                  </a>
                  <time dateTime={release.date} className="text-sm font-bold text-stone-500">
                    {formatDate(release.date, lang)}
                  </time>
                </header>
                <h2 className="mt-2 text-xl md:text-2xl font-black tracking-tight text-stone-900 dark:text-white">{release.title[lang] || release.title.cs}</h2>

                <div className="mt-5 space-y-5">
                  {TYPES.map((ty) => {
                    const items = release.items.filter((i) => i.type === ty);
                    if (!items.length) return null;
                    return (
                      <section key={ty}>
                        <h3 className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-[11px] font-black uppercase tracking-widest ${TYPE_META[ty].chip}`}>
                          {TYPE_META[ty][lang]}
                        </h3>
                        <ul className="mt-3 space-y-2.5">
                          {items.map((item, idx) => {
                            const href = item.href ? `/${lang}${item.href === '/' ? '' : item.href}` : null;
                            return (
                              <li key={idx} className="flex gap-3 text-[15px] leading-relaxed text-stone-700 dark:text-stone-300">
                                <span className={`mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full ${TYPE_META[ty].dot}`} aria-hidden />
                                <div className="min-w-0">
                                  <span>{item.text[lang] || item.text.cs}</span>{' '}
                                  <span className="whitespace-nowrap text-[11px] font-black uppercase tracking-wider text-stone-400">· {AREA_LABELS[item.area][lang]}</span>
                                  {href ? (
                                    <Link
                                      href={href}
                                      className="ml-2 inline-flex items-center gap-1 whitespace-nowrap text-sm font-black text-emerald-700 dark:text-emerald-400 hover:underline"
                                    >
                                      {lang === 'en' ? 'Open' : 'Otevřít'}
                                      <ArrowUpRight size={14} aria-hidden />
                                      {item.access === 'member' ? (
                                        <span className="ml-1 inline-flex items-center gap-1 rounded-full bg-stone-100 dark:bg-stone-800 px-2 py-0.5 text-[10px] font-black uppercase tracking-wider text-stone-600 dark:text-stone-300">
                                          <Lock size={10} aria-hidden /> {lang === 'en' ? 'sign-in required' : 'vyžaduje přihlášení'}
                                        </span>
                                      ) : item.access === 'admin' ? (
                                        <span className="ml-1 inline-flex items-center gap-1 rounded-full bg-stone-900 dark:bg-white px-2 py-0.5 text-[10px] font-black uppercase tracking-wider text-white dark:text-stone-900">
                                          <ShieldCheck size={10} aria-hidden /> {lang === 'en' ? 'admin' : 'administrace'}
                                        </span>
                                      ) : null}
                                    </Link>
                                  ) : null}
                                </div>
                              </li>
                            );
                          })}
                        </ul>
                      </section>
                    );
                  })}
                </div>
              </article>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
