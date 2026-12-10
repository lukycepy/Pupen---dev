'use client';

import React, { useEffect, useState } from 'react';
import { AlertTriangle, ShieldAlert } from 'lucide-react';
import Dialog from '@/app/components/ui/Dialog';

export type PermissionDiff = { added: string[]; removed: string[] };

/**
 * Potvrzovací dialog pro změny oprávnění a kritické akce v RBAC.
 * Krok 1: přehled (diff přidaných / odebraných oprávnění, popis akce).
 * Krok 2 (jen když `requireText`): opsání kontrolního textu – dvoustupňové potvrzení
 * pro kritické akce (smazání role, změna superadmina).
 */
export default function CriticalConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  message,
  diff,
  prettyPerm,
  criticalKeys,
  requireText,
  busy,
  lang = 'cs',
  confirmLabel,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
  title: string;
  message?: React.ReactNode;
  diff?: PermissionDiff | null;
  prettyPerm?: (key: string) => string;
  criticalKeys?: string[];
  /** Pokud je zadán, akce vyžaduje 2. krok: opsat tento text. */
  requireText?: string | null;
  busy?: boolean;
  lang?: 'cs' | 'en';
  confirmLabel?: string;
}) {
  const [step, setStep] = useState<1 | 2>(1);
  const [typed, setTyped] = useState('');
  const isEn = lang === 'en';
  const needsSecondStep = !!(requireText && requireText.trim());

  useEffect(() => {
    if (!open) {
      setStep(1);
      setTyped('');
    }
  }, [open]);

  const label = (k: string) => (prettyPerm ? prettyPerm(k) : k);
  const added = diff?.added || [];
  const removed = diff?.removed || [];
  const critical = new Set(criticalKeys || []);
  const textOk = !needsSecondStep || typed.trim() === String(requireText).trim();

  const primary = async () => {
    if (needsSecondStep && step === 1) {
      setStep(2);
      return;
    }
    if (!textOk) return;
    await onConfirm();
  };

  return (
    <Dialog
      open={open}
      onClose={() => (busy ? undefined : onClose())}
      ariaLabel={title}
      overlayClassName="fixed inset-0 z-[30000] flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-6"
      panelClassName="w-full max-w-2xl rounded-t-[2rem] border-2 border-black bg-white p-6 sm:rounded-[2.5rem] sm:p-8 dark:border-white dark:bg-black max-h-[92dvh] overflow-y-auto"
    >
      <div className="space-y-5">
        <div className="flex items-start gap-3">
          <div
            className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border-2 ${
              needsSecondStep ? 'border-red-600 bg-red-50 text-red-700' : 'border-amber-500 bg-amber-50 text-amber-700'
            }`}
          >
            {needsSecondStep ? <ShieldAlert size={22} /> : <AlertTriangle size={22} />}
          </div>
          <div className="min-w-0">
            <div className="text-xl font-black text-stone-900 dark:text-white">{title}</div>
            {needsSecondStep ? (
              <div className="mt-1 text-[10px] font-black uppercase tracking-widest text-red-600">
                {isEn ? `Critical action – step ${step} of 2` : `Kritická akce – krok ${step} ze 2`}
              </div>
            ) : null}
          </div>
        </div>

        {message ? <div className="text-sm font-medium text-stone-600 dark:text-stone-300">{message}</div> : null}

        {step === 1 && diff ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-2xl border border-green-200 bg-green-50/60 p-4">
              <div className="mb-2 text-[10px] font-black uppercase tracking-widest text-green-700">
                {isEn ? 'Added' : 'Přidáno'} ({added.length})
              </div>
              {added.length ? (
                <ul className="space-y-1">
                  {added.map((k) => (
                    <li key={`a-${k}`} className={`text-sm font-bold ${critical.has(k) ? 'text-red-700' : 'text-green-800'}`} title={k}>
                      + {label(k)}
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="text-xs font-bold text-stone-400">—</div>
              )}
            </div>
            <div className="rounded-2xl border border-red-200 bg-red-50/60 p-4">
              <div className="mb-2 text-[10px] font-black uppercase tracking-widest text-red-700">
                {isEn ? 'Removed' : 'Odebráno'} ({removed.length})
              </div>
              {removed.length ? (
                <ul className="space-y-1">
                  {removed.map((k) => (
                    <li key={`r-${k}`} className={`text-sm font-bold ${critical.has(k) ? 'text-red-700 underline' : 'text-red-800'}`} title={k}>
                      − {label(k)}
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="text-xs font-bold text-stone-400">—</div>
              )}
            </div>
          </div>
        ) : null}

        {step === 1 && critical.size ? (
          <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-bold text-red-700">
            {isEn
              ? 'This change affects SuperAdmin (full access to everything). A second confirmation step follows.'
              : 'Změna se týká oprávnění SuperAdmin (plný přístup ke všemu). Následuje druhý krok potvrzení.'}
          </div>
        ) : null}

        {step === 2 && needsSecondStep ? (
          <div className="space-y-2">
            <div className="text-sm font-bold text-stone-700 dark:text-stone-200">
              {isEn ? 'To confirm, type' : 'Pro potvrzení opište'}{' '}
              <code className="rounded bg-stone-100 px-1.5 py-0.5 font-black text-red-700">{requireText}</code>
            </div>
            <input
              autoFocus
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && textOk && !busy) void primary();
              }}
              className="w-full rounded-2xl border-2 border-stone-200 bg-white px-5 py-4 font-bold text-stone-800 outline-none focus:border-red-500"
              aria-label={isEn ? 'Confirmation text' : 'Kontrolní text'}
            />
          </div>
        ) : null}

        <div className="flex flex-wrap justify-end gap-3 pt-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => (step === 2 ? setStep(1) : onClose())}
            className="rounded-2xl border-2 border-stone-200 bg-white px-5 py-3 text-[10px] font-black uppercase tracking-widest text-stone-700 transition hover:bg-stone-50 disabled:opacity-50"
          >
            {step === 2 ? (isEn ? 'Back' : 'Zpět') : isEn ? 'Cancel' : 'Zrušit'}
          </button>
          <button
            type="button"
            disabled={busy || (step === 2 && !textOk)}
            onClick={() => void primary()}
            className={`rounded-2xl px-6 py-3 text-[10px] font-black uppercase tracking-widest text-white transition disabled:opacity-50 ${
              needsSecondStep ? 'bg-red-600 hover:bg-red-700' : 'bg-green-600 hover:bg-green-700'
            }`}
          >
            {needsSecondStep && step === 1
              ? isEn
                ? 'Continue'
                : 'Pokračovat'
              : confirmLabel || (isEn ? 'Confirm' : 'Potvrdit')}
          </button>
        </div>
      </div>
    </Dialog>
  );
}
