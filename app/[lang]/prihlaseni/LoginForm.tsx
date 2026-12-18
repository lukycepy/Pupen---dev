'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { startAuthentication } from '@simplewebauthn/browser';
import { KeyRound, LogIn, Mail } from 'lucide-react';
import type { Session } from '@supabase/supabase-js';
import AuthCard from '@/app/components/auth/AuthCard';
import FormField from '@/app/components/ui/FormField';
import Notice from '@/app/components/ui/Notice';
import { linkClass, primaryButtonClass, secondaryButtonClass } from '@/app/components/ui/formStyles';
import { usePublicSiteSettings } from '@/app/components/site/usePublicSiteSettings';
import { useAuth } from '@/app/context/AuthContext';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { writeAccessTokenCookie } from '@/lib/auth-cookie';
import { authErrorMessage } from '@/lib/auth-errors';
import { fmt } from '@/lib/format';
import { safeNextPath } from '@/lib/safe-redirect';
import { EMAIL_RE } from '@/lib/site-settings';
import { getSupabase } from '@/lib/supabase';

const BOUNCE_KEY = 'pupen_login_bounce';
const BOUNCE_WINDOW_MS = 15_000;

/**
 * Pojistka proti smyčce přihlášení ↔ chráněná stránka: pokud jsme na stejný cíl automaticky
 * přesměrovali před chvílí a server nás vrátil zpět, nepřesměrujeme znovu a ukážeme volbu.
 */
function canAutoRedirect(next: string): boolean {
  try {
    const raw = sessionStorage.getItem(BOUNCE_KEY);
    const last = raw ? (JSON.parse(raw) as { next: string; at: number }) : null;
    if (last && last.next === next && Date.now() - last.at < BOUNCE_WINDOW_MS) return false;
    sessionStorage.setItem(BOUNCE_KEY, JSON.stringify({ next, at: Date.now() }));
    return true;
  } catch {
    return true;
  }
}

function markRedirect(next: string) {
  try {
    sessionStorage.setItem(BOUNCE_KEY, JSON.stringify({ next, at: Date.now() }));
  } catch {
    // sessionStorage nemusí být dostupné (soukromý režim), přesměrování pak proběhne bez pojistky.
  }
}

async function isProfileActive(userId: string): Promise<boolean> {
  const { data } = await getSupabase().from('profiles').select('is_active').eq('id', userId).maybeSingle();
  return data?.is_active !== false;
}

export default function LoginForm() {
  const lang = useLang();
  const dict = useDictionary();
  const t = dict.auth;
  const params = useSearchParams();
  const next = safeNextPath(params.get('next'), `/${lang}`);
  const fromLink = params.has('code') || params.has('token_hash');

  const { status, user, profile, signOut } = useAuth();
  const { data: settings } = usePublicSiteSettings();
  const methods = settings?.auth_methods;
  const emailOn = !!methods?.email_password;
  const usernameOn = !!methods?.username_password;
  const passwordOn = emailOn || usernameOn;

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [magicEmail, setMagicEmail] = useState('');
  const [error, setError] = useState<string | null>(params.get('error') === 'callback' ? t.common.callbackError : params.get('error') === 'google_not_linked' ? t.common.googleNotLinked : null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState<'password' | 'magic' | 'google' | 'passkey' | null>(null);
  const [showSignedIn, setShowSignedIn] = useState(false);
  const checked = useRef(false);

  // Už přihlášený uživatel: ověříme session u serveru Supabase a pošleme ho dál (nebo ukážeme volbu).
  useEffect(() => {
    if (status === 'loading' || checked.current) return;
    if (status === 'anonymous') {
      if (fromLink) setError(t.common.callbackError);
      checked.current = true;
      return;
    }
    checked.current = true;
    void (async () => {
      const supabase = getSupabase();
      const { data, error: userError } = await supabase.auth.getUser();
      if (userError || !data.user) {
        await signOut();
        return;
      }
      if (!(await isProfileActive(data.user.id))) {
        await signOut();
        setError(t.login.inactive);
        return;
      }
      const { data: sessionData } = await supabase.auth.getSession();
      writeAccessTokenCookie(sessionData.session);
      if (fromLink) {
        setInfo(t.login.confirmed);
        setShowSignedIn(true);
        return;
      }
      if (canAutoRedirect(next)) window.location.replace(next);
      else setShowSignedIn(true);
    })();
  }, [status, fromLink, next, signOut, t]);

  const finishLogin = async (session: Session) => {
    if (!(await isProfileActive(session.user.id))) {
      await signOut();
      setError(t.login.inactive);
      return;
    }
    writeAccessTokenCookie(session);
    markRedirect(next);
    window.location.assign(next);
  };

  const onPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    const id = identifier.trim();
    if (!id || !password) {
      setError(t.common.required);
      return;
    }
    const looksLikeEmail = id.includes('@');
    setBusy('password');
    try {
      if (looksLikeEmail && emailOn) {
        if (!EMAIL_RE.test(id)) {
          setError(t.common.emailInvalid);
          return;
        }
        const { data, error: signInError } = await getSupabase().auth.signInWithPassword({ email: id, password });
        if (signInError || !data.session) {
          if (signInError?.code === 'invalid_credentials' || signInError?.status === 400) {
            void fetch('/api/auth/login-failed', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ identifier: id }) }).catch(() => undefined);
          }
          setError(authErrorMessage(signInError, t));
          return;
        }
        await finishLogin(data.session);
        return;
      }
      if (!looksLikeEmail && usernameOn) {
        const res = await fetch('/api/auth/username-login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: id.toLowerCase(), password }),
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) {
          setError(authErrorMessage({ code: body?.error, status: res.status }, t));
          return;
        }
        const { data, error: sessionError } = await getSupabase().auth.setSession({
          access_token: body.access_token,
          refresh_token: body.refresh_token,
        });
        if (sessionError || !data.session) {
          setError(authErrorMessage(sessionError, t));
          return;
        }
        await finishLogin(data.session);
        return;
      }
      setError(looksLikeEmail ? t.login.methodDisabled : t.common.emailInvalid);
    } catch (err) {
      setError(authErrorMessage(err, t));
    } finally {
      setBusy(null);
    }
  };

  const callbackUrl = () => `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}`;

  const onMagicSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    const email = magicEmail.trim();
    if (!EMAIL_RE.test(email)) {
      setError(t.common.emailInvalid);
      return;
    }
    setBusy('magic');
    try {
      const { error: otpError } = await getSupabase().auth.signInWithOtp({
        email,
        options: { shouldCreateUser: false, emailRedirectTo: callbackUrl() },
      });
      // Neexistující účet hlásíme stejně jako úspěch (nelze zjišťovat, kdo má účet).
      if (otpError && (otpError.status === 429 || otpError.code?.startsWith('over_'))) {
        setError(authErrorMessage(otpError, t));
        return;
      }
      setInfo(t.login.magicLinkSent);
    } catch (err) {
      setError(authErrorMessage(err, t));
    } finally {
      setBusy(null);
    }
  };

  const onPasskey = async () => {
    setError(null);
    setInfo(null);
    setBusy('passkey');
    const post = async (body: unknown) => {
      const res = await fetch('/api/auth/passkey', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      if (!res.ok) throw new Error();
      return res.json();
    };
    try {
      const { options, challenge } = await post({ action: 'login-options' });
      const { token_hash } = await post({ action: 'login-verify', challenge, response: await startAuthentication({ optionsJSON: options }) });
      const { data, error: otpError } = await getSupabase().auth.verifyOtp({ token_hash, type: 'email' });
      if (otpError || !data.session) throw new Error();
      await finishLogin(data.session);
    } catch {
      setError(t.login.passkeyFailed);
    } finally {
      setBusy(null);
    }
  };

  const onGoogle = async () => {
    setError(null);
    setBusy('google');
    try {
      const { error: oauthError } = await getSupabase().auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: callbackUrl() },
      });
      if (oauthError) {
        setError(authErrorMessage(oauthError, t));
        setBusy(null);
      }
    } catch (err) {
      setError(authErrorMessage(err, t));
      setBusy(null);
    }
  };

  const displayName = profile?.full_name || profile?.username || user?.email || '';
  const identifierLabel = emailOn && usernameOn ? t.login.identifierBoth : usernameOn ? t.common.username : t.common.email;
  const anyMethod = passwordOn || !!methods?.magic_link || !!methods?.google;

  return (
    <AuthCard
      badge={t.login.badge}
      title={t.login.title}
      subtitle={t.login.subtitle}
      footer={
        passwordOn ? (
          <>
            {t.login.noAccount}{' '}
            <Link href={`/${lang}/registrace${next !== `/${lang}` ? `?next=${encodeURIComponent(next)}` : ''}`} className={linkClass}>
              {t.login.registerLink}
            </Link>
          </>
        ) : null
      }
    >
      <div className="space-y-5">
        {error ? <Notice tone="error">{error}</Notice> : null}
        {info ? <Notice tone="success">{info}</Notice> : null}

        {showSignedIn && status === 'authenticated' ? (
          <div className="space-y-4">
            <Notice tone="info">{fmt(t.login.alreadySignedIn, { name: displayName })}</Notice>
            <div className="flex flex-col gap-3 sm:flex-row">
              <a href={next} className={`${primaryButtonClass} flex-1`}>
                {t.login.continue}
              </a>
              <button type="button" onClick={() => void signOut().then(() => setShowSignedIn(false))} className={`${secondaryButtonClass} flex-1`}>
                {t.login.signOut}
              </button>
            </div>
          </div>
        ) : status === 'loading' || (status === 'authenticated' && !error) ? (
          <p className="text-sm font-bold text-stone-500 dark:text-stone-400" role="status">
            {dict.common.loading}
          </p>
        ) : !anyMethod ? (
          <Notice tone="info">{t.login.noMethods}</Notice>
        ) : (
          <>
            {passwordOn ? (
              <form onSubmit={onPasswordSubmit} noValidate className="space-y-5">
                <FormField
                  label={identifierLabel}
                  name="identifier"
                  type={emailOn && !usernameOn ? 'email' : 'text'}
                  autoComplete={usernameOn ? 'username' : 'email'}
                  autoCapitalize="none"
                  spellCheck={false}
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  required
                />
                <FormField
                  label={t.common.password}
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  toggleLabels={{ show: t.common.passwordShow, hide: t.common.passwordHide }}
                  required
                />
                <div className="flex justify-end">
                  <Link href={`/${lang}/obnova-hesla`} className={`text-sm ${linkClass}`}>
                    {t.login.forgot}
                  </Link>
                </div>
                <button type="submit" disabled={busy !== null} className={`${primaryButtonClass} w-full`}>
                  <LogIn size={16} aria-hidden="true" />
                  {busy === 'password' ? t.login.submitting : t.login.submit}
                </button>
              </form>
            ) : null}

            {methods?.magic_link ? (
              <>
                {passwordOn ? <Divider label={t.common.or} /> : null}
                <form onSubmit={onMagicSubmit} noValidate className="space-y-4">
                  <FormField
                    label={t.login.magicLinkTitle}
                    name="magic-email"
                    type="email"
                    autoComplete="email"
                    placeholder={t.common.email}
                    value={magicEmail}
                    onChange={(e) => setMagicEmail(e.target.value)}
                  />
                  <button type="submit" disabled={busy !== null} className={`${secondaryButtonClass} w-full`}>
                    <Mail size={16} aria-hidden="true" />
                    {busy === 'magic' ? t.login.magicLinkSending : t.login.magicLinkSubmit}
                  </button>
                </form>
              </>
            ) : null}

            {methods?.passkeys ? (
              <button type="button" onClick={onPasskey} disabled={busy !== null} className={`${secondaryButtonClass} w-full`}>
                <KeyRound size={16} aria-hidden="true" />
                {t.login.passkey}
              </button>
            ) : null}

            {methods?.google ? (
              <>
                {passwordOn || methods?.magic_link ? <Divider label={t.common.or} /> : null}
                <button type="button" onClick={onGoogle} disabled={busy !== null} className={`${secondaryButtonClass} w-full`}>
                  <GoogleMark />
                  {t.login.google}
                </button>
              </>
            ) : null}
          </>
        )}
      </div>
    </AuthCard>
  );
}

function Divider({ label }: { label: string }) {
  return (
    <div className="flex items-center gap-3 text-[11px] font-black uppercase tracking-[0.2em] text-stone-500 dark:text-stone-400" aria-hidden="true">
      <span className="h-0.5 flex-1 bg-black dark:bg-white" />
      {label}
      <span className="h-0.5 flex-1 bg-black dark:bg-white" />
    </div>
  );
}

function GoogleMark() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.4h6.5a5.6 5.6 0 0 1-2.4 3.7v3h3.9c2.3-2.1 3.5-5.2 3.5-8.8Z" />
      <path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.1 0-5.8-2.1-6.7-5H1.3v3.1A12 12 0 0 0 12 24Z" />
      <path fill="#FBBC05" d="M5.3 14.3a7.2 7.2 0 0 1 0-4.6V6.6h-4a12 12 0 0 0 0 10.8l4-3.1Z" />
      <path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.3 6.6l4 3.1c.9-2.8 3.6-4.9 6.7-4.9Z" />
    </svg>
  );
}
