'use client';

import React, { useState, useSyncExternalStore } from 'react';
import { Check, Copy, MessageCircle, Printer, QrCode, Send, Share2 } from 'lucide-react';
import { useDictionary } from '@/app/context/DictionaryContext';

const noopSubscribe = () => () => undefined;

const buttonClass =
  'inline-flex items-center gap-2 rounded-xl border-2 border-black bg-white px-3 py-2 text-[11px] font-black uppercase tracking-[0.1em] text-black transition hover:border-green-600 hover:text-green-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500 dark:border-white dark:bg-black dark:text-white dark:hover:border-green-500 dark:hover:text-green-400';

/**
 * Sdílení jedním klikem (WEB-032): systémové sdílení (mobil), kopírování odkazu, WhatsApp, Messenger (jen mobil,
 * používá aplikační odkaz bez SDK třetí strany), QR kód a tisk (WEB-033). Žádné skripty ani pixely třetích stran.
 * `url` je absolutní adresa veřejné stránky, `qr` hotový data URL QR kódu z serveru.
 */
export default function ShareBar({ url, title, qr }: { url: string; title: string; qr: string }) {
  const t = useDictionary().common.share;
  const [copied, setCopied] = useState(false);
  const canNativeShare = useSyncExternalStore(noopSubscribe, () => typeof navigator !== 'undefined' && typeof navigator.share === 'function', () => false);
  const isMobile = useSyncExternalStore(noopSubscribe, () => /Android|iPhone|iPad|iPod/i.test(navigator.userAgent), () => false);
  const encoded = encodeURIComponent(url);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt(t.copyManual, url);
    }
  };

  return (
    <div className="space-y-3 print:hidden">
      <p className="text-[11px] font-black uppercase tracking-[0.14em] text-stone-500 dark:text-stone-400">{t.title}</p>
      <div className="flex flex-wrap gap-2">
        {canNativeShare ? (
          <button type="button" className={buttonClass} onClick={() => void navigator.share({ title, url }).catch(() => undefined)}>
            <Share2 size={14} aria-hidden="true" />
            {t.native}
          </button>
        ) : null}
        <button type="button" className={buttonClass} onClick={() => void copy()}>
          {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
          <span aria-live="polite">{copied ? t.copied : t.copy}</span>
        </button>
        <a className={buttonClass} href={`https://wa.me/?text=${encodeURIComponent(`${title} ${url}`)}`} target="_blank" rel="noopener noreferrer">
          <MessageCircle size={14} aria-hidden="true" />
          WhatsApp
          <span className="sr-only">{t.opensNew}</span>
        </a>
        {isMobile ? (
          <a className={buttonClass} href={`fb-messenger://share/?link=${encoded}`}>
            <Send size={14} aria-hidden="true" />
            Messenger
          </a>
        ) : null}
        <button type="button" className={buttonClass} onClick={() => window.print()}>
          <Printer size={14} aria-hidden="true" />
          {t.print}
        </button>
      </div>
      <details className="group w-fit">
        <summary className={`${buttonClass} cursor-pointer list-none`}>
          <QrCode size={14} aria-hidden="true" />
          {t.qr}
        </summary>
        {/* eslint-disable-next-line @next/next/no-img-element -- QR jako data URL z serveru */}
        <img src={qr} alt={t.qrAlt} width={200} height={200} className="mt-3 rounded-xl border-2 border-black bg-white p-2 dark:border-white" />
      </details>
    </div>
  );
}
