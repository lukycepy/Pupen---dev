'use client';

import React, { useCallback, useEffect, useId, useState } from 'react';
import { Monitor } from 'lucide-react';
import { smallButtonClass } from '@/app/components/ui/formStyles';
import { useAuth } from '@/app/context/AuthContext';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { useToast } from '@/app/context/ToastContext';
import { formatDate } from '@/lib/content';
import { getSupabase } from '@/lib/supabase';
import { describeUserAgent } from '@/lib/user-agent';

type SessionRow = { id: string; created_at: string; updated_at: string | null; user_agent: string | null; ip_hint: string | null; is_current: boolean };

/**
 * Přehled aktivních přihlášení účtu a odhlášení cizích zařízení (ADM-036). Data jdou přes SQL funkce
 * `my_auth_sessions()` / `revoke_my_auth_session()` s JWT uživatele, vidí jen vlastní sessions.
 */
export default function SessionsPanel() {
  const t = useDictionary().privacy.sessions;
  const lang = useLang();
  const { status } = useAuth();
  const { showToast } = useToast();
  const [rows, setRows] = useState<SessionRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const headingId = useId();

  const load = useCallback(async () => {
    const { data, error } = await getSupabase().rpc('my_auth_sessions');
    if (error) {
      setFailed(true);
      return;
    }
    setFailed(false);
    setRows((data ?? []) as SessionRow[]);
  }, []);

  useEffect(() => {
    if (status === 'authenticated') void load();
  }, [status, load]);

  if (status !== 'authenticated' || failed || !rows) return null;

  const revoke = async (id: string) => {
    const { data, error } = await getSupabase().rpc('revoke_my_auth_session', { p_id: id });
    showToast(error || !data ? t.error : t.revoked, error || !data ? 'error' : 'success');
    await load();
  };
  const revokeAll = async () => {
    if (!window.confirm(t.confirmAll)) return;
    const { error } = await getSupabase().auth.signOut({ scope: 'global' });
    if (error) showToast(t.error, 'error');
    else window.location.assign(`/${lang}/prihlaseni`);
  };
  const revokeOthers = async () => {
    if (!window.confirm(t.confirmOthers)) return;
    const { error } = await getSupabase().auth.signOut({ scope: 'others' });
    showToast(error ? t.error : t.revokedOthers, error ? 'error' : 'success');
    await load();
  };

  return (
    <section aria-labelledby={headingId} className="rounded-[2rem] border-2 border-black p-6 dark:border-white">
      <h2 id={headingId} className="text-xl font-extrabold tracking-tight text-black dark:text-white">
        {t.title}
      </h2>
      <p className="mt-2 text-sm font-medium text-stone-600 dark:text-stone-300">{t.hint}</p>
      <ul className="mt-4 space-y-3">
        {rows.map((r) => {
          const d = describeUserAgent(r.user_agent);
          return (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border-2 border-black p-3 dark:border-white">
              <div className="flex min-w-0 items-center gap-3">
                <Monitor size={18} aria-hidden="true" className="shrink-0 text-stone-600 dark:text-stone-300" />
                <div className="min-w-0 text-sm">
                  <p className="font-extrabold text-black dark:text-white">
                    {[d.browser, d.os].filter(Boolean).join(' · ') || t.unknownDevice}
                    {r.is_current ? <span className="ml-2 rounded-full bg-green-600 px-2 py-0.5 text-[10px] font-black uppercase tracking-[0.1em] text-white dark:bg-green-500 dark:text-black">{t.current}</span> : null}
                  </p>
                  <p className="font-medium text-stone-600 dark:text-stone-300">
                    {r.ip_hint ? `${r.ip_hint} · ` : ''}
                    {t.lastActive} {formatDate(r.updated_at ?? r.created_at, lang)}
                  </p>
                </div>
              </div>
              {r.is_current ? null : (
                <button type="button" className={smallButtonClass} onClick={() => void revoke(r.id)}>
                  {t.signOutDevice}
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {rows.length > 1 ? (
        <button type="button" className={`${smallButtonClass} mt-4`} onClick={() => void revokeOthers()}>
          {t.signOutOthers}
        </button>
      ) : null}
      <button type="button" className={`${smallButtonClass} mt-4 ml-2`} onClick={() => void revokeAll()}>
        {t.signOutAll}
      </button>
    </section>
  );
}
