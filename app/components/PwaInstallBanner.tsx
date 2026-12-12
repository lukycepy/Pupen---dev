'use client';

import React, { useEffect, useState } from 'react';
import { Download, X } from 'lucide-react';
import { useDictionary } from '@/app/context/DictionaryContext';

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
};

const DISMISS_KEY = 'pupen_pwa_install_dismissed_v1';

/**
 * Nabídka instalace PWA. Zobrazí se jen když prohlížeč podporuje instalaci (beforeinstallprompt),
 * aplikace ještě není nainstalovaná a uživatel nabídku dříve nezavřel.
 */
export default function PwaInstallBanner({ className = '', variant = 'card' }: { className?: string; variant?: 'card' | 'inline' }) {
  const dict = useDictionary() as unknown as { pwaInstall: Record<string, string> };
  const t = dict.pwaInstall;
  const [evt, setEvt] = useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    try {
      if (window.localStorage.getItem(DISMISS_KEY)) return;
    } catch {}
    if (window.matchMedia?.('(display-mode: standalone)').matches) return;
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setEvt(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => setEvt(null);
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  if (!evt) return null;

  const dismiss = () => {
    try {
      window.localStorage.setItem(DISMISS_KEY, new Date().toISOString());
    } catch {}
    setEvt(null);
  };

  const install = async () => {
    try {
      await evt.prompt();
      const choice = await evt.userChoice;
      if (choice.outcome === 'accepted') setEvt(null);
      else dismiss();
    } catch {
      dismiss();
    }
  };

  if (variant === 'inline') {
    return (
      <button
        type="button"
        onClick={install}
        className={`inline-flex items-center gap-2 rounded-xl border-2 border-white px-3 py-2 text-xs font-black uppercase tracking-widest text-white hover:bg-white hover:text-black transition ${className}`}
      >
        <Download size={14} /> {t.install}
      </button>
    );
  }

  return (
    <div
      role="region"
      aria-label={t.title}
      className={`flex items-start gap-4 rounded-[1.5rem] border-2 border-green-600 bg-green-50 p-4 dark:border-green-500 dark:bg-green-950/40 ${className}`}
    >
      <img src="/logo.png" alt="" width={40} height={43} className="h-10 w-auto shrink-0" />
      <div className="min-w-0 flex-grow">
        <div className="font-black text-black dark:text-white">{t.title}</div>
        <p className="text-sm text-stone-700 dark:text-stone-300">{t.text}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" onClick={install} className="inline-flex items-center gap-2 rounded-xl bg-green-600 px-4 py-2 text-xs font-black uppercase tracking-widest text-white hover:bg-green-500">
            <Download size={14} /> {t.install}
          </button>
          <button type="button" onClick={dismiss} className="rounded-xl px-3 py-2 text-xs font-bold text-stone-600 hover:underline dark:text-stone-300">
            {t.dismiss}
          </button>
        </div>
      </div>
      <button type="button" onClick={dismiss} aria-label={t.dismiss} className="shrink-0 text-stone-500 hover:text-black dark:hover:text-white">
        <X size={16} />
      </button>
    </div>
  );
}
