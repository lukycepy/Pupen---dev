'use client';

import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Accessibility, RotateCcw, Type, Wind, X } from 'lucide-react';
import { useDictionary } from '@/app/context/DictionaryContext';
import {
  DEFAULT_A11Y_PREFS,
  FONT_SCALES,
  isMotionReduced,
  readA11yPrefs,
  subscribeA11yPrefs,
  systemPrefersReducedMotion,
  writeA11yPrefs,
  type A11yPrefs,
  type FontScale,
} from '@/lib/ui/reduced-motion';
import ContrastToggle, { A11ySwitch } from './ContrastToggle';

/**
 * Plovoucí přístupnostní panel dostupný z každé stránky: velikost písma, vysoký kontrast,
 * omezení animací a písmo pro dyslektiky. Ovladatelný klávesnicí (Esc zavře, fokus se vrací na tlačítko).
 */
export default function AccessibilityPanel({ lang }: { lang: 'cs' | 'en' }) {
  const t = useDictionary().accessibilityPanel;
  const pathname = usePathname() || '';
  const [open, setOpen] = useState(false);
  const [prefs, setPrefs] = useState<A11yPrefs>(DEFAULT_A11Y_PREFS);
  const [systemReduce, setSystemReduce] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();

  useEffect(() => {
    setPrefs(readA11yPrefs());
    setSystemReduce(systemPrefersReducedMotion());
    return subscribeA11yPrefs((p) => {
      setPrefs(p);
      setSystemReduce(systemPrefersReducedMotion());
    });
  }, []);

  const update = useCallback((patch: Partial<A11yPrefs>) => setPrefs(writeA11yPrefs({ ...prefs, ...patch })), [prefs]);
  const close = useCallback(() => {
    setOpen(false);
    triggerRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!open) return;
    panelRef.current?.querySelector<HTMLElement>('button, a')?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    const onDown = (e: MouseEvent) => {
      const el = e.target as Node;
      if (!panelRef.current?.contains(el) && !triggerRef.current?.contains(el)) setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDown);
    };
  }, [open, close]);

  const reduced = isMotionReduced(prefs, systemReduce);
  const fontLabel: Record<FontScale, string> = { 100: t.fontNormal, 112: t.fontLarger, 125: t.fontLargest };
  // V adminu a členské sekci je vlevo dole navigace, proto tam tlačítko sedí vpravo.
  const right = /^\/(cs|en)\/(admin|clen)(\/|$)/.test(pathname);
  const side = right ? 'right-4 sm:right-6' : 'left-4 sm:left-6';
  const isDefault = JSON.stringify(prefs) === JSON.stringify(DEFAULT_A11Y_PREFS);

  return (
    <div data-a11y-panel className={`fixed bottom-[max(1rem,env(safe-area-inset-bottom))] sm:bottom-6 ${side} z-[9990] print:hidden`}>
      {open ? (
        <div ref={panelRef} role="dialog" aria-modal="false" aria-labelledby={titleId}
          className={`absolute bottom-16 ${right ? 'right-0' : 'left-0'} w-[min(22rem,calc(100vw-2rem))] space-y-5 rounded-3xl border-2 border-stone-900 bg-white p-5 shadow-2xl dark:border-white dark:bg-stone-950`}>
          <div className="flex items-center justify-between gap-2">
            <h2 id={titleId} className="text-base font-black uppercase tracking-widest text-stone-900 dark:text-white">{t.title}</h2>
            <button type="button" onClick={close} aria-label={t.close} className="rounded-xl p-2 text-stone-700 hover:bg-stone-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-green-600 dark:text-stone-200 dark:hover:bg-stone-800"><X size={18} aria-hidden="true" /></button>
          </div>

          <fieldset className="space-y-2">
            <legend className="flex items-center gap-2 text-sm font-black text-stone-900 dark:text-white"><Type size={16} aria-hidden="true" /> {t.fontSize}</legend>
            <div className="grid grid-cols-3 gap-2">
              {FONT_SCALES.map((s) => (
                <button key={s} type="button" aria-pressed={prefs.fontScale === s} onClick={() => update({ fontScale: s })}
                  className={`rounded-xl border-2 px-2 py-2 text-xs font-black focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-600 ${prefs.fontScale === s ? 'border-green-700 bg-green-600 text-white' : 'border-stone-300 bg-white text-stone-800 hover:bg-stone-50 dark:border-stone-600 dark:bg-stone-900 dark:text-stone-100'}`}>
                  <span className="block" style={{ fontSize: `${s / 100}rem` }} aria-hidden="true">A</span>
                  {fontLabel[s]} <span className="sr-only">({s} %)</span>
                </button>
              ))}
            </div>
          </fieldset>

          <ContrastToggle checked={prefs.highContrast} onChange={(v) => update({ highContrast: v })} label={t.contrast} hint={t.contrastHint} />
          <A11ySwitch id="a11y-motion" icon={<Wind size={16} aria-hidden="true" />} checked={reduced}
            onChange={(v) => update({ motion: v ? 'reduce' : systemReduce ? 'allow' : 'system' })}
            label={t.motion} hint={systemReduce && prefs.motion === 'system' ? t.motionSystem : t.motionHint} />
          <A11ySwitch id="a11y-dyslexic" icon={<Type size={16} aria-hidden="true" />} checked={prefs.dyslexicFont} onChange={(v) => update({ dyslexicFont: v })} label={t.dyslexic} hint={t.dyslexicHint} />

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-stone-200 pt-4 dark:border-stone-700">
            <Link href={`/${lang}/pristupnost`} onClick={() => setOpen(false)} className="text-sm font-black text-green-700 underline underline-offset-4 dark:text-green-400">{t.statement}</Link>
            <button type="button" disabled={isDefault} onClick={() => update({ ...DEFAULT_A11Y_PREFS })}
              className="inline-flex items-center gap-1 rounded-xl border-2 border-stone-300 px-3 py-2 text-xs font-black text-stone-800 hover:bg-stone-50 disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-green-600 dark:border-stone-600 dark:text-stone-100 dark:hover:bg-stone-800">
              <RotateCcw size={14} aria-hidden="true" /> {t.reset}
            </button>
          </div>
        </div>
      ) : null}
      <button ref={triggerRef} type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="dialog" aria-label={t.open} title={t.open}
        className="flex h-12 w-12 items-center justify-center rounded-full border-2 border-white bg-stone-900 text-white shadow-xl hover:bg-green-700 focus-visible:outline focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-green-500 dark:border-stone-900 dark:bg-white dark:text-stone-900">
        <Accessibility size={22} aria-hidden="true" />
      </button>
    </div>
  );
}
