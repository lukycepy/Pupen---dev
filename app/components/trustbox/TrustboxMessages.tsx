'use client';

import React from 'react';
import { ImageIcon } from 'lucide-react';
import { smallButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { fmt } from '@/lib/format';
import type { TrustboxInfoField, TrustboxMessage } from '@/lib/trustbox';

/**
 * Vlákno schránky důvěry (sdílí ho oznamovatel i řešitel). Obrázky se načítají až na kliknutí
 * přes `loadImage` (oznamovatel: POST s kódem, řešitel: GET s tokenem) a zobrazí se jako blob URL.
 */
export default function TrustboxMessages({ messages, viewer, loadImage }: { messages: TrustboxMessage[]; viewer: 'reporter' | 'staff'; loadImage: (messageId: string, index: number) => Promise<Blob> }) {
  const dict = useDictionary();
  const lang = useLang();
  const t = dict.trustboxPage;
  const fieldLabel = (f: TrustboxInfoField) => t.infoFields[f];
  return (
    <ol className="space-y-3">
      {messages.map((m) => {
        const mine = m.author === viewer;
        return (
          <li key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
            <div
              className={`max-w-[90%] space-y-2 rounded-2xl border-2 p-4 ${
                mine ? 'border-green-600 bg-green-50 dark:border-green-500 dark:bg-green-950' : 'border-black bg-white dark:border-white dark:bg-black'
              }`}
            >
              <p className="text-[10px] font-black uppercase tracking-[0.14em] text-stone-500 dark:text-stone-400">
                {m.author === 'reporter' ? (viewer === 'reporter' ? t.you : t.reporter) : viewer === 'staff' ? t.you : t.staff} ·{' '}
                {new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'cs-CZ', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Prague' }).format(new Date(m.created_at))}
              </p>
              {m.kind === 'info_request' ? <p className="text-xs font-black uppercase tracking-[0.1em] text-amber-700 dark:text-amber-400">{t.infoRequestTitle}</p> : null}
              {m.kind === 'info_response' ? <p className="text-xs font-black uppercase tracking-[0.1em] text-green-700 dark:text-green-400">{t.infoResponseTitle}</p> : null}
              {m.body.text ? <p className="whitespace-pre-line break-words text-sm font-medium text-black dark:text-white">{m.body.text}</p> : null}
              {m.kind === 'info_request' && m.body.fields?.length ? (
                <ul className="list-disc pl-5 text-sm font-medium text-black dark:text-white">
                  {m.body.fields.map((f) => (
                    <li key={f}>{fieldLabel(f)}</li>
                  ))}
                </ul>
              ) : null}
              {m.kind === 'info_response' && m.body.answers ? (
                <dl className="space-y-1 text-sm">
                  {Object.entries(m.body.answers).map(([f, v]) => (
                    <div key={f}>
                      <dt className="text-[10px] font-black uppercase tracking-[0.12em] text-stone-500 dark:text-stone-400">{fieldLabel(f as TrustboxInfoField)}</dt>
                      <dd className="whitespace-pre-line break-words font-medium text-black dark:text-white">{v}</dd>
                    </div>
                  ))}
                </dl>
              ) : null}
              {m.images ? <Images messageId={m.id} count={m.images} loadImage={loadImage} /> : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function Images({ messageId, count, loadImage }: { messageId: string; count: number; loadImage: (messageId: string, index: number) => Promise<Blob> }) {
  const t = useDictionary().trustboxPage;
  const [urls, setUrls] = React.useState<Record<number, string>>({});
  const created = React.useRef<string[]>([]);
  // Uvolnění blob URL až při odchodu ze stránky (dešifrovaná data nezůstávají v paměti déle, než je potřeba).
  React.useEffect(() => () => created.current.forEach((u) => URL.revokeObjectURL(u)), []);
  return (
    <div className="flex flex-wrap gap-2">
      {Array.from({ length: count }, (_, i) =>
        urls[i] ? (
          // eslint-disable-next-line @next/next/no-img-element -- dešifrovaný blob, ne veřejná URL
          <img key={i} src={urls[i]} alt={fmt(t.imageAlt, { index: i + 1 })} className="max-h-64 rounded-xl border-2 border-black dark:border-white" />
        ) : (
          <button
            key={i}
            type="button"
            className={smallButtonClass}
            onClick={() =>
              void loadImage(messageId, i)
                .then((blob) => {
                  const url = URL.createObjectURL(blob);
                  created.current.push(url);
                  setUrls((u) => ({ ...u, [i]: url }));
                })
                .catch(() => undefined)
            }
          >
            <ImageIcon size={14} aria-hidden="true" />
            {fmt(t.imageAlt, { index: i + 1 })}
          </button>
        ),
      )}
    </div>
  );
}
