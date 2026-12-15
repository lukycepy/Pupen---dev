'use client';

import React, { useState } from 'react';
import { Copy, ExternalLink, Printer } from 'lucide-react';
import { smallButtonClass } from '@/app/components/ui/formStyles';
import { useToast } from '@/app/context/ToastContext';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { facebookEventText } from '@/lib/event-export';
import { EditorCard } from './editor';

type Props = {
  event: { id: string; slug: string; title_cs: string; title_en: string; description_cs: string; description_en: string; starts_at: string; ends_at: string | null; location_name: string; location_address: string; price_czk: number; visibility: string };
};

/** Podklady k akci: text pro Facebook Events (EVT-053) a prezenční listina (EVT-027). */
export default function EventExport({ event }: Props) {
  const dict = useDictionary();
  const lang = useLang();
  const t = dict.admin.eventExport;
  const { showToast } = useToast();
  const [visible, setVisible] = useState(false);
  const isPublic = event.visibility === 'public';
  const url = typeof window === 'undefined' ? '' : `${window.location.origin}/${lang}/akce/${event.slug}`;
  const fb = visible ? facebookEventText(event, lang, url) : null;

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      showToast(t.copied, 'success');
    } catch {
      showToast(t.copyFailed, 'error');
    }
  };

  const row = (label: string, value: string) => (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-black uppercase tracking-[0.12em] text-stone-600 dark:text-stone-300">{label}</span>
        <button type="button" className={smallButtonClass} onClick={() => void copy(value)}>
          <Copy size={14} aria-hidden="true" />
          {t.copy}
        </button>
      </div>
      <pre className="whitespace-pre-wrap rounded-xl border-2 border-black bg-stone-50 p-3 text-sm text-black dark:border-white dark:bg-stone-950 dark:text-white">{value}</pre>
    </div>
  );

  return (
    <EditorCard title={t.title} hint={t.hint}>
      <div className="flex flex-wrap gap-2">
        <a href={`/${lang}/admin/prezencni-listina/${event.id}`} target="_blank" rel="noopener noreferrer" className={smallButtonClass}>
          <Printer size={14} aria-hidden="true" />
          {t.attendance}
        </a>
        {isPublic ? (
          <button type="button" className={smallButtonClass} onClick={() => setVisible((v) => !v)} aria-expanded={visible}>
            {t.facebook}
          </button>
        ) : null}
      </div>
      {!isPublic ? <p className="text-xs font-medium text-stone-600 dark:text-stone-300">{t.facebookPublicOnly}</p> : null}
      {fb ? (
        <div className="space-y-4">
          {row(t.fbName, fb.name)}
          {row(t.fbWhen, fb.when)}
          {fb.place ? row(t.fbPlace, fb.place) : null}
          {row(t.fbDescription, fb.description)}
          <a href="https://www.facebook.com/events/create/" target="_blank" rel="noopener noreferrer" className={smallButtonClass}>
            <ExternalLink size={14} aria-hidden="true" />
            {t.fbOpen}
          </a>
        </div>
      ) : null}
    </EditorCard>
  );
}
