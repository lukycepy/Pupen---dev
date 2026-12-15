'use client';

import React from 'react';
import Link from 'next/link';
import { ExternalLink, FileText, X } from 'lucide-react';
import Dialog from '@/app/components/ui/Dialog';
import { secondaryButtonClass, smallButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { fmt } from '@/lib/format';
import { CATEGORY_COLOR_CLASSES, formatItemRange, itemDescription, itemTitle, type CalendarItem } from '@/lib/calendar';

/** Rychlý náhled položky v modálním okně bez opuštění kalendáře (CAL-029). */
export default function CalendarItemDetail({ item, onClose, actions, showAudience = false }: { item: CalendarItem | null; onClose: () => void; actions?: React.ReactNode; showAudience?: boolean }) {
  const lang = useLang();
  const t = useDictionary().calendar;
  const titleId = React.useId();
  if (!item) return null;
  const description = itemDescription(item, lang);

  const row = (label: string, value: React.ReactNode) => (
    <div className="grid gap-1 sm:grid-cols-[8rem_minmax(0,1fr)]">
      <dt className="text-[10px] font-black uppercase tracking-[0.16em] text-stone-500 dark:text-stone-400">{label}</dt>
      <dd className="text-sm font-bold text-black dark:text-white">{value}</dd>
    </div>
  );

  return (
    <Dialog open onClose={onClose} labelledBy={titleId}>
      <div className="space-y-5 p-6 sm:p-8">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0 space-y-2">
            <span className={`inline-block rounded-md border-2 px-2 py-0.5 text-[10px] font-black uppercase tracking-[0.1em] ${CATEGORY_COLOR_CLASSES[item.category]}`}>
              {item.source === 'event' ? t.eventLayer : t.categories[item.category]}
            </span>
            <h2 id={titleId} className="text-2xl font-extrabold tracking-tight text-black dark:text-white">
              {itemTitle(item, lang)}
            </h2>
            {item.is_tentative ? <p className="text-xs font-black uppercase tracking-[0.1em] text-amber-700 dark:text-amber-400">{t.tentative}</p> : null}
          </div>
          <button type="button" onClick={onClose} className={smallButtonClass} aria-label={t.detailClose}>
            <X size={14} aria-hidden="true" />
          </button>
        </div>
        <dl className="space-y-3">
          {row(t.when, `${formatItemRange(item, lang)}${item.all_day ? ` · ${t.allDay}` : ''}`)}
          {item.location ? row(t.where, item.location) : null}
          {row(t.scope, t.scopes[item.scope])}
          {showAudience ? row(t.audience, t.audiences[item.audience]) : null}
          {item.team ? row(t.team, t.teams[item.team]) : null}
          {item.tags.length ? row(t.tags, item.tags.map((tag) => `#${tag}`).join(' ')) : null}
        </dl>
        {description ? <p className="whitespace-pre-line text-sm font-medium leading-relaxed text-stone-700 dark:text-stone-300">{description}</p> : null}
        <div className="flex flex-wrap gap-2">
          {item.url ? (
            item.url.startsWith('/') ? (
              <Link href={item.url} className={secondaryButtonClass}>
                {item.source === 'event' ? t.openEvent : t.openLink}
              </Link>
            ) : (
              <a href={item.url} target="_blank" rel="noopener noreferrer" className={secondaryButtonClass}>
                <ExternalLink size={14} aria-hidden="true" />
                {t.openLink}
              </a>
            )
          ) : null}
          {item.source_url ? (
            <a href={item.source_url} target="_blank" rel="noopener noreferrer" className={secondaryButtonClass}>
              <FileText size={14} aria-hidden="true" />
              {t.source}
              {item.source_page ? ` (${fmt(t.sourcePage, { page: item.source_page })})` : ''}
            </a>
          ) : null}
          {actions}
        </div>
      </div>
    </Dialog>
  );
}
