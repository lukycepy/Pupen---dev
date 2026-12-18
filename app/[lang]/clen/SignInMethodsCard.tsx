'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Notice from '@/app/components/ui/Notice';
import { secondaryButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary } from '@/app/context/DictionaryContext';
import { getSupabase } from '@/lib/supabase';
import { usePublicSiteSettings } from '@/app/components/site/usePublicSiteSettings';

/** Správa přihlašovacích metod: propojení a odpojení Google účtu (přihlášení přes Google projde jen s propojeným účtem). */
export default function SignInMethodsCard() {
  const t = useDictionary().memberPortal.signin;
  const { data: settings } = usePublicSiteSettings();
  const [identities, setIdentities] = useState<{ provider: string }[] | null>(null);
  const [msg, setMsg] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data } = await getSupabase().auth.getUserIdentities();
    setIdentities(data?.identities ?? []);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const linked = !!identities?.some((i) => i.provider === 'google');
  if (!identities || (!linked && !settings?.auth_methods?.google)) return null;
  const canUnlink = identities.length > 1;

  const link = async () => {
    setBusy(true);
    setMsg(null);
    const { error } = await getSupabase().auth.linkIdentity({
      provider: 'google',
      options: { redirectTo: `${window.location.origin}${window.location.pathname}` },
    });
    if (error) {
      setMsg({ tone: 'error', text: t.error });
      setBusy(false);
    }
  };
  const unlink = async () => {
    setBusy(true);
    setMsg(null);
    const identity = (await getSupabase().auth.getUserIdentities()).data?.identities.find((i) => i.provider === 'google');
    const { error } = identity ? await getSupabase().auth.unlinkIdentity(identity) : { error: new Error('none') };
    setMsg(error ? { tone: 'error', text: t.error } : { tone: 'success', text: t.unlinked });
    await load();
    setBusy(false);
  };

  return (
    <section className="space-y-3 rounded-2xl border-2 border-black p-5 text-black dark:border-white dark:text-white">
      <h3 className="text-lg font-extrabold">{t.title}</h3>
      <p className="text-sm">{t.hint}</p>
      <p className="text-sm font-bold">{linked ? t.googleLinked : t.googleNotLinked}</p>
      {linked ? (
        <>
          <button type="button" onClick={() => void unlink()} disabled={busy || !canUnlink} className={secondaryButtonClass}>{t.unlink}</button>
          {!canUnlink ? <p className="text-xs text-stone-600 dark:text-stone-300">{t.unlinkNeedOther}</p> : null}
        </>
      ) : (
        <button type="button" onClick={() => void link()} disabled={busy} className={secondaryButtonClass}>{t.link}</button>
      )}
      {msg ? <Notice tone={msg.tone}>{msg.text}</Notice> : null}
    </section>
  );
}
