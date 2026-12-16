'use client';

import React, { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { MessageSquare } from 'lucide-react';
import { useVisibleModules } from '@/app/components/site/useVisibleModules';
import Notice from '@/app/components/ui/Notice';
import { inputClass, labelClass, primaryButtonClass, smallButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary } from '@/app/context/DictionaryContext';
import { trackablePath } from '@/lib/analytics';
import type { SiteModule } from '@/lib/content';
import { enableTracking, track } from '@/lib/track-client';

/** Service worker (PWA), anonymní měření a tlačítko zpětné vazby. Běží jen se zapnutým modulem (ověřuje se v prohlížeči). */
export default function AppShell() {
  return useVisibleModules().has('analytics' as SiteModule) ? <ActiveShell /> : null;
}

function ActiveShell() {
  const t = useDictionary().analyticsPage.feedback;
  const pathname = usePathname() ?? '';
  const [open, setOpen] = useState(false);
  const [rating, setRating] = useState(0);
  const [body, setBody] = useState('');
  const [state, setState] = useState<'idle' | 'done' | 'error'>('idle');

  useEffect(() => {
    enableTracking(true);
    if (process.env.NODE_ENV === 'production' && 'serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
    // Core Web Vitals (DEV-009): LCP, CLS a INP z API prohlížeče; pošlou se jednou při odchodu.
    let lcp = 0;
    let cls = 0;
    let inp = 0;
    const observers: PerformanceObserver[] = [];
    const observe = (type: string, onEntry: (e: PerformanceEntry & { value?: number; hadRecentInput?: boolean; interactionId?: number }) => void) => {
      try {
        const o = new PerformanceObserver((list) => list.getEntries().forEach(onEntry));
        o.observe({ type, buffered: true, ...(type === 'event' ? { durationThreshold: 40 } : {}) } as PerformanceObserverInit);
        observers.push(o);
      } catch {
        /* prohlížeč metriku nepodporuje */
      }
    };
    observe('largest-contentful-paint', (e) => (lcp = e.startTime));
    observe('layout-shift', (e) => (cls += e.hadRecentInput ? 0 : (e.value ?? 0)));
    observe('event', (e) => (inp = e.interactionId ? Math.max(inp, e.duration) : inp));
    let sent = false;
    const flush = () => {
      if (sent || document.visibilityState !== 'hidden') return;
      sent = true;
      if (lcp) track('lcp', Math.round(lcp));
      track('cls', Math.round(cls * 1000) / 1000);
      if (inp) track('inp', Math.round(inp));
    };
    document.addEventListener('visibilitychange', flush);
    return () => {
      observers.forEach((o) => o.disconnect());
      document.removeEventListener('visibilitychange', flush);
      enableTracking(false);
    };
  }, []);

  useEffect(() => {
    if (trackablePath(pathname)) track('view');
  }, [pathname]);

  if (!trackablePath(pathname)) return null;
  const send = async () => {
    const res = await fetch('/api/feedback/web', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rating, body, path: pathname }) }).catch(() => null);
    setState(res?.ok ? 'done' : 'error');
  };
  return (
    <div className="fixed bottom-4 left-4 z-30 max-w-xs print:hidden">
      {open ? (
        <div role="dialog" aria-label={t.title} className="mb-2 space-y-3 rounded-2xl border-2 border-black bg-white p-4 text-black dark:border-white dark:bg-black dark:text-white">
          {state === 'done' ? (
            <Notice tone="success">{t.thanks}</Notice>
          ) : (
            <>
              <p className="font-extrabold">{t.title}</p>
              <div className="flex gap-1">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button key={n} type="button" aria-pressed={rating === n} className={`${smallButtonClass} ${rating === n ? 'ring-2 ring-green-500' : ''}`} onClick={() => setRating(n)}>{n}</button>
                ))}
              </div>
              <label className={labelClass}>{t.note}<textarea value={body} maxLength={1000} onChange={(e) => setBody(e.target.value)} className={inputClass} /></label>
              {state === 'error' ? <Notice tone="error">{t.error}</Notice> : null}
              <button type="button" className={primaryButtonClass} disabled={!rating} onClick={() => void send()}>{t.send}</button>
            </>
          )}
        </div>
      ) : null}
      <button type="button" aria-expanded={open} aria-label={t.button} title={t.button} className="rounded-full border-2 border-black bg-white p-3 text-black focus-visible:ring-2 focus-visible:ring-green-500 dark:border-white dark:bg-black dark:text-white" onClick={() => setOpen(!open)}>
        <MessageSquare size={18} aria-hidden="true" />
      </button>
    </div>
  );
}
