'use client';

import React, { useState } from 'react';
import { startRegistration } from '@simplewebauthn/browser';
import { KeyRound } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { inputClass, labelClass, smallButtonClass } from '@/app/components/ui/formStyles';
import { useAuth } from '@/app/context/AuthContext';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { useToast } from '@/app/context/ToastContext';
import { authFetch } from '@/lib/auth-fetch';
import { formatDate } from '@/lib/content';

type Data = { enabled: boolean; passkeys: { id: string; name: string; created_at: string; last_used_at: string | null }[] };
const post = <T,>(body: unknown) => authFetch<T>('/api/auth/passkey', { method: 'POST', body: JSON.stringify(body) });

/** Správa vlastních přístupových klíčů (SEC-009); se vypnutými passkeys a bez klíčů se nezobrazí. */
export default function PasskeyPanel() {
  const t = useDictionary().privacy.passkeys;
  const lang = useLang();
  const { status } = useAuth();
  const { showToast } = useToast();
  const [busy, setBusy] = useState(false);
  const query = useQuery({ queryKey: ['passkeys'], queryFn: () => authFetch<Data>('/api/auth/passkey'), enabled: status === 'authenticated', retry: false });
  const d = query.data;
  if (status !== 'authenticated' || !d || (!d.enabled && !d.passkeys.length)) return null;

  const add = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const name = String(new FormData(form).get('name') ?? '');
    setBusy(true);
    try {
      const { options, challenge } = await post<{ options: Parameters<typeof startRegistration>[0]['optionsJSON']; challenge: string }>({ action: 'register-options' });
      await post({ action: 'register-verify', challenge, name, response: await startRegistration({ optionsJSON: options }) });
      form.reset();
      showToast(t.added, 'success');
      void query.refetch();
    } catch {
      showToast(t.error, 'error');
    } finally {
      setBusy(false);
    }
  };
  const remove = async (id: string) => {
    if (!window.confirm(t.confirmDelete)) return;
    await post({ action: 'delete', id }).catch(() => showToast(t.error, 'error'));
    void query.refetch();
  };

  return (
    <section className="space-y-3 rounded-2xl border-2 border-black p-5 text-black dark:border-white dark:text-white">
      <h3 className="flex items-center gap-2 text-lg font-extrabold"><KeyRound size={18} aria-hidden="true" />{t.title}</h3>
      <p className="text-sm">{t.hint}</p>
      {d.passkeys.map((k) => (
        <p key={k.id} className="flex flex-wrap items-center justify-between gap-2 text-sm font-medium">
          <span>{k.name || t.unnamed} · {formatDate(k.last_used_at ?? k.created_at, lang)}</span>
          <button type="button" className={smallButtonClass} onClick={() => void remove(k.id)}>{t.delete}</button>
        </p>
      ))}
      {d.enabled ? (
        <form onSubmit={add} className="flex flex-wrap items-end gap-2">
          <label className={labelClass}>{t.name}<input name="name" maxLength={60} className={inputClass} /></label>
          <button type="submit" className={smallButtonClass} disabled={busy}>{t.add}</button>
        </form>
      ) : null}
    </section>
  );
}
