'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Lock, Leaf, ShieldCheck, Mail, Key, ArrowRight, Fingerprint } from 'lucide-react';
import { browserSupportsWebAuthn, startAuthentication } from '@simplewebauthn/browser';
import { supabase } from '@/lib/supabase';
import { getDictionary } from '@/lib/get-dictionary';
import Link from 'next/link';
import InlinePulse from '@/app/components/InlinePulse';
import PasswordField from '@/app/components/PasswordField';
import Image from 'next/image';
import ClientOnly from '@/app/components/ClientOnly';
import type { Dictionary } from '@/lib/dictionary-types';

interface LoginPageClientProps {
  lang: string;
}

type LoginCopy = Partial<Dictionary['auth']['login']>;

function getLoginErrorMessage(loginError: { message?: string | null; status?: number | null } | null | undefined, fallback: string, offline: string) {
  if (!loginError) return fallback;
  const message = String(loginError.message || '').toLowerCase();
  const status = Number(loginError.status || 0);
  if (status === 0 || message.includes('fetch failed') || message.includes('failed to fetch')) {
    return offline;
  }
  if (message.includes('invalid login credentials') || message.includes('invalid_credentials')) {
    return fallback;
  }
  return String(loginError.message || fallback);
}

async function resolveLoginEmail(email: string) {
  try {
    const res = await fetch('/api/auth/resolve-login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    });
    const json = await res.json().catch(() => ({}));
    const resolved = String(json?.email || '').trim().toLowerCase();
    return resolved || String(email || '').trim().toLowerCase();
  } catch {
    return String(email || '').trim().toLowerCase();
  }
}

async function fetchEffectiveProfile(token: string) {
  const endpoint = "/api/auth/me-profile";
  let res: Response;
  try {
    res = await fetch(endpoint, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    });
  } catch (netErr: any) {
    throw new Error(`[CHYBA SÍTĚ | ${endpoint} | fetchEffectiveProfile] Síťový požadavek na načtení profilu selhal: ${netErr?.message || String(netErr)} | tokenLen=${token?.length || 0}`);
  }
  const rawText = await res.text().catch(() => "");
  let json: any = {};
  try { json = rawText ? JSON.parse(rawText) : {}; } catch {}
  if (!res.ok) {
    const serverMsg = json?.error || json?.message || rawText || "Prázdná chybová odpověď serveru";
    throw new Error(`[HTTP ${res.status} ${res.statusText || ""} | ${endpoint} | fetchEffectiveProfile] Server odmítl načtení profilu. Detail: ${serverMsg} | tokenLen=${token?.length || 0}`);
  }
  return json?.profile || null;
}

/** Statický zástupce formuláře (SSR + první render) – stejné rozměry, žádné inputy. */
function LoginFormSkeleton() {
  return (
    <div className="space-y-4 text-left" aria-busy="true" aria-live="polite">
      {[0, 1].map((i) => (
        <div key={i} className="space-y-1">
          <div className="h-3 w-16 rounded bg-stone-200 dark:bg-stone-800 mx-1" />
          <div className="h-[60px] w-full rounded-2xl border-2 border-black/20 dark:border-white/20 bg-white dark:bg-black" />
        </div>
      ))}
      <div className="h-4" />
      <div className="h-[52px] w-full rounded-2xl bg-green-600/80 mt-4" />
    </div>
  );
}

export default function LoginPageClient({ lang }: LoginPageClientProps) {
  const turnstileSiteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || '';
  const googleAuthEnabled = process.env.NEXT_PUBLIC_GOOGLE_AUTH_ENABLED === 'true' || process.env.NEXT_PUBLIC_ENABLE_GOOGLE_AUTH === 'true';
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mfa, setMfa] = useState<{ factorId: string; challengeId: string } | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [adminMfaEnroll, setAdminMfaEnroll] = useState(false);
  const [adminMfaEnrollQr, setAdminMfaEnrollQr] = useState('');
  const [adminMfaFactorId, setAdminMfaFactorId] = useState('');
  const [adminMfaEnrollCode, setAdminMfaEnrollCode] = useState('');
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [loading, setLoading] = useState(false);
  const [captchaToken, setCaptchaToken] = useState('');
  const [dict, setDict] = useState<Dictionary | null>(null);
  const [showRoleSelection, setShowRoleSelection] = useState(false);
  const [passkeyBusy, setPasskeyBusy] = useState(false);
  const [passkeySupported, setPasskeySupported] = useState(false);
  const handleRedirectRef = useRef<((profile: any, email?: string, method?: string) => Promise<void>) | null>(null);
  
  const router = useRouter();

  const logSecurity = useCallback(async (event: string, details: any) => {
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) return;
      await fetch('/api/auth/security-log', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ event, details }),
      });
    } catch {}
  }, []);

  useEffect(() => {
    setPasskeySupported(browserSupportsWebAuthn());
  }, []);

  useEffect(() => {
    async function loadDict() {
      const d = await getDictionary(lang);
      setDict(d || {});
    }
    loadDict();
  }, [lang]);

  useEffect(() => {
    if (!turnstileSiteKey) return;
    const w: any = window as any;
    let cancelled = false;
    const render = () => {
      if (cancelled) return;
      const el = document.getElementById('turnstile-login');
      if (!el) return;
      if ((el as any).__rendered) return;
      if (!w.turnstile) return;
      (el as any).__rendered = true;
      w.turnstile.render(el, {
        sitekey: turnstileSiteKey,
        callback: (t: string) => setCaptchaToken(String(t || '')),
        'expired-callback': () => setCaptchaToken(''),
        'error-callback': () => setCaptchaToken(''),
      });
    };

    if (w.turnstile) {
      render();
      return () => {
        cancelled = true;
      };
    }

    const existing = document.querySelector('script[data-turnstile="1"]') as HTMLScriptElement | null;
    if (existing) {
      existing.addEventListener('load', render);
      return () => {
        cancelled = true;
        existing.removeEventListener('load', render);
      };
    }

    const s = document.createElement('script');
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    s.async = true;
    s.defer = true;
    s.dataset.turnstile = '1';
    s.addEventListener('load', render);
    document.head.appendChild(s);
    return () => {
      cancelled = true;
      s.removeEventListener('load', render);
    };
  }, [turnstileSiteKey]);

  useEffect(() => {
    const checkSession = async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (session) {
        try {
          const token = session.access_token;
          const res = await fetch('/api/auth/me-profile', { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' });
          const json = await res.json().catch(() => ({}));
          const profile = res.ok ? (json?.profile || null) : null;
          await handleRedirectRef.current?.(profile, session.user.email, 'session');
        } catch {
          await handleRedirectRef.current?.(null, session.user.email, 'session');
        }
      }
    };
    checkSession();
  }, []);

  const startAdminMfaEnroll = useCallback(async () => {
    const authAny: any = supabase.auth as any;
    if (!authAny?.mfa?.enroll) {
      setError(lang === 'cs' ? '2FA není podporováno.' : '2FA not supported.');
      return;
    }
    setAdminMfaEnroll(true);
    setLoading(true);
    setError('');
    setInfo('');
    try {
      const enroll = async (friendlyName?: string) => {
        const payload: any = { factorType: 'totp' };
        if (friendlyName) payload.friendlyName = friendlyName;
        return await authAny.mfa.enroll(payload);
      };

      let res = await enroll('Pupen.org');
      if (res?.error) {
        const msg = String(res.error?.message || '');
        if (msg.toLowerCase().includes('friendly name') && msg.toLowerCase().includes('already exists')) {
          res = await enroll(`Pupen.org ${Date.now()}`);
        }
      }
      if (res?.error) throw res.error;
      const factorId = String(res?.data?.id || '');
      const rawUri = String(res?.data?.totp?.uri || res?.data?.totp?.qr_code || '');
      if (!factorId || !rawUri) throw new Error('Enroll failed');

      const { data: sessionData } = await supabase.auth.getSession();
      const account = String(sessionData.session?.user?.email || email || '').trim();

      let uri = rawUri;
      try {
        const u = new URL(rawUri);
        if (u.protocol === 'otpauth:') {
          const type = u.hostname || 'totp';
          u.searchParams.set('issuer', 'Pupen.org');
          const label = account ? `Pupen.org:${account}` : 'Pupen.org';
          u.pathname = `/${type}/${encodeURIComponent(label)}`;
          uri = u.toString();
        }
      } catch {
        uri = rawUri;
      }
      setAdminMfaFactorId(factorId);
      const QRCode: any = await import('qrcode');
      const qr = await QRCode.toDataURL(uri, { margin: 1, width: 320 });
      setAdminMfaEnrollQr(qr);
      setAdminMfaEnrollCode('');
      setInfo(lang === 'cs' ? 'Admin účet vyžaduje 2FA. Naskenujte QR a ověřte kód.' : 'Admin accounts require 2FA. Scan QR and verify code.');
    } catch (e: any) {
      const msg = String(e?.message || '');
      if (msg.toLowerCase().includes('friendly name') && msg.toLowerCase().includes('already exists')) {
        setError(lang === 'cs' ? '2FA už je pro tento účet rozpracované. Pokud nemáte přístup k authenticatoru, požádejte správce o reset 2FA.' : '2FA is already set up for this account. If you cannot access your authenticator, ask an admin to reset 2FA.');
      } else {
        setError(msg || (lang === 'cs' ? 'Chyba' : 'Error'));
      }
      setAdminMfaEnroll(false);
      setAdminMfaEnrollQr('');
      setAdminMfaFactorId('');
      setAdminMfaEnrollCode('');
    } finally {
      setLoading(false);
    }
  }, [email, lang]);

  const verifyAdminMfaEnroll = async (e: React.FormEvent) => {
    e.preventDefault();
    const authAny: any = supabase.auth as any;
    if (!adminMfaFactorId) return;
    setLoading(true);
    setError('');
    setInfo('');
    try {
      const ch = await authAny?.mfa?.challenge?.({ factorId: adminMfaFactorId });
      const challengeId = String(ch?.data?.id || ch?.data?.challengeId || '');
      if (!challengeId) throw new Error('Challenge failed');
      const res = await authAny?.mfa?.verify?.({ factorId: adminMfaFactorId, challengeId, code: adminMfaEnrollCode });
      if (res?.error) throw res.error;

      setAdminMfaEnroll(false);
      setAdminMfaEnrollQr('');
      setAdminMfaFactorId('');
      setAdminMfaEnrollCode('');

      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      const user = sessionData.session?.user;
      if (!user || !token) throw new Error(`[CHYBA RELACE | supabase.auth.getSession] Chybí aktivní session, user nebo access_token po přihlášení. hasUser=${Boolean(user)}, hasToken=${Boolean(token)}`);
      const profile = await fetchEffectiveProfile(token);
      await handleRedirect(profile, user.email || undefined, 'mfa_enroll');
    } catch (e: any) {
      setError(e?.message || (lang === 'cs' ? 'Chyba' : 'Error'));
    } finally {
      setLoading(false);
    }
  };

  const ensureAdminAal2 = useCallback(async (profile: any, email?: string, method?: string) => {
    const hasAdmin = !!(profile?.has_admin_access || profile?.is_admin || profile?.can_manage_admins);
    if (!hasAdmin) return true;
    // 2FA se vynucuje jen při zapnuté politice „Vyžadovat 2FA pro všechny admin role“ (výchozí vypnuto).
    try {
      const pol = await fetch('/api/auth/security-policy', { cache: 'no-store' }).then((r) => r.json());
      if (!pol?.requireAdmin2fa) return true;
    } catch {
      return true;
    }

    const authAny: any = supabase.auth as any;
    const mfaAny: any = authAny?.mfa;
    if (!mfaAny) return true;

    try {
      const aal = await mfaAny.getAuthenticatorAssuranceLevel?.();
      const current = String(aal?.data?.currentLevel || aal?.data?.current_level || '');
      if (current === 'aal2') return true;
    } catch {}

    try {
      const factorsRes = await mfaAny.listFactors?.();
      const totp = factorsRes?.data?.totp || [];
      const all = factorsRes?.data?.all || [];
      const webauthn = factorsRes?.data?.webauthn || (Array.isArray(all) ? all.filter((f: any) => f?.factor_type === 'webauthn') : []);
      const verifiedWeb = Array.isArray(webauthn) ? webauthn.find((f: any) => f?.status === 'verified') : null;
      const verifiedTotp = Array.isArray(totp) ? totp.find((f: any) => f?.status === 'verified') : null;

      if (verifiedWeb?.id && mfaAny?.webauthn?.authenticate) {
        try {
          const r = await mfaAny.webauthn.authenticate({ factorId: String(verifiedWeb.id) });
          if (r?.error) throw r.error;
          return true;
        } catch (e: any) {
          setError(e?.message || (lang === 'cs' ? 'Admin účet vyžaduje 2FA.' : 'Admin accounts require 2FA.'));
          setLoading(false);
          return false;
        }
      }

      if (!verifiedTotp?.id) {
        await startAdminMfaEnroll();
        return false;
      }
      const factorId = String(verifiedTotp.id);
      const ch = await mfaAny.challenge?.({ factorId });
      const challengeId = String(ch?.data?.id || ch?.data?.challengeId || '');
      if (!challengeId) throw new Error('Challenge failed');
      setMfa({ factorId, challengeId });
      setMfaCode('');
      setError(lang === 'cs' ? 'Admin účet vyžaduje 2FA.' : 'Admin accounts require 2FA.');
      await logSecurity('LOGIN_NO_ACCESS', { method: method || 'session', reason: 'admin_requires_2fa' });
      setLoading(false);
      return false;
    } catch {
      await startAdminMfaEnroll();
      return false;
    }
  }, [lang, logSecurity, startAdminMfaEnroll]);

  const handleRedirect = useCallback(async (profile: any, email?: string, method?: string) => {
    const isSuperAdmin = !!profile?.can_manage_admins;
    const hasAdmin = !!(profile?.has_admin_access || profile?.is_admin || profile?.can_manage_admins);
    const hasMember = !!(
      profile?.has_member_access ||
      profile?.is_member ||
      profile?.is_admin ||
      profile?.can_manage_admins ||
      profile?.can_view_member_portal ||
      profile?.can_edit_member_portal ||
      isSuperAdmin
    );

    if (hasAdmin) {
      const ok = await ensureAdminAal2(profile, email, method);
      if (!ok) return;
    }

    if (hasAdmin && hasMember) {
      setShowRoleSelection(true);
      await logSecurity('LOGIN_SUCCESS', { method: method || 'session', outcome: 'multi' });
      setLoading(false);
    } else if (hasAdmin) {
      await logSecurity('LOGIN_SUCCESS', { method: method || 'session', outcome: 'admin' });
      setLoading(false);
      router.replace(`/${lang}/admin/dashboard`);
    } else if (hasMember) {
      await logSecurity('LOGIN_SUCCESS', { method: method || 'session', outcome: 'member' });
      setLoading(false);
      router.replace(`/${lang}/clen`);
    } else {
      setError((dict?.auth?.login?.noAccess as string) || (lang === 'cs' ? 'Váš účet nemá přístup do chráněných sekcí.' : 'Your account has no access to protected sections.'));
      await logSecurity('LOGIN_NO_ACCESS', { method: method || 'session' });
      supabase.auth.signOut();
      setLoading(false);
    }
  }, [dict?.auth?.login?.noAccess, ensureAdminAal2, lang, logSecurity, router]);
  handleRedirectRef.current = handleRedirect;

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    setInfo('');

    try {
      const guard = await fetch('/api/auth/login-guard', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(turnstileSiteKey ? { token: captchaToken } : {}),
      });
      if (!guard.ok) {
        const j = await guard.json().catch(() => ({}));
        if (guard.status === 400) {
          setError(lang === 'cs' ? 'Ověřte, že nejste robot.' : 'Please verify you are not a robot.');
          setLoading(false);
          return;
        }
        if (guard.status === 403) {
          setError(String(j?.error || (lang === 'cs' ? 'Zakázaný požadavek.' : 'Forbidden request.')));
          setLoading(false);
          return;
        }
        if (guard.status !== 429) {
          setError(String(j?.error || (lang === 'cs' ? 'Chyba ověření přihlášení.' : 'Login guard error.')));
          setLoading(false);
          return;
        }
        const retryAfterSecRaw = Number(guard.headers.get('Retry-After') || 0);
        const retryAfterMs = Number(j?.retryAfterMs || 0);
        const sec = retryAfterSecRaw || (retryAfterMs ? Math.ceil(retryAfterMs / 1000) : 60);
        setError(lang === 'cs' ? `Příliš mnoho pokusů. Zkuste to za ${sec}s.` : `Too many attempts. Try again in ${sec}s.`);
        setLoading(false);
        return;
      }
    } catch {}

    const resolvedEmail = await resolveLoginEmail(email);
    const { data, error: loginError } = await supabase.auth.signInWithPassword({
      email: resolvedEmail,
      password,
    });

    if (loginError) {
      setError(
        getLoginErrorMessage(
          loginError,
          (dict?.auth?.login?.loginError as string) || (lang === 'cs' ? 'Chyba přihlášení. Zkontrolujte údaje.' : 'Login error. Please check your credentials.'),
          lang === 'cs' ? 'Přihlášení teď nemůže kontaktovat server. Zkuste to znovu za chvíli.' : 'Login cannot reach the server right now. Please try again shortly.',
        ),
      );
      setLoading(false);
    } else if ((data as any)?.mfa && !(data as any)?.session) {
      try {
        const anyData: any = data as any;
        const factors = anyData?.mfa?.factors || anyData?.mfa?.availableFactors || [];
        const factorId = String(anyData?.mfa?.factorId || factors?.[0]?.id || '');
        if (!factorId) throw new Error((dict?.auth?.login?.mfaRequired as string) || (lang === 'cs' ? 'Vyžadováno 2FA.' : '2FA required.'));
        const authAny: any = supabase.auth as any;
        const ch = await authAny?.mfa?.challenge?.({ factorId });
        const challengeId = String(ch?.data?.id || ch?.data?.challengeId || '');
        if (!challengeId) throw new Error((dict?.auth?.login?.mfaRequired as string) || (lang === 'cs' ? 'Vyžadováno 2FA.' : '2FA required.'));
        setMfa({ factorId, challengeId });
        setLoading(false);
      } catch {
        setError((dict?.auth?.login?.mfaRequired as string) || (lang === 'cs' ? 'Vyžadováno 2FA.' : '2FA required.'));
        setLoading(false);
      }
    } else if (data.user) {
      try {
        const { data: sessionData } = await supabase.auth.getSession();
        const token = sessionData.session?.access_token;
        if (!token) throw new Error('Unauthorized');
        const res = await fetch('/api/auth/me-profile', { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(String(json?.error || 'Chyba'));
        await handleRedirect(json?.profile || null, data.user.email, 'password');
      } catch (e: any) {
        setError(e?.message || (lang === 'cs' ? 'Chyba' : 'Error'));
        setLoading(false);
      }
    }
  };

  const handleMfaVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      if (!mfa) throw new Error('Missing MFA');
      const authAny: any = supabase.auth as any;
      const res = await authAny?.mfa?.verify?.({ factorId: mfa.factorId, challengeId: mfa.challengeId, code: mfaCode });
      if (res?.error) throw res.error;
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      const user = sessionData.session?.user;
      if (!user || !token) throw new Error(`[CHYBA RELACE | supabase.auth.getSession] Chybí aktivní session, user nebo access_token po přihlášení. hasUser=${Boolean(user)}, hasToken=${Boolean(token)}`);
      const profile = await fetchEffectiveProfile(token);
      setMfa(null);
      setMfaCode('');
      await handleRedirect(profile, user.email || undefined, 'mfa');
    } catch (e: any) {
      setError(e?.message || (lang === 'cs' ? 'Chyba' : 'Error'));
      setLoading(false);
    }
  };

  const handlePasskeyLogin = async () => {
    const pk = dict?.passkeys;
    if (!browserSupportsWebAuthn()) {
      setError(pk?.loginUnsupported || (lang === 'cs' ? 'Tento prohlížeč nepodporuje Passkeys.' : 'This browser does not support passkeys.'));
      return;
    }
    const failMsg = pk?.loginFailed || (lang === 'cs' ? 'Přihlášení pomocí Passkey se nezdařilo.' : 'Passkey sign-in failed.');
    setError('');
    setInfo('');
    setPasskeyBusy(true);
    setLoading(true);
    try {
      const optRes = await fetch('/api/auth/passkeys/login/options', { method: 'POST', cache: 'no-store' });
      const opt = await optRes.json().catch(() => ({}));
      if (optRes.status === 429) throw new Error(pk?.tooManyRequests || failMsg);
      if (!optRes.ok || !opt?.options || !opt?.challengeId) throw new Error(failMsg);

      let assertion;
      try {
        assertion = await startAuthentication({ optionsJSON: opt.options });
      } catch (e: any) {
        const name = String(e?.name || '');
        if (name === 'NotAllowedError' || name === 'AbortError') throw new Error(pk?.loginCancelled || failMsg);
        throw new Error(failMsg);
      }

      const verRes = await fetch('/api/auth/passkeys/login/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ challengeId: opt.challengeId, response: assertion }),
        cache: 'no-store',
      });
      const ver = await verRes.json().catch(() => ({}));
      if (verRes.status === 429) throw new Error(pk?.tooManyRequests || failMsg);
      if (verRes.status === 403) throw new Error(String(ver?.error || '') === 'Banned' ? (lang === 'cs' ? 'Přístup je zablokován.' : 'Access is blocked.') : failMsg);
      if (!verRes.ok || !ver?.session?.access_token || !ver?.session?.refresh_token) throw new Error(failMsg);

      const { data: setData, error: setErr } = await supabase.auth.setSession({
        access_token: String(ver.session.access_token),
        refresh_token: String(ver.session.refresh_token),
      });
      if (setErr || !setData.session) throw new Error(failMsg);

      const profile = await fetchEffectiveProfile(setData.session.access_token);
      await handleRedirect(profile, setData.session.user?.email || undefined, 'passkey');
    } catch (e: any) {
      setError(e?.message || failMsg);
      setLoading(false);
    } finally {
      setPasskeyBusy(false);
    }
  };

  const lm = (dict as any)?.loginMethods as Record<string, string> | undefined;

  /** Magic link: jen pro existující účty (shouldCreateUser: false); e-mail lze zadat i jako uživatelské jméno. */
  const handleMagicLink = async () => {
    setError('');
    setInfo('');
    setLoading(true);
    try {
      const resolved = await resolveLoginEmail(email);
      if (!resolved.includes('@')) throw new Error(lm?.magicLinkInvalid || (lang === 'cs' ? 'Zadejte e-mail nebo existující uživatelské jméno.' : 'Enter an email or an existing username.'));
      const origin = window.location.origin;
      await supabase.auth.signInWithOtp({ email: resolved, options: { shouldCreateUser: false, emailRedirectTo: `${origin}/${lang}/login` } });
      // Stejná odpověď pro existující i neexistující účet (bez enumerace).
      setInfo(lm?.magicLinkSent || (lang === 'cs' ? 'Pokud účet existuje, poslali jsme na e-mail přihlašovací odkaz.' : 'If the account exists, we have emailed you a sign-in link.'));
      await logSecurity('LOGIN_MAGIC_LINK_REQUESTED', { method: 'magic_link' });
    } catch (e: any) {
      setError(String(e?.message || 'Error'));
    } finally {
      setLoading(false);
    }
  };

  const handleGoogle = async () => {
    if (!googleAuthEnabled) return;
    setError('');
    setLoading(true);
    try {
      try {
        const guard = await fetch('/api/auth/login-guard', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(turnstileSiteKey ? { token: captchaToken } : {}),
        });
        if (!guard.ok) {
          if (guard.status === 400) {
            setError(lang === 'cs' ? 'Ověřte, že nejste robot.' : 'Please verify you are not a robot.');
            setLoading(false);
            return;
          }
          const j = await guard.json().catch(() => ({}));
          if (guard.status === 403) {
            setError(String(j?.error || (lang === 'cs' ? 'Zakázaný požadavek.' : 'Forbidden request.')));
            setLoading(false);
            return;
          }
          if (guard.status !== 429) {
            setError(String(j?.error || (lang === 'cs' ? 'Chyba ověření přihlášení.' : 'Login guard error.')));
            setLoading(false);
            return;
          }
          const retryAfterSecRaw = Number(guard.headers.get('Retry-After') || 0);
          const retryAfterMs = Number(j?.retryAfterMs || 0);
          const sec = retryAfterSecRaw || (retryAfterMs ? Math.ceil(retryAfterMs / 1000) : 60);
          setError(lang === 'cs' ? `Příliš mnoho pokusů. Zkuste to za ${sec}s.` : `Too many attempts. Try again in ${sec}s.`);
          setLoading(false);
          return;
        }
      } catch {}

      const origin = window.location.origin;
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: `${origin}/${lang}/login` },
      });
      if (error) throw error;
    } catch (e: any) {
      setError(e?.message || (lang === 'cs' ? 'Chyba' : 'Error'));
      setLoading(false);
    }
  };

  if (showRoleSelection) {
    const t: LoginCopy = dict?.auth?.login ?? {};
    return (
      <div className="min-h-screen flex items-center justify-center bg-white dark:bg-black p-6">
        <div className="bg-white dark:bg-black p-12 rounded-[3rem] w-full max-w-lg text-center border-2 border-black dark:border-white animate-in fade-in zoom-in duration-500">
          <div className="w-20 h-20 bg-green-50 dark:bg-green-950 text-green-600 dark:text-green-400 rounded-full flex items-center justify-center mx-auto mb-8 border-2 border-green-600 dark:border-green-400">
            <ShieldCheck size={40} />
          </div>
          <h1 className="text-3xl font-black text-black dark:text-white mb-2 tracking-tight">
            {t.rolePickTitle || (lang === 'cs' ? 'Vyberte sekci' : 'Select Section')}
          </h1>
          <p className="text-black dark:text-white/80 mb-10 font-medium">
            {t.rolePickSubtitle || (lang === 'cs' ? 'Máte přístup do více částí portálu Pupen.' : 'You have access to multiple parts of the Pupen portal.')}
          </p>
          
          <div className="grid gap-4">
            <button
              data-testid="role-select-admin"
              onClick={async () => {
                await logSecurity('LOGIN_SUCCESS', { method: 'session', outcome: 'admin' });
                router.push(`/${lang}/admin/dashboard`);
              }}
              className="group flex items-center justify-between p-6 bg-black dark:bg-white text-white dark:text-black rounded-[2rem] hover:bg-green-600 dark:hover:bg-green-600 hover:text-white dark:hover:text-white transition-all duration-300 border-2 border-black dark:border-white hover:border-green-600 dark:hover:border-green-600"
            >
              <div className="flex items-center gap-4">
                <div className="p-3 bg-white/10 dark:bg-black/10 rounded-xl border border-white/20 dark:border-black/20">
                  <Lock size={24} />
                </div>
                <div className="text-left">
                  <p className="font-black uppercase tracking-widest text-[10px] opacity-60">{t.roleAdminBadge || 'Control Panel'}</p>
                  <p className="text-xl font-bold">{t.roleAdminTitle || 'Pupen Control'}</p>
                </div>
              </div>
              <ArrowRight className="group-hover:translate-x-2 transition-transform" />
            </button>

            <button
              data-testid="role-select-member"
              onClick={async () => {
                await logSecurity('LOGIN_SUCCESS', { method: 'session', outcome: 'member' });
                router.push(`/${lang}/clen`);
              }}
              className="group flex items-center justify-between p-6 bg-white dark:bg-black text-black dark:text-white rounded-[2rem] border-2 border-black dark:border-white hover:border-green-500 hover:text-green-600 dark:hover:text-green-400 transition-all duration-300"
            >
              <div className="flex items-center gap-4">
                <div className="p-3 bg-white dark:bg-black rounded-xl group-hover:bg-green-50 dark:group-hover:bg-green-950 group-hover:text-green-600 dark:group-hover:text-green-400 transition-colors border-2 border-black dark:border-white group-hover:border-green-500">
                  <ShieldCheck size={24} />
                </div>
                <div className="text-left">
                  <p className="font-black uppercase tracking-widest text-[10px] text-stone-400 dark:text-stone-500">{t.roleMemberBadge || 'Member Section'}</p>
                  <p className="text-xl font-bold">{t.roleMemberTitle || (lang === 'cs' ? 'Členský portál' : 'Member Portal')}</p>
                </div>
              </div>
              <ArrowRight className="group-hover:translate-x-2 transition-transform" />
            </button>
          </div>

          <button 
            onClick={() => supabase.auth.signOut().then(() => setShowRoleSelection(false))}
            className="mt-10 text-black dark:text-white/80 font-bold hover:text-red-500 dark:hover:text-red-400 transition text-sm"
          >
            {t.logout || (lang === 'cs' ? 'Odhlásit se' : 'Log out')}
          </button>
        </div>
      </div>
    );
  }

  const t: LoginCopy = dict?.auth?.login ?? {};
  return (
    <div className="min-h-screen flex items-center justify-center bg-white dark:bg-black p-6">
      <div className="bg-white dark:bg-black p-12 rounded-[3rem] w-full max-w-md text-center border-2 border-black dark:border-white">
        <div className="flex justify-center mb-8">
          <div className="bg-green-50 dark:bg-green-950 p-5 rounded-full border-2 border-green-600 dark:border-green-400">
            <Leaf className="w-10 h-10 text-green-600 dark:text-green-400" />
          </div>
        </div>

        <h1 className="text-3xl font-black text-black dark:text-white mb-2 tracking-tight">
          {t.title || (lang === 'cs' ? 'Vítejte zpět' : 'Welcome back')}
        </h1>
        <p className="text-black dark:text-white/80 mb-10 font-medium">
          {t.subtitle || (lang === 'cs' ? 'Přihlášení do ekosystému Pupen' : 'Log in to the Pupen ecosystem')}
        </p>
        
        {/*
          Formulář (e-mail/heslo) se vykreslí až po hydrataci. Správci hesel a jiná rozšíření prohlížeče
          vkládají do polí přihlášení vlastní elementy ještě PŘED hydratací Reactu → server HTML ≠ klient
          → „Minified React error #418“ (args[]=HTML). SSR i první klientský render proto ukazují stejný
          statický skeleton bez inputů (není do čeho zasahovat), formulář naskočí hned po hydrataci.
        */}
        <ClientOnly fallback={<LoginFormSkeleton />}>
        <form onSubmit={adminMfaEnroll ? verifyAdminMfaEnroll : mfa ? handleMfaVerify : handleLogin} className="space-y-4 text-left">
          {adminMfaEnroll ? (
            <div className="space-y-4">
              <div className="text-[10px] font-black uppercase tracking-widest text-black dark:text-white px-1">
                {lang === 'cs' ? 'Nastavení 2FA pro admin účet' : 'Set up 2FA for admin account'}
              </div>
              {adminMfaEnrollQr ? (
                <div className="flex justify-center">
                  <Image src={adminMfaEnrollQr} alt="2FA QR" width={192} height={192} className="w-48 h-48 rounded-2xl border-2 border-black dark:border-white" unoptimized />
                </div>
              ) : null}
              <div className="space-y-1">
                <label className="text-[10px] font-black uppercase tracking-widest text-black dark:text-white px-1">
                  {t.mfaCodeLabel || (lang === 'cs' ? '2FA kód' : '2FA code')}
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={adminMfaEnrollCode}
                  onChange={(e) => setAdminMfaEnrollCode(e.target.value)}
                  className="w-full bg-white dark:bg-black border-2 border-black dark:border-white rounded-2xl px-4 py-4 font-bold text-black dark:text-white placeholder:text-stone-400 dark:placeholder:text-stone-500 focus:ring-2 focus:ring-green-500 transition outline-none"
                  placeholder="123456"
                />
                <div className="text-[9px] text-black dark:text-white/70 italic px-1">
                  {t.mfaHint || (lang === 'cs' ? 'Zadejte kód z autentizační aplikace.' : 'Enter code from your authenticator app.')}
                </div>
              </div>
              <button
                type="button"
                disabled={loading}
                onClick={async () => {
                  await supabase.auth.signOut();
                  setAdminMfaEnroll(false);
                  setAdminMfaEnrollQr('');
                  setAdminMfaFactorId('');
                  setAdminMfaEnrollCode('');
                }}
                className="w-full bg-white dark:bg-black text-black dark:text-white py-4 rounded-2xl font-black uppercase tracking-widest text-xs border-2 border-black dark:border-white hover:bg-green-50 dark:hover:bg-green-950 transition disabled:opacity-50"
              >
                {lang === 'cs' ? 'Zrušit' : 'Cancel'}
              </button>
            </div>
          ) : mfa ? (
            <div className="space-y-1">
              <label className="text-[10px] font-black uppercase tracking-widest text-black dark:text-white px-1">
                {t.mfaCodeLabel || (lang === 'cs' ? '2FA kód' : '2FA code')}
              </label>
              <input
                type="text"
                inputMode="numeric"
                value={mfaCode}
                onChange={(e) => setMfaCode(e.target.value)}
                className="w-full bg-white dark:bg-black border-2 border-black dark:border-white rounded-2xl px-4 py-4 font-bold text-black dark:text-white placeholder:text-stone-400 dark:placeholder:text-stone-500 focus:ring-2 focus:ring-green-500 transition outline-none"
                placeholder="123456"
              />
              <div className="text-[9px] text-black dark:text-white/70 italic px-1">
                {t.mfaHint || (lang === 'cs' ? 'Zadejte kód z autentizační aplikace.' : 'Enter code from your authenticator app.')}
              </div>
            </div>
          ) : (
            <>
              <div className="space-y-1">
                <label className="text-[10px] font-black uppercase tracking-widest text-black dark:text-white px-1">
                  {lm?.identifierLabel || t.emailLabel || (lang === 'cs' ? 'E-mail nebo uživatelské jméno' : 'Email or username')}
                </label>
                <div className="relative">
                  <Mail className="absolute left-4 top-1/2 -translate-y-1/2 text-stone-400 dark:text-stone-500" size={18} />
                  <input
                    type="text"
                    autoComplete="username"
                    autoCapitalize="none"
                    spellCheck={false}
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full bg-white dark:bg-black border-2 border-black dark:border-white rounded-2xl pl-12 pr-4 py-4 font-bold text-black dark:text-white placeholder:text-stone-400 dark:placeholder:text-stone-500 focus:ring-2 focus:ring-green-500 transition outline-none"
                    placeholder={t.emailPlaceholder || 'vas@email.cz'}
                  />
                </div>
              </div>
              <div className="space-y-1">
                <label className="text-[10px] font-black uppercase tracking-widest text-black dark:text-white px-1">
                  {t.passwordLabel || (lang === 'cs' ? 'Heslo' : 'Password')}
                </label>
                <div className="relative">
                  <Key className="absolute left-4 top-1/2 -translate-y-1/2 text-stone-400 dark:text-stone-500" size={18} />
                  <PasswordField
                    value={password}
                    onChange={setPassword}
                    required
                    placeholder={t.passwordPlaceholder || '••••••••'}
                    inputClassName="w-full bg-white dark:bg-black border-2 border-black dark:border-white rounded-2xl pl-12 pr-12 py-4 font-bold text-black dark:text-white placeholder:text-stone-400 dark:placeholder:text-stone-500 focus:ring-2 focus:ring-green-500 transition outline-none"
                    buttonClassName="absolute right-4 top-1/2 -translate-y-1/2 text-stone-400 dark:text-stone-500 hover:text-black dark:hover:text-white transition"
                    autoComplete="current-password"
                  />
                </div>
              </div>
              <div className="flex items-center justify-end">
                <button
                  type="button"
                  onClick={handleMagicLink}
                  disabled={loading || !email.trim()}
                  data-testid="login-magic-link"
                  className="mr-auto text-black dark:text-white/80 text-xs font-bold hover:text-green-600 dark:hover:text-green-400 transition disabled:opacity-40"
                >
                  {lm?.magicLink || (lang === 'en' ? 'Email me a sign-in link' : 'Poslat přihlašovací odkaz e-mailem')}
                </button>
                <Link href={`/${lang}/forgot`} className="text-black dark:text-white/80 text-xs font-bold hover:text-green-600 dark:hover:text-green-400 transition">
                  {t.forgotPassword || (lang === 'en' ? 'Forgot password?' : 'Zapomenuté heslo?')}
                </Link>
              </div>
            </>
          )}

          {error && (
            <div className="p-4 bg-red-50 dark:bg-red-950 rounded-2xl border-2 border-red-200 dark:border-red-800 animate-shake">
              <p className="text-red-600 dark:text-red-400 text-xs font-bold text-center">
                {error}
              </p>
            </div>
          )}
          {info && (
            <div className="p-4 bg-green-50 dark:bg-green-950 rounded-2xl border-2 border-green-200 dark:border-green-800">
              <p className="text-green-700 dark:text-green-400 text-xs font-bold text-center">{info}</p>
            </div>
          )}

          {!mfa && turnstileSiteKey ? (
            <div className="pt-1">
              <div id="turnstile-login" className="flex justify-center" />
            </div>
          ) : null}

          <button
            type="submit"
            disabled={loading}
            className="w-full bg-green-600 text-white py-4 rounded-2xl font-black uppercase tracking-widest text-xs hover:bg-green-700 transition border-2 border-green-600 hover:border-green-700 flex items-center justify-center gap-2 disabled:opacity-50 mt-4"
          >
            {loading ? <InlinePulse className="bg-white/80" size={14} /> : <Lock size={18} />}
            {mfa
              ? loading
                ? (t.mfaVerifying || (lang === 'cs' ? 'Ověřuji...' : 'Verifying...'))
                : (t.mfaVerify || (lang === 'cs' ? 'Ověřit' : 'Verify'))
              : loading
                ? (t.submitting || (lang === 'cs' ? 'Přihlašuji...' : 'Logging in...'))
                : (t.submit || (lang === 'cs' ? 'Přihlásit se' : 'Log in'))}
          </button>

          {!mfa && !adminMfaEnroll && (
            <div className="space-y-3">
              {passkeySupported ? (
                <>
                  <div className="flex items-center gap-3 pt-1" aria-hidden="true">
                    <div className="h-px flex-1 bg-black/20 dark:bg-white/20" />
                    <span className="text-[10px] font-black uppercase tracking-widest text-stone-400 dark:text-stone-500">
                      {dict?.passkeys?.loginDivider || (lang === 'cs' ? 'nebo' : 'or')}
                    </span>
                    <div className="h-px flex-1 bg-black/20 dark:bg-white/20" />
                  </div>
                  <button
                    type="button"
                    data-testid="login-passkey"
                    onClick={handlePasskeyLogin}
                    disabled={loading}
                    className="w-full bg-white dark:bg-black text-black dark:text-white py-4 rounded-2xl font-black uppercase tracking-widest text-xs border-2 border-black dark:border-white hover:bg-green-50 dark:hover:bg-green-950 transition disabled:opacity-50 flex items-center justify-center gap-2"
                  >
                    {passkeyBusy ? <InlinePulse size={14} /> : <Fingerprint size={18} />}
                    {passkeyBusy
                      ? (dict?.passkeys?.loginBusy || (lang === 'cs' ? 'Čekám na Passkey...' : 'Waiting for passkey...'))
                      : (dict?.passkeys?.loginButton || (lang === 'cs' ? 'Přihlásit se pomocí Passkey' : 'Sign in with a passkey'))}
                  </button>
                </>
              ) : null}
              {googleAuthEnabled ? (
                <button
                  type="button"
                  onClick={handleGoogle}
                  disabled={loading}
                  className="w-full bg-white dark:bg-black text-black dark:text-white py-4 rounded-2xl font-black uppercase tracking-widest text-xs border-2 border-black dark:border-white hover:bg-green-50 dark:hover:bg-green-950 transition disabled:opacity-50"
                >
                  {t.google || (lang === 'cs' ? 'Pokračovat s Google' : 'Continue with Google')}
                </button>
              ) : null}
            </div>
          )}
        </form>
        </ClientOnly>

        <div className="mt-10 pt-8 border-t border-black/20 dark:border-white/20">
          <Link href={`/${lang}/prihlaska`} className="text-black dark:text-white/80 text-sm font-bold hover:text-green-600 dark:hover:text-green-400 transition">
            {t.applyLink || (lang === 'cs' ? 'Ještě nemáte účet? Podat přihlášku' : 'No account yet? Apply here')}
          </Link>
        </div>
      </div>
    </div>
  );
}
