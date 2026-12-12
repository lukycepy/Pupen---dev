'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { AtSign, LogOut, MonitorSmartphone } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { authJson } from '@/lib/http/auth-fetch';
import { useDictionary } from '@/app/context/DictionaryContext';
import { useToast } from '@/app/context/ToastContext';

type Session = { id: string; created_at: string; updated_at: string | null; refreshed_at: string | null; user_agent: string | null; ip: string | null; aal: string | null; is_current: boolean };

function describeAgent(ua: string | null) {
  const v = String(ua || '');
  if (!v) return '—';
  const os = /Windows/i.test(v) ? 'Windows' : /Android/i.test(v) ? 'Android' : /iPhone|iPad|iOS/i.test(v) ? 'iOS' : /Mac OS/i.test(v) ? 'macOS' : /Linux/i.test(v) ? 'Linux' : '';
  const br = /Edg\//.test(v) ? 'Edge' : /Firefox\//.test(v) ? 'Firefox' : /Chrome\//.test(v) ? 'Chrome' : /Safari\//.test(v) ? 'Safari' : '';
  return [br, os].filter(Boolean).join(' · ') || v.slice(0, 60);
}

/** Zabezpečení: aktivní přihlášení (zařízení), odhlášení ostatních a přihlašovací jméno. Sdíleno /clen i /admin. */
export default function SessionsAndLoginPanel({ lang }: { lang: string }) {
  const t = (useDictionary() as unknown as { accountSecurity: Record<string, string> }).accountSecurity;
  const { showToast } = useToast();
  const [sessions, setSessions] = useState<Session[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [username, setUsername] = useState('');
  const locale = lang === 'en' ? 'en-GB' : 'cs-CZ';

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [s, u] = await Promise.all([authJson<{ sessions: Session[] }>('/api/auth/sessions'), authJson<{ username: string }>('/api/auth/username')]);
      setSessions(s.sessions || []);
      setUsername(u.username || '');
    } catch {
      setSessions([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const signOutOthers = async () => {
    setBusy(true);
    try {
      const { error } = await supabase.auth.signOut({ scope: 'others' });
      if (error) throw error;
      await authJson('/api/auth/sessions', { method: 'POST', json: { action: 'others_signed_out' } }).catch(() => null);
      showToast(t.othersSignedOut, 'success');
      await load();
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Error', 'error');
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (id: string) => {
    setBusy(true);
    try {
      await authJson(`/api/auth/sessions?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
      await load();
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Error', 'error');
    } finally {
      setBusy(false);
    }
  };

  const saveUsername = async () => {
    setBusy(true);
    try {
      const r = await authJson<{ username: string }>('/api/auth/username', { method: 'PUT', json: { username } });
      setUsername(r.username);
      showToast(t.usernameSaved, 'success');
    } catch (e) {
      const code = e instanceof Error ? e.message : 'Error';
      showToast(t[`err_${code}`] || code, 'error');
    } finally {
      setBusy(false);
    }
  };

  const card = 'bg-stone-50 dark:bg-stone-900/60 border border-stone-100 dark:border-stone-800 rounded-[2rem] p-6 space-y-4';
  const btn = 'inline-flex items-center justify-center gap-2 rounded-2xl px-4 py-3 text-[10px] font-black uppercase tracking-widest border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 hover:bg-stone-50 disabled:opacity-50';
  const others = sessions.filter((s) => !s.is_current).length;

  return (
    <div className="mt-8 space-y-6" data-testid="security-sessions">
      <section className={card}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="flex items-center gap-2 text-sm font-black text-stone-900 dark:text-stone-100"><MonitorSmartphone size={16} /> {t.sessionsTitle}</h3>
          <button type="button" className={btn} disabled={busy || others === 0} onClick={() => void signOutOthers()}><LogOut size={14} /> {t.signOutOthers}</button>
        </div>
        <p className="text-xs text-stone-500">{t.sessionsHint}</p>
        {loading ? <p className="text-xs text-stone-400">…</p> : null}
        <ul className="space-y-2">
          {sessions.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center gap-3 rounded-2xl border border-stone-200 bg-white p-3 text-sm dark:border-stone-800 dark:bg-stone-950">
              <div className="min-w-0 flex-1">
                <div className="font-bold">{describeAgent(s.user_agent)} {s.is_current ? <span className="ml-1 rounded-full bg-green-100 px-2 py-0.5 text-[9px] font-black uppercase text-green-800">{t.thisDevice}</span> : null}{s.aal === 'aal2' ? <span className="ml-1 rounded-full bg-stone-200 px-2 py-0.5 text-[9px] font-black uppercase">2FA</span> : null}</div>
                <div className="text-xs text-stone-500">{t.lastActive}: {new Date(s.refreshed_at || s.updated_at || s.created_at).toLocaleString(locale)}{s.ip ? ` · ${s.ip}` : ''} · {t.signedInAt}: {new Date(s.created_at).toLocaleDateString(locale)}</div>
              </div>
              {!s.is_current ? <button type="button" className={btn} disabled={busy} onClick={() => void revoke(s.id)}>{t.revoke}</button> : null}
            </li>
          ))}
          {!loading && !sessions.length ? <li className="text-xs text-stone-400">{t.noSessions}</li> : null}
        </ul>
      </section>

      <section className={card}>
        <h3 className="flex items-center gap-2 text-sm font-black text-stone-900 dark:text-stone-100"><AtSign size={16} /> {t.usernameTitle}</h3>
        <p className="text-xs text-stone-500">{t.usernameHint}</p>
        <div className="flex flex-wrap gap-2">
          <input className="min-w-[200px] flex-1 rounded-2xl border border-stone-200 bg-white px-4 py-3 text-sm font-bold dark:border-stone-800 dark:bg-stone-900" maxLength={32} value={username} onChange={(e) => setUsername(e.target.value.toLowerCase())} placeholder="jan.novak" autoCapitalize="none" spellCheck={false} />
          <button type="button" className={btn} disabled={busy} onClick={() => void saveUsername()}>{t.save}</button>
        </div>
      </section>
    </div>
  );
}
