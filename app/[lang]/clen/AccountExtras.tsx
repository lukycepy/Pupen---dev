'use client';

/* eslint-disable @next/next/no-img-element -- krátkodobý podepsaný odkaz z privátního bucketu */
import React, { useId, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@supabase/supabase-js';
import Notice from '@/app/components/ui/Notice';
import { inputClass, labelClass, smallButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary } from '@/app/context/DictionaryContext';
import { authFetch } from '@/lib/auth-fetch';
import { getSupabase } from '@/lib/supabase';

/** Profilová fotka a změna hesla přímo v portálu (MEM-010). */
export default function AccountExtras({ email, avatarUrl }: { email: string; avatarUrl: string | null }) {
  const t = useDictionary().memberPortal.account;
  const router = useRouter();
  const id = useId();
  const [photoMsg, setPhotoMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [passwordState, setPasswordState] = useState<'idle' | 'saved' | 'wrong' | 'short' | 'error'>('idle');

  const upload = async (file: File | undefined) => {
    setPhotoMsg('');
    if (!file) return;
    setBusy(true);
    try {
      const body = new FormData();
      body.append('file', file);
      const { data } = await getSupabase().auth.getSession();
      const res = await fetch('/api/members/avatar', { method: 'POST', headers: { Authorization: `Bearer ${data.session?.access_token ?? ''}` }, body });
      if (!res.ok) throw new Error(String(res.status));
      router.refresh();
    } catch {
      setPhotoMsg(t.photoError);
    }
    setBusy(false);
  };

  const remove = async () => {
    setBusy(true);
    try {
      await authFetch('/api/members/avatar', { method: 'DELETE' });
      router.refresh();
    } catch {
      setPhotoMsg(t.photoError);
    }
    setBusy(false);
  };

  const changePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (next.length < 8) return setPasswordState('short');
    setBusy(true);
    try {
      // Stávající heslo se ověří vedlejším klientem bez ukládání relace, aby se nepřepsalo aktuální přihlášení.
      const probe = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'pupen-probe' } });
      const check = await probe.auth.signInWithPassword({ email, password: current });
      if (check.error) setPasswordState('wrong');
      else {
        await probe.auth.signOut({ scope: 'local' });
        const { error } = await getSupabase().auth.updateUser({ password: next });
        if (error) setPasswordState('error');
        else {
          setPasswordState('saved');
          setCurrent('');
          setNext('');
        }
      }
    } catch {
      setPasswordState('error');
    }
    setBusy(false);
  };

  return (
    <div className="grid gap-6 border-t-2 border-black pt-5 md:grid-cols-2 dark:border-white">
      <div className="space-y-3">
        <h3 className="text-sm font-extrabold text-black dark:text-white">{t.photoTitle}</h3>
        {avatarUrl ? <img src={avatarUrl} alt={t.photoAlt} width={96} height={96} className="rounded-2xl border-2 border-black dark:border-white" /> : null}
        <label className={labelClass}>
          {t.photoUpload}
          <input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={(e) => void upload(e.target.files?.[0])} className={inputClass} />
        </label>
        <p className="text-xs font-medium text-stone-600 dark:text-stone-400">{t.photoHint}</p>
        {avatarUrl ? (
          <button type="button" className={smallButtonClass} disabled={busy} onClick={() => void remove()}>{t.photoRemove}</button>
        ) : null}
        {photoMsg ? <Notice tone="error">{photoMsg}</Notice> : null}
      </div>
      <form onSubmit={changePassword} className="space-y-3">
        <h3 className="text-sm font-extrabold text-black dark:text-white">{t.passwordTitle}</h3>
        <div>
          <label htmlFor={`${id}-c`} className={labelClass}>{t.currentPassword}</label>
          <input id={`${id}-c`} type="password" autoComplete="current-password" required value={current} onChange={(e) => { setCurrent(e.target.value); setPasswordState('idle'); }} className={inputClass} />
        </div>
        <div>
          <label htmlFor={`${id}-n`} className={labelClass}>{t.newPassword}</label>
          <input id={`${id}-n`} type="password" autoComplete="new-password" required minLength={8} value={next} onChange={(e) => { setNext(e.target.value); setPasswordState('idle'); }} className={inputClass} />
        </div>
        {passwordState === 'saved' ? <Notice tone="success">{t.passwordSaved}</Notice> : passwordState !== 'idle' ? <Notice tone="error">{t.passwordErrors[passwordState]}</Notice> : null}
        <button type="submit" className={smallButtonClass} disabled={busy || !current || !next}>{t.passwordSubmit}</button>
        <p className="text-xs font-medium text-stone-600 dark:text-stone-400">{t.passwordHint}</p>
      </form>
    </div>
  );
}
