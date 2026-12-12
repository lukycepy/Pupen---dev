'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Maximize2, ThumbsUp } from 'lucide-react';
import { useDictionary } from '@/app/context/DictionaryContext';
import { useQuestions } from '../useQuestions';

export default function QuestionsProjector({ eventId, lang, title }: { eventId: string; lang: 'cs' | 'en'; title: string }) {
  const t = useDictionary().audienceQuestions;
  const { data } = useQuestions(eventId, 4000);
  const [qr, setQr] = useState('');
  const [url, setUrl] = useState('');
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    const u = `${window.location.origin}/${lang}/akce/${eventId}/dotazy`;
    setUrl(u);
    import('qrcode').then(({ default: QR }) => QR.toDataURL(u, { margin: 1, width: 320 })).then((d) => alive && setQr(d)).catch(() => {});
    return () => { alive = false; };
  }, [eventId, lang]);

  const fullscreen = () => {
    const el = root.current;
    if (!el) return;
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else el.requestFullscreen?.().catch(() => {});
  };
  const current = data?.projector || null;
  const next = (data?.questions || []).filter((q) => q.status === 'approved' && q.id !== current?.id).slice(0, 3);

  return (
    <div ref={root} className="fixed inset-0 z-[10000] flex flex-col bg-black p-8 text-white md:p-14">
      <div className="flex items-start justify-between gap-6">
        <div>
          <p className="text-sm font-black uppercase tracking-[0.3em] text-green-400">{t.title}</p>
          <p className="text-2xl font-black md:text-3xl">{title}</p>
        </div>
        <button type="button" onClick={fullscreen} className="rounded-xl border-2 border-white px-4 py-2 text-xs font-black uppercase tracking-widest focus-visible:outline focus-visible:outline-4 focus-visible:outline-green-400" aria-label={t.fullscreen}>
          <Maximize2 size={16} aria-hidden="true" className="inline" /> {t.fullscreen}
        </button>
      </div>
      <div className="flex flex-1 items-center gap-10">
        <div className="flex-1" aria-live="polite">
          {current ? (
            <>
              <p className="text-4xl font-black leading-tight md:text-6xl lg:text-7xl break-words">{current.question_text}</p>
              <p className="mt-6 text-xl font-bold text-stone-300 md:text-2xl">
                {current.author_name || t.anonymous} · <ThumbsUp size={22} className="inline" aria-hidden="true" /> {current.upvotes}
              </p>
            </>
          ) : (
            <p className="text-4xl font-black text-stone-400 md:text-5xl">{data && !data.enabled ? t.disabled : t.projectorWaiting}</p>
          )}
          {next.length ? (
            <ul className="mt-10 space-y-2 text-lg font-bold text-stone-400 md:text-xl">
              {next.map((q) => <li key={q.id} className="truncate">▲ {q.upvotes} · {q.question_text}</li>)}
            </ul>
          ) : null}
        </div>
        <div className="hidden shrink-0 text-center md:block">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {qr ? <img src={qr} alt={t.projectorScan} className="h-56 w-56 rounded-2xl bg-white p-3 lg:h-72 lg:w-72" /> : null}
          <p className="mt-3 text-sm font-black uppercase tracking-widest">{t.projectorScan}</p>
          <p className="mt-1 max-w-72 break-all text-xs text-stone-400">{url}</p>
        </div>
      </div>
    </div>
  );
}
