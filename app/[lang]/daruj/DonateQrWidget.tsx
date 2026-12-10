'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { HeartHandshake } from 'lucide-react';
import PaymentQrCard from '@/app/components/payments/PaymentQrCard';
import { useDictionary } from '@/app/context/DictionaryContext';

type Info = { configured: boolean; donationPresets: number[]; donationVs: string | null; donationMessage: string };

const MAX_DONATION = 1_000_000;

export default function DonateQrWidget({ lang }: { lang: string }) {
  const dict = useDictionary();
  const t = dict.donatePage;
  const [info, setInfo] = useState<Info | null>(null);
  const [preset, setPreset] = useState<number | null>(null);
  const [custom, setCustom] = useState('');
  const [note, setNote] = useState('');
  const [generated, setGenerated] = useState<{ amount: number; message: string } | null>(null);

  useEffect(() => {
    fetch('/api/payments/info')
      .then((r) => r.json())
      .then((j) => {
        if (!j?.ok) return;
        setInfo(j);
        const presets: number[] = Array.isArray(j.donationPresets) ? j.donationPresets : [];
        if (presets.length) setPreset(presets[Math.min(1, presets.length - 1)]);
      })
      .catch(() => {});
  }, []);

  const amount = useMemo(() => {
    if (custom.trim()) {
      const v = Number(custom.replace(/\s+/g, '').replace(',', '.'));
      return Number.isFinite(v) ? Math.round(v * 100) / 100 : NaN;
    }
    return preset ?? NaN;
  }, [custom, preset]);

  const valid = Number.isFinite(amount) && amount >= 1 && amount <= MAX_DONATION;
  const fmt = (v: number) => new Intl.NumberFormat(lang === 'en' ? 'en-US' : 'cs-CZ', { maximumFractionDigits: 2 }).format(v);

  if (info && !info.configured) {
    return <div className="text-sm font-bold text-stone-500">{t.notConfigured}</div>;
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-2 text-lg font-black text-stone-900">
        <HeartHandshake className="text-green-600" size={20} />
        {t.qrTitle}
      </div>
      <p className="text-sm text-stone-600 font-medium">{t.qrIntro}</p>

      <div className="flex flex-wrap gap-2">
        {(info?.donationPresets || []).map((p) => (
          <button
            key={p}
            type="button"
            onClick={() => {
              setPreset(p);
              setCustom('');
              setGenerated(null);
            }}
            className={`rounded-xl px-4 py-3 text-sm font-black border-2 transition ${
              !custom.trim() && preset === p ? 'border-green-600 bg-green-50 text-green-800' : 'border-stone-200 bg-white text-stone-700 hover:border-stone-300'
            }`}
          >
            {fmt(p)} Kč
          </button>
        ))}
      </div>

      <div className="grid sm:grid-cols-2 gap-3">
        <label className="block">
          <span className="text-[10px] font-black uppercase tracking-widest text-stone-400 px-1">{t.customAmount}</span>
          <input
            inputMode="decimal"
            value={custom}
            onChange={(e) => {
              setCustom(e.target.value);
              setGenerated(null);
            }}
            placeholder={t.customPlaceholder}
            className="mt-1 w-full bg-stone-50 border border-stone-200 rounded-xl px-4 py-3 font-bold text-stone-700 outline-none focus:ring-2 focus:ring-green-500"
          />
        </label>
        <label className="block">
          <span className="text-[10px] font-black uppercase tracking-widest text-stone-400 px-1">{t.noteLabel}</span>
          <input
            value={note}
            maxLength={40}
            onChange={(e) => {
              setNote(e.target.value);
              setGenerated(null);
            }}
            placeholder={t.notePlaceholder}
            className="mt-1 w-full bg-stone-50 border border-stone-200 rounded-xl px-4 py-3 font-bold text-stone-700 outline-none focus:ring-2 focus:ring-green-500"
          />
        </label>
      </div>
      {custom.trim() && !valid ? <div className="text-xs font-bold text-red-600">{t.invalidAmount}</div> : null}

      <button
        type="button"
        disabled={!valid}
        onClick={() => setGenerated({ amount, message: [info?.donationMessage || '', note.trim()].filter(Boolean).join(' – ').slice(0, 60) })}
        className="inline-flex items-center gap-2 rounded-xl px-6 py-4 text-xs font-black uppercase tracking-widest bg-green-600 text-white hover:bg-green-700 transition disabled:opacity-50"
      >
        {t.generate}
      </button>

      {generated ? (
        <PaymentQrCard lang={lang} amount={generated.amount} vs={info?.donationVs || null} message={generated.message} title={t.qrCardTitle} note={t.thanks} />
      ) : null}
    </div>
  );
}
