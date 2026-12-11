'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import { KeyRound, ShieldCheck } from 'lucide-react';
import InlinePulse from '@/app/components/InlinePulse';
import PasswordField from '@/app/components/PasswordField';
import Link from 'next/link';
import { getDictionary } from '@/lib/get-dictionary';
import { supabase } from '@/lib/supabase';
import { evaluatePassword, passwordScoreLabel } from '@/lib/auth/password-policy';

export default function ResetPasswordClient({ lang }: { lang: string }) {
  const search = useSearchParams();
  const router = useRouter();
  const [dict, setDict] = useState<any>(null);

  const token = useMemo(() => String(search.get('token') || ''), [search]);
  const code = useMemo(() => String(search.get('code') || ''), [search]);
  const tokenHash = useMemo(() => String(search.get('token_hash') || ''), [search]);
  const queryAccessToken = useMemo(() => String(search.get('access_token') || ''), [search]);
  const queryRefreshToken = useMemo(() => String(search.get('refresh_token') || ''), [search]);
  const queryType = useMemo(() => String(search.get('type') || ''), [search]);
  const [password, setPassword] = useState('');
  const [password2, setPassword2] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [recoveryReady, setRecoveryReady] = useState(false);
  const [linkState, setLinkState] = useState<'checking' | 'ready' | 'invalid'>('checking');
  const [linkError, setLinkError] = useState('');

  useEffect(() => {
    getDictionary(lang).then(setDict);
  }, [lang]);

  /**
   * Odkaz z e-mailu (Supabase `/auth/v1/verify?type=recovery&redirect_to=…/reset-password`) po ověření
   * přesměruje sem. Podle konfigurace Supabase přijdou údaje:
   * - v hash fragmentu (implicit flow, výchozí): `#access_token=…&refresh_token=…&type=recovery`
   *   nebo `#error=access_denied&error_code=otp_expired&error_description=…`,
   * - v query: `?code=…` (PKCE) nebo `?token_hash=…&type=recovery` (vlastní šablona e-mailu),
   * - případně vlastní `?token=…` (náš /api/auth/reset-password).
   * Klient Supabase může hash zpracovat sám (detectSessionInUrl) – proto posloucháme i PASSWORD_RECOVERY
   * a nakonec ověříme existující session.
   */
  useEffect(() => {
    let mounted = true;
    const ready = () => {
      if (!mounted) return;
      setRecoveryReady(true);
      setLinkState('ready');
    };
    const invalid = (msg: string) => {
      if (!mounted) return;
      setRecoveryReady(false);
      setLinkError(msg);
      setLinkState('invalid');
    };
    const clearSensitiveUrl = () => {
      try {
        const url = new URL(window.location.href);
        ['code', 'token_hash', 'access_token', 'refresh_token', 'type', 'error', 'error_code', 'error_description'].forEach((k) => url.searchParams.delete(k));
        window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}`);
      } catch {}
    };

    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY' && session) ready();
    });

    (async () => {
      try {
        if (token) {
          if (mounted) setLinkState('ready');
          return;
        }
        const hash = new URLSearchParams(typeof window !== 'undefined' ? window.location.hash.replace(/^#/, '') : '');
        const errCode = hash.get('error_code') || search.get('error_code') || hash.get('error') || search.get('error') || '';
        if (errCode) {
          const desc = hash.get('error_description') || search.get('error_description') || '';
          clearSensitiveUrl();
          const expired = /expired|otp_expired|invalid/i.test(`${errCode} ${desc}`);
          return invalid(
            expired
              ? lang === 'en'
                ? 'This password reset link has expired or was already used. Request a new one.'
                : 'Odkaz pro obnovu hesla vypršel nebo už byl použit. Požádejte o nový.'
              : desc || errCode,
          );
        }

        if (code) {
          const res: any = await (supabase.auth as any).exchangeCodeForSession?.(code);
          if (res?.error) throw res.error;
          clearSensitiveUrl();
          return ready();
        }

        if (tokenHash) {
          const otpType = (queryType || 'recovery') as 'recovery' | 'invite' | 'magiclink' | 'signup' | 'email';
          const res = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: otpType });
          if (res.error) throw res.error;
          clearSensitiveUrl();
          return ready();
        }

        const accessToken = hash.get('access_token') || queryAccessToken;
        const refreshToken = hash.get('refresh_token') || queryRefreshToken;
        const type = hash.get('type') || queryType;
        if (accessToken && ['recovery', 'signup', 'magiclink', 'invite'].includes(type || 'recovery')) {
          const res: any = await supabase.auth.setSession({ access_token: accessToken, refresh_token: refreshToken || '' });
          if (res?.error) throw res.error;
          clearSensitiveUrl();
          return ready();
        }

        // Hash už mohl zpracovat sám klient Supabase → stačí platná session.
        const { data } = await supabase.auth.getSession();
        if (data.session) return ready();
        invalid(
          lang === 'en'
            ? 'The reset link is missing or invalid. Open the link from the email again, or request a new one.'
            : 'Chybí platný odkaz pro obnovu hesla. Otevřete znovu odkaz z e-mailu, nebo si nechte poslat nový.',
        );
      } catch (e: any) {
        invalid(
          String(e?.message || '') ||
            (lang === 'en' ? 'The reset link is invalid or expired.' : 'Odkaz pro obnovu hesla je neplatný nebo vypršel.'),
        );
      }
    })();
    return () => {
      mounted = false;
      sub?.subscription?.unsubscribe();
    };
  }, [code, lang, queryAccessToken, queryRefreshToken, queryType, search, token, tokenHash]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const t = dict?.auth?.reset || {};
    if (!token && !recoveryReady) return setError((t.errorMissingToken as string) || (lang === 'en' ? 'Missing token.' : 'Chybí token.'));
    const pw = evaluatePassword(password);
    if (!pw.ok) return setError(lang === 'en' ? 'Password does not meet policy.' : 'Heslo nesplňuje požadavky.');
    if (password !== password2) return setError((t.errorMismatch as string) || (lang === 'en' ? 'Passwords do not match.' : 'Hesla se neshodují.'));

    setLoading(true);
    try {
      if (token) {
        const res = await fetch('/api/auth/reset-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token, password, lang: lang === 'en' ? 'en' : 'cs' }),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json?.error || 'Error');
      } else {
        // Recovery session ze Supabase odkazu: heslo mění server, aby zapsal událost a poslal notifikaci.
        const { data: sessionData } = await supabase.auth.getSession();
        const accessToken = sessionData.session?.access_token;
        if (!accessToken) throw new Error((t.errorMissingToken as string) || (lang === 'en' ? 'Missing token.' : 'Chybí token.'));
        const res = await fetch('/api/auth/security/password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
          body: JSON.stringify({ password, lang: lang === 'en' ? 'en' : 'cs', source: 'recovery' }),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json?.error || 'Error');
      }
      setDone(true);
      setTimeout(() => router.replace(`/${lang}/login`), 800);
    } catch (e: any) {
      setError(e?.message === 'PASSWORD_COMPROMISED' ? (lang === 'en' ? 'This password appeared in a known data breach. Choose a different one.' : 'Toto heslo se objevilo v uniklých databázích. Zvolte jiné.') : e?.message || 'Error');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-stone-50 p-6">
      <div className="bg-white p-12 rounded-[3rem] shadow-2xl w-full max-w-md text-center border border-stone-100">
        <div className="flex justify-center mb-8">
          <div className="bg-green-50 p-5 rounded-full shadow-inner">
            <KeyRound className="w-10 h-10 text-green-600" />
          </div>
        </div>

        <h1 className="text-3xl font-black text-stone-900 mb-2 tracking-tight">
          {(dict?.auth?.reset?.title as string) || (lang === 'en' ? 'Set a new password' : 'Nastavit nové heslo')}
        </h1>
        <p className="text-stone-500 mb-10 font-medium">
          {(dict?.auth?.reset?.subtitle as string) || (lang === 'en' ? 'Choose a strong password.' : 'Zvolte si silné heslo.')}
        </p>

        {!done && linkState === 'invalid' ? (
          <div className="space-y-4 text-left">
            <div className="p-5 bg-amber-50 rounded-[2rem] border border-amber-100">
              <div className="text-amber-700 font-black uppercase tracking-widest text-[10px]">
                {lang === 'en' ? 'Link not valid' : 'Odkaz není platný'}
              </div>
              <p className="text-stone-700 font-bold mt-2 text-sm">{linkError}</p>
            </div>
            <Link
              href={`/${lang}/forgot`}
              className="w-full bg-green-600 text-white py-4 rounded-2xl font-black uppercase tracking-widest text-xs hover:bg-green-700 transition shadow-xl shadow-green-600/20 flex items-center justify-center gap-2"
            >
              <KeyRound size={18} /> {lang === 'en' ? 'Send a new link' : 'Poslat nový odkaz'}
            </Link>
            <div className="pt-2 text-center">
              <Link href={`/${lang}/login`} className="text-stone-400 text-sm font-bold hover:text-green-600 transition">
                {(dict?.auth?.reset?.backToLogin as string) || (lang === 'en' ? 'Back to login' : 'Zpět na přihlášení')}
              </Link>
            </div>
          </div>
        ) : done ? (
          <div className="bg-green-50 border border-green-100 rounded-[2rem] p-6 text-left">
            <div className="text-green-700 font-black uppercase tracking-widest text-[10px]">
              {(dict?.auth?.reset?.updatedLabel as string) || (lang === 'en' ? 'Updated' : 'Změněno')}
            </div>
            <div className="text-stone-700 font-bold mt-2">
              {(dict?.auth?.reset?.updatedText as string) || (lang === 'en' ? 'Password updated. Redirecting…' : 'Heslo změněno. Přesměrovávám…')}
            </div>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-4 text-left">
            <div className="space-y-1">
              <label className="text-[10px] font-black uppercase tracking-widest text-stone-400 px-1">
                {(dict?.auth?.reset?.newPassword as string) || (lang === 'en' ? 'New password' : 'Nové heslo')}
              </label>
              <PasswordField
                value={password}
                onChange={setPassword}
                required
                ariaInvalid={!!error}
                placeholder="••••••••"
                inputClassName="w-full bg-stone-50 border-none rounded-2xl px-4 py-4 font-bold text-stone-700 focus:ring-2 focus:ring-green-500 transition"
                buttonClassName="hidden"
                autoComplete="new-password"
              />
              {password ? (
                <div className="pt-2">
                  {(() => {
                    const r = evaluatePassword(password);
                    const score = r.score;
                    const label = passwordScoreLabel(score, lang === 'en' ? 'en' : 'cs');
                    const pct = (score / 4) * 100;
                    const bar = score <= 1 ? 'bg-red-500' : score === 2 ? 'bg-amber-500' : score === 3 ? 'bg-green-500' : 'bg-green-600';
                    return (
                      <>
                        <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-widest text-stone-400 px-1">
                          <span>{lang === 'cs' ? 'Síla hesla' : 'Password strength'}</span>
                          <span className="text-stone-500">{label}</span>
                        </div>
                        <div className="mt-2 h-2 bg-stone-200 rounded-full overflow-hidden">
                          <div className={`h-2 ${bar}`} style={{ width: `${pct}%` }} />
                        </div>
                      </>
                    );
                  })()}
                </div>
              ) : null}
            </div>
            <div className="space-y-1">
              <label className="text-[10px] font-black uppercase tracking-widest text-stone-400 px-1">
                {(dict?.auth?.reset?.confirmPassword as string) || (lang === 'en' ? 'Confirm password' : 'Potvrzení hesla')}
              </label>
              <PasswordField
                value={password2}
                onChange={setPassword2}
                required
                ariaInvalid={!!error}
                placeholder="••••••••"
                inputClassName="w-full bg-stone-50 border-none rounded-2xl px-4 py-4 font-bold text-stone-700 focus:ring-2 focus:ring-green-500 transition"
                buttonClassName="hidden"
                autoComplete="new-password"
              />
            </div>

            {error && (
              <div className="p-4 bg-red-50 rounded-2xl border border-red-100">
                <p className="text-red-600 text-xs font-bold text-center">{error}</p>
              </div>
            )}

            <button
              type="submit"
              disabled={loading || linkState === 'checking'}
              className="w-full bg-green-600 text-white py-4 rounded-2xl font-black uppercase tracking-widest text-xs hover:bg-green-700 transition shadow-xl shadow-green-600/20 flex items-center justify-center gap-2 disabled:opacity-50 mt-4"
            >
              {loading ? <InlinePulse className="bg-white/80" size={14} /> : <ShieldCheck size={18} />}
              {loading
                ? ((dict?.auth?.reset?.saving as string) || (lang === 'en' ? 'Saving...' : 'Ukládám...'))
                : ((dict?.auth?.reset?.save as string) || (lang === 'en' ? 'Save password' : 'Uložit heslo'))}
            </button>

            <div className="pt-6 text-center">
              <Link href={`/${lang}/login`} className="text-stone-400 text-sm font-bold hover:text-green-600 transition">
                {(dict?.auth?.reset?.backToLogin as string) || (lang === 'en' ? 'Back to login' : 'Zpět na přihlášení')}
              </Link>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
