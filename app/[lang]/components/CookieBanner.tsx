'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { X, Cookie, ShieldCheck, ArrowRight } from 'lucide-react';
import { usePathname } from 'next/navigation';
import Portal from '@/app/components/ui/Portal';
import { OPEN_COOKIE_SETTINGS_EVENT, readCookiePreferences, writeCookiePreferences } from '@/lib/client-preferences';

export default function CookieBanner({ lang, dict }: { lang: string, dict: any }) {
  const pathname = usePathname();
  const [isVisible, setIsVisible] = useState(false);
  const [customize, setCustomize] = useState(false);
  const [prefs, setPrefs] = useState({ preferences: false, analytics: false });
  const hide = pathname?.includes('/admin') || pathname?.includes('/clen');
  const c = (dict?.cookieSettings || {}) as Record<string, string>;

  useEffect(() => {
    const open = () => {
      const current = readCookiePreferences();
      setPrefs({ preferences: !!current?.preferences, analytics: !!current?.analytics });
      setCustomize(true);
      setIsVisible(true);
    };
    window.addEventListener(OPEN_COOKIE_SETTINGS_EVENT, open);
    return () => window.removeEventListener(OPEN_COOKIE_SETTINGS_EVENT, open);
  }, []);

  useEffect(() => {
    if (hide) return;
    if (!readCookiePreferences()) {
      const timer = setTimeout(() => setIsVisible(true), 2000);
      return () => clearTimeout(timer);
    }
  }, [hide]);

  const save = (next: { preferences: boolean; analytics: boolean }) => {
    writeCookiePreferences(next);
    setIsVisible(false);
    setCustomize(false);
  };
  const handleAccept = () => save({ preferences: true, analytics: true });
  const handleDecline = () => save({ preferences: false, analytics: false });

  const Toggle = ({ on, disabled, onChange, label }: { on: boolean; disabled?: boolean; onChange?: () => void; label: string }) => (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={onChange}
      className={`relative h-6 w-11 shrink-0 rounded-full transition ${on ? 'bg-green-600' : 'bg-stone-300'} ${disabled ? 'opacity-60' : ''}`}
    >
      <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all ${on ? 'left-[22px]' : 'left-0.5'}`} />
    </button>
  );

  if ((hide && !customize) || !isVisible) return null;

  return (
    <Portal>
      <div className="fixed bottom-[max(0.75rem,env(safe-area-inset-bottom))] left-3 right-3 sm:bottom-6 sm:left-6 sm:right-6 md:left-auto md:right-8 md:w-[420px] z-[9999] animate-in slide-in-from-bottom-10 duration-700">
        <div className="bg-white border border-stone-100 shadow-2xl rounded-[2rem] sm:rounded-[2.5rem] p-5 sm:p-8 relative overflow-hidden max-h-[70dvh] overflow-y-auto">
        {/* Pozadí efekt */}
        <div className="absolute -top-10 -right-10 w-32 h-32 bg-green-50 rounded-full blur-3xl opacity-50" />
        
        <div className="relative">
          <div className="flex items-center gap-4 mb-4 sm:mb-6 pr-8">
            <div className="bg-green-100 p-3 rounded-2xl text-green-600">
              <Cookie size={28} />
            </div>
            <div>
              <h3 className="font-black text-stone-900 tracking-tight leading-none mb-1">
                {dict.cookies?.title || 'Cookie sušenky'}
              </h3>
              <p className="text-[10px] font-black uppercase tracking-widest text-stone-500">
                {dict.cookies?.subtitle || 'Pomozte nám růst'}
              </p>
            </div>
          </div>

          <p className="text-sm text-stone-600 leading-relaxed font-medium mb-5 sm:mb-8">
            {dict.cookies?.description || 'Používáme cookies, abychom zajistili nejlepší zážitek z našeho webu a pochopili, co vás nejvíce zajímá.'}
          </p>

          {customize ? (
            <div className="mb-5 space-y-3">
              {[
                { key: 'necessary', on: true, disabled: true, title: c.necessaryTitle, desc: c.necessaryDesc },
                { key: 'preferences', on: prefs.preferences, title: c.preferencesTitle, desc: c.preferencesDesc },
                { key: 'analytics', on: prefs.analytics, title: c.analyticsTitle, desc: c.analyticsDesc },
              ].map((row) => (
                <div key={row.key} className="flex items-start justify-between gap-4 rounded-2xl bg-stone-50 p-3">
                  <div>
                    <div className="text-sm font-black text-stone-900">{row.title}</div>
                    <div className="text-xs text-stone-500">{row.desc}</div>
                  </div>
                  <Toggle
                    on={row.on}
                    disabled={row.disabled}
                    label={row.title || row.key}
                    onChange={row.disabled ? undefined : () => setPrefs((p) => ({ ...p, [row.key]: !p[row.key as 'preferences' | 'analytics'] }))}
                  />
                </div>
              ))}
              <button
                type="button"
                onClick={() => save(prefs)}
                className="touch-manipulation w-full bg-stone-900 text-white py-3 rounded-xl font-black uppercase tracking-widest text-[11px] hover:bg-black transition"
              >
                {c.save}
              </button>
              <p className="text-[11px] text-stone-500">
                <Link href={`/${lang}/ochrana-soukromi`} className="underline hover:text-green-600" onClick={() => setIsVisible(false)}>{c.privacyLink}</Link>
              </p>
            </div>
          ) : null}

          <div className="flex flex-col gap-3">
            <button 
              onClick={handleAccept}
              className="touch-manipulation w-full bg-green-600 text-white py-4 rounded-2xl font-black uppercase tracking-widest text-[11px] hover:bg-green-700 transition-all shadow-xl shadow-green-600/20 flex items-center justify-center gap-2 group"
            >
              {dict.cookies?.acceptAll || 'Přijmout vše'}
              <ArrowRight size={14} className="group-hover:translate-x-1 transition-transform" />
            </button>
            <div className="flex gap-2">
              <button 
                onClick={handleDecline}
                className="touch-manipulation flex-1 bg-stone-50 text-stone-500 py-3 rounded-xl font-bold text-xs hover:bg-stone-100 transition"
              >
                {dict.cookies?.necessaryOnly || 'Jen nutné'}
              </button>
              <button
                type="button"
                onClick={() => setCustomize((v) => !v)}
                aria-expanded={customize}
                className="touch-manipulation flex-1 bg-white border border-stone-100 text-stone-500 py-3 rounded-xl font-bold text-xs hover:text-green-600 hover:border-green-100 transition flex items-center justify-center gap-1.5"
              >
                <ShieldCheck size={14} />
                {c.customize || dict.cookies?.details || 'Nastavit'}
              </button>
            </div>
          </div>
        </div>

        <button 
          onClick={() => { setIsVisible(false); setCustomize(false); }}
          aria-label={lang === 'en' ? 'Close' : 'Zavřít'}
          className="touch-manipulation absolute top-3 right-3 sm:top-6 sm:right-6 p-3 text-stone-300 hover:text-stone-900 transition-colors"
        >
          <X size={20} />
        </button>
        </div>
      </div>
    </Portal>
  );
}
