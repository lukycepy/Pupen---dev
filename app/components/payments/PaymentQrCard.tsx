'use client';

import React, { useEffect, useState } from 'react';
import { QrCode } from 'lucide-react';
import CopyButton from '@/app/components/CopyButton';
import { buildPaymentQrPath } from '@/lib/payments/spd';

type PaymentInfo = {
  configured: boolean;
  bankAccount: string | null;
  iban: string | null;
  recipientName: string;
};

let infoPromise: Promise<PaymentInfo | null> | null = null;

/** Veřejné platební údaje spolku – jednou na stránku (sdílený promise). */
export function loadPaymentInfo(): Promise<PaymentInfo | null> {
  if (!infoPromise) {
    infoPromise = fetch('/api/payments/info')
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => (j && j.ok ? (j as PaymentInfo) : null))
      .catch(() => {
        infoPromise = null;
        return null;
      });
  }
  return infoPromise;
}

export type PaymentQrCardProps = {
  lang: string;
  amount?: number | null;
  vs?: string | null;
  message?: string | null;
  title?: string;
  note?: string;
  dueDate?: string | null;
  size?: number;
  className?: string;
  compact?: boolean;
};

/**
 * QR platba (SPD 1.0) + čitelné platební údaje s tlačítky pro kopírování.
 * QR vykresluje vlastní endpoint `/api/payments/qr` vždy na účet spolku.
 */
export default function PaymentQrCard({ lang, amount, vs, message, title, note, dueDate, size = 220, className = '', compact = false }: PaymentQrCardProps) {
  const en = lang === 'en';
  const [info, setInfo] = useState<PaymentInfo | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    let alive = true;
    loadPaymentInfo().then((i) => {
      if (!alive) return;
      setInfo(i);
      setLoaded(true);
    });
    return () => {
      alive = false;
    };
  }, []);

  const qrSrc = buildPaymentQrPath({ amount, vs, message, size: size * 2 });
  const vsDigits = String(vs || '').replace(/\D/g, '');
  const amountLabel =
    amount != null && Number(amount) > 0
      ? new Intl.NumberFormat(en ? 'en-US' : 'cs-CZ', { style: 'currency', currency: 'CZK', maximumFractionDigits: 2 }).format(Number(amount))
      : null;
  const copyCls = 'border-2 border-black dark:border-white bg-white dark:bg-black text-black dark:text-white hover:bg-green-50 dark:hover:bg-green-950';

  if (loaded && (!info || !info.configured)) {
    return (
      <div className={`rounded-2xl border-2 border-dashed border-stone-300 dark:border-stone-700 p-4 text-sm font-bold text-stone-500 ${className}`}>
        {en ? 'QR payment is not available – the association bank account is not configured yet.' : 'QR platba zatím není k dispozici – účet spolku není nastavený.'}
      </div>
    );
  }

  return (
    <div className={`rounded-2xl border-2 border-dashed border-green-600 bg-white dark:bg-black p-4 ${className}`}>
      <div className="flex items-center gap-2 text-[10px] font-black uppercase tracking-widest text-green-700 dark:text-green-400">
        <QrCode size={14} />
        {title || (en ? 'QR payment' : 'QR platba')}
      </div>
      <div className={`mt-3 flex ${compact ? 'flex-col items-center' : 'flex-col sm:flex-row sm:items-start'} gap-4`}>
        <div className="shrink-0 rounded-xl bg-white p-2 border border-stone-200 mx-auto sm:mx-0" style={{ width: size + 18, height: size + 18 }}>
          {!loaded ? (
            <div className="w-full h-full animate-pulse bg-stone-100 rounded-lg" />
          ) : imgError ? (
            <div className="w-full h-full flex items-center justify-center text-xs font-bold text-stone-400 text-center p-2">
              {en ? 'QR code could not be generated.' : 'QR kód se nepodařilo vygenerovat.'}
            </div>
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={qrSrc}
              alt={en ? 'QR payment code' : 'QR kód pro platbu'}
              width={size}
              height={size}
              className="block"
              onError={() => setImgError(true)}
            />
          )}
        </div>
        <div className="min-w-0 flex-1 space-y-2 text-sm">
          {info?.bankAccount ? (
            <Row label={en ? 'Account' : 'Účet'} value={info.bankAccount} copyCls={copyCls} />
          ) : null}
          {info?.iban ? <Row label="IBAN" value={info.iban} copy={info.iban.replace(/\s+/g, '')} copyCls={copyCls} small /> : null}
          {amountLabel ? <Row label={en ? 'Amount' : 'Částka'} value={amountLabel} copy={Number(amount).toFixed(2)} copyCls={copyCls} /> : null}
          {vsDigits ? <Row label={en ? 'Variable symbol' : 'Variabilní symbol'} value={vsDigits} copyCls={copyCls} /> : null}
          {message ? (
            <div>
              <div className="text-[10px] font-black uppercase tracking-widest text-stone-400">{en ? 'Message' : 'Zpráva pro příjemce'}</div>
              <div className="font-bold text-black dark:text-white break-words">{message}</div>
            </div>
          ) : null}
          {dueDate ? (
            <div>
              <div className="text-[10px] font-black uppercase tracking-widest text-stone-400">{en ? 'Pay before' : 'Uhraďte do'}</div>
              <div className="font-bold text-black dark:text-white">{new Date(dueDate).toLocaleString(en ? 'en-US' : 'cs-CZ')}</div>
            </div>
          ) : null}
          <div className="text-xs font-medium text-stone-500 dark:text-stone-400">
            {note || (en ? 'Scan the code in your banking app (Czech QR payment standard).' : 'Naskenujte kód v mobilním bankovnictví (QR Platba).')}
          </div>
        </div>
      </div>
    </div>
  );
}

function Row({ label, value, copy, copyCls, small }: { label: string; value: string; copy?: string; copyCls: string; small?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="min-w-0">
        <div className="text-[10px] font-black uppercase tracking-widest text-stone-400">{label}</div>
        <div className={`font-black text-black dark:text-white truncate ${small ? 'text-xs tracking-wide' : 'tracking-wider'}`}>{value}</div>
      </div>
      <CopyButton value={copy ?? value} className={copyCls} />
    </div>
  );
}
