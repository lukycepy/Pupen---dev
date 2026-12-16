'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Notice from '@/app/components/ui/Notice';
import { inputClass, labelClass, primaryButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { authFetch } from '@/lib/auth-fetch';

/** Ověření studentského e-mailu; zobrazí se jen se zapnutou integrací. */
export default function CzuCard() {
  const t = useDictionary().integrationsPage.czu;
  const lang = useLang();
  const [data, setData] = useState<{ czu_email?: string | null; czu_verified_at?: string | null } | null>(null);
  const [sent, setSent] = useState(false);
  const [value, setValue] = useState('');
  const [error, setError] = useState(false);

  const load = useCallback(() => {
    authFetch<{ enabled: boolean; czu_email?: string; czu_verified_at?: string }>('/api/me/czu')
      .then((r) => setData(r.enabled ? r : null))
      .catch(() => {});
  }, []);
  useEffect(() => load(), [load]);

  if (!data) return null;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(false);
    try {
      await authFetch('/api/me/czu', { method: 'POST', body: JSON.stringify(sent ? { code: value } : { email: value, lang }) });
      setValue('');
      if (sent) load();
      setSent(!sent);
    } catch {
      setError(true);
    }
  };
  return (
    <section className="space-y-3 rounded-2xl border-2 border-black p-5 text-black dark:border-white dark:text-white">
      <h2 className="text-xl font-extrabold">{t.title}</h2>
      {data.czu_verified_at ? (
        <p className="text-sm font-bold">{t.verified} {data.czu_email}</p>
      ) : (
        <form onSubmit={submit} className="space-y-3">
          <label className={labelClass}>{sent ? t.code : t.email}<input className={inputClass} required type={sent ? 'text' : 'email'} inputMode={sent ? 'numeric' : 'email'} value={value} onChange={(e) => setValue(e.target.value)} /></label>
          {error ? <Notice tone="error">{t.error}</Notice> : null}
          <button type="submit" className={primaryButtonClass}>{sent ? t.verify : t.send}</button>
        </form>
      )}
    </section>
  );
}
