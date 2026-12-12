'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { HelpCircle, Sparkles, X } from 'lucide-react';
import { useDictionary } from '@/app/context/DictionaryContext';
import { supabase } from '@/lib/supabase';
import PiTab, { authHeaders } from './PiTab';
import HelpTab from './HelpTab';

type Tab = 'pi' | 'help';

/**
 * Jediný plovoucí prvek v pravém dolním rohu: panel se záložkami Pupen Inteligence a Rychlá pomoc.
 * PI se nabízí jen se zapnutým a dostupným modulem `ai_assistant`. V adminu a členské sekci
 * se prvek zobrazí jen kvůli PI a sedí nad tlačítkem přístupnosti.
 */
export default function SupportWidget({ lang }: { lang: 'cs' | 'en' }) {
  const dict = useDictionary();
  const t = dict.helpWidget;
  const pathname = usePathname() || '';
  const [piEnabled, setPiEnabled] = useState(false);
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<Tab | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let alive = true;
    const check = () =>
      authHeaders()
        .then((headers) => fetch('/api/pi/status', { headers, cache: 'no-store' }))
        .then((r) => r.json())
        .then((j) => alive && setPiEnabled(j?.enabled === true))
        .catch(() => {});
    check();
    // Modul může být jen pro členy – po přihlášení / odhlášení stav ověříme znovu.
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT') setTimeout(check, 0);
    });
    return () => {
      alive = false;
      data.subscription.unsubscribe();
    };
  }, []);

  const close = useCallback(() => {
    setOpen(false);
    triggerRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, close]);

  const isAppSection = /^\/(cs|en)\/(admin|clen)(\/|$)/.test(pathname);
  if (isAppSection && !piEnabled) return null;

  const tab: Tab = piEnabled ? (picked ?? 'pi') : 'help';
  const position = isAppSection ? 'bottom-20 sm:bottom-24' : 'bottom-[max(1rem,env(safe-area-inset-bottom))] sm:bottom-6';
  const tabClass = (active: boolean) =>
    `flex-1 rounded-xl px-3 py-2 text-xs font-black transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-green-600 ${
      active ? 'bg-green-700 text-white' : 'text-stone-600 hover:bg-stone-100 dark:text-stone-300 dark:hover:bg-stone-800'
    }`;

  return (
    <div className={`pointer-events-none fixed right-4 sm:right-6 ${position} z-[100] flex flex-col items-end print:hidden`}>
      {/* Panel zůstává v DOM, aby zavření nesmazalo rozepsanou konverzaci. */}
      <div
        id="support-widget-panel"
        role="dialog"
        aria-label={piEnabled ? dict.pi.title : t.title}
        hidden={!open}
        className="pointer-events-auto mb-3 flex h-[min(34rem,calc(100dvh-11rem))] w-[min(23.75rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-3xl border border-stone-200 bg-white shadow-2xl dark:border-stone-700 dark:bg-stone-900"
      >
        <header className="flex items-center gap-2 border-b border-stone-100 p-2 dark:border-stone-800">
          {piEnabled ? (
            <div role="tablist" className="flex flex-1 gap-1">
              <button type="button" role="tab" aria-selected={tab === 'pi'} onClick={() => setPicked('pi')} className={tabClass(tab === 'pi')}>
                {t.tabPi}
              </button>
              <button type="button" role="tab" aria-selected={tab === 'help'} onClick={() => setPicked('help')} className={tabClass(tab === 'help')}>
                {t.tabHelp}
              </button>
            </div>
          ) : (
            <h2 className="flex-1 px-2 text-sm font-black text-stone-900 dark:text-white">{t.title}</h2>
          )}
          <button type="button" onClick={close} aria-label={t.close} className="rounded-xl p-2 text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800">
            <X size={16} aria-hidden="true" />
          </button>
        </header>
        {piEnabled ? <PiTab lang={lang} hidden={tab !== 'pi'} /> : null}
        <HelpTab lang={lang} hidden={tab !== 'help'} active={open && tab === 'help'} />
      </div>

      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={open ? t.close : piEnabled ? t.openWithPi : t.open}
        title={open ? t.close : piEnabled ? t.openWithPi : t.open}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-controls="support-widget-panel"
        className="pointer-events-auto flex h-12 w-12 touch-manipulation items-center justify-center rounded-full bg-green-700 text-white shadow-xl transition hover:bg-green-600 focus-visible:outline focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-green-500"
      >
        {open ? <X size={22} aria-hidden="true" /> : piEnabled ? <Sparkles size={22} aria-hidden="true" /> : <HelpCircle size={24} aria-hidden="true" />}
      </button>
    </div>
  );
}
