'use client';

import React, { useState } from 'react';
import { Download, FileText } from 'lucide-react';
import { activePillClass, pillClass } from '@/app/components/content/PageIntro';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { formatDate, pick } from '@/lib/content';
import { fmt } from '@/lib/format';
import { MEMBER_DOCUMENT_CATEGORIES, memberDocumentDownloadPath, type MemberDocument, type MemberDocumentCategory } from '@/lib/members';

/** Filtrovatelný seznam interních dokumentů. Stažení jde přes API s podepsaným odkazem (privátní bucket). */
export default function MemberDocuments({ documents }: { documents: MemberDocument[] }) {
  const dict = useDictionary();
  const lang = useLang();
  const t = dict.memberPortal.documents;
  const [filter, setFilter] = useState<MemberDocumentCategory | 'all'>('all');
  const shown = filter === 'all' ? documents : documents.filter((d) => d.category === filter);

  if (!documents.length) {
    return (
      <div className="rounded-[2.5rem] border-2 border-dashed border-black/30 px-6 py-12 text-center dark:border-white/30">
        <FileText className="mx-auto mb-4 text-green-600 dark:text-green-400" size={32} aria-hidden="true" />
        <p className="font-medium text-stone-600 dark:text-stone-300">{t.empty}</p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div role="group" aria-label={t.filterLabel} className="flex flex-wrap gap-2">
        {(['all', ...MEMBER_DOCUMENT_CATEGORIES] as const).map((c) => (
          <button key={c} type="button" aria-pressed={filter === c} onClick={() => setFilter(c)} className={`${filter === c ? activePillClass : pillClass} focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500`}>
            {c === 'all' ? t.all : dict.taxonomy.memberDocumentCategories[c]}
          </button>
        ))}
      </div>
      {shown.length === 0 ? (
        <p className="text-sm font-bold text-stone-500 dark:text-stone-400">{t.emptyFiltered}</p>
      ) : (
        <ul className="grid gap-4 md:grid-cols-2">
          {shown.map((doc) => {
            const title = pick(doc as unknown as Record<string, unknown>, 'title', lang);
            return (
              <li key={doc.id} className="flex flex-col gap-4 rounded-[2rem] border-2 border-black p-5 sm:flex-row sm:items-center sm:justify-between dark:border-white">
                <div className="min-w-0">
                  <p className="font-extrabold text-black dark:text-white">{title}</p>
                  <p className="text-xs font-black uppercase tracking-[0.12em] text-green-700 dark:text-green-400">
                    {dict.taxonomy.memberDocumentCategories[doc.category]}
                    {doc.meeting_date ? ` · ${fmt(t.meetingDate, { date: formatDate(doc.meeting_date, lang, { dateStyle: 'medium' }) })}` : ''}
                  </p>
                </div>
                <a
                  href={memberDocumentDownloadPath(doc.id)}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={fmt(t.downloadLabel, { title })}
                  className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl border-2 border-black bg-white px-4 py-2 text-xs font-black uppercase tracking-[0.1em] text-black transition hover:border-green-600 hover:bg-green-600 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500 dark:border-white dark:bg-black dark:text-white dark:hover:border-green-500 dark:hover:bg-green-500 dark:hover:text-black"
                >
                  <Download size={14} aria-hidden="true" />
                  {t.download}
                </a>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
