'use client';

/* eslint-disable @next/next/no-img-element -- QR kód od Supabase Auth je data URI */

import React, { useCallback, useEffect, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import Notice from '@/app/components/ui/Notice';
import { inputClass, labelClass, primaryButtonClass, smallButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary } from '@/app/context/DictionaryContext';
import { getSupabase } from '@/lib/supabase';

type State = { kind: 'loading' | 'done' | 'start' } | { kind: 'code'; factorId: string; qr?: string; secret?: string };

/** Dvoufázové ověření přes TOTP (SEC-008): aktivace aplikací v telefonu a ověření aktuální relace. */
export default function MfaPanel() {
  const t = useDictionary().admin.mfa;
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const id = React.useId();

  const load = useCallback(async () => {
    try {
      const supabase = getSupabase();
      const [level, factors] = await Promise.all([supabase.auth.mfa.getAuthenticatorAssuranceLevel(), supabase.auth.mfa.listFactors()]);
      if (level.data?.currentLevel === 'aal2') return setState({ kind: 'done' });
      const verified = factors.data?.totp?.[0];
      setState(verified ? { kind: 'code', factorId: verified.id } : { kind: 'start' });
    } catch {
      setError(t.error);
      setState({ kind: 'start' });
    }
  }, [t.error]);

  useEffect(() => void load(), [load]);

  const enroll = async () => {
    setBusy(true);
    setError('');
    const supabase = getSupabase();
    // Nedokončené pokusy by blokovaly nové zapsání.
    const factors = await supabase.auth.mfa.listFactors();
    for (const f of factors.data?.all ?? []) if (f.status !== 'verified') await supabase.auth.mfa.unenroll({ factorId: f.id });
    const { data, error: enrollError } = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: `Pupen ${Date.now()}` });
    setBusy(false);
    if (enrollError || !data) return setError(t.error);
    setState({ kind: 'code', factorId: data.id, qr: data.totp.qr_code, secret: data.totp.secret });
  };

  const verify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (state.kind !== 'code') return;
    setBusy(true);
    setError('');
    const { error: verifyError } = await getSupabase().auth.mfa.challengeAndVerify({ factorId: state.factorId, code: code.trim() });
    setBusy(false);
    if (verifyError) return setError(t.wrongCode);
    // Cookie s novým tokenem zapíše AuthProvider; stránka se načte znovu už s ověřenou relací.
    setTimeout(() => window.location.reload(), 300);
  };

  return (
    <div className="space-y-4 rounded-2xl border-2 border-black p-5 dark:border-white">
      <p className="flex items-center gap-2 text-sm font-extrabold text-black dark:text-white">
        <ShieldCheck size={18} className="text-green-600 dark:text-green-400" aria-hidden="true" />
        {state.kind === 'done' ? t.verified : t.needed}
      </p>
      {error ? <Notice tone="error">{error}</Notice> : null}
      {state.kind === 'start' ? (
        <button type="button" className={primaryButtonClass} disabled={busy} onClick={() => void enroll()}>{t.enroll}</button>
      ) : null}
      {state.kind === 'code' ? (
        <form onSubmit={verify} className="space-y-3">
          {state.qr ? (
            <>
              <p className="text-sm font-medium text-stone-700 dark:text-stone-300">{t.scan}</p>
              <img src={state.qr} alt={t.qrAlt} width={200} height={200} className="rounded-xl border-2 border-black bg-white p-2 dark:border-white" />
              <p className="break-all font-mono text-xs text-stone-600 dark:text-stone-400">{state.secret}</p>
            </>
          ) : null}
          <label htmlFor={id} className={labelClass}>{t.code}</label>
          <input id={id} inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required value={code} onChange={(e) => setCode(e.target.value)} className={`${inputClass} font-mono`} />
          <button type="submit" className={smallButtonClass} disabled={busy || code.trim().length !== 6}>{t.verify}</button>
        </form>
      ) : null}
    </div>
  );
}
