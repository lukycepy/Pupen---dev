'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { KeyRound, Send } from 'lucide-react';
import AuthCard from '@/app/components/auth/AuthCard';
import FormField from '@/app/components/ui/FormField';
import Notice from '@/app/components/ui/Notice';
import { linkClass, primaryButtonClass, secondaryButtonClass } from '@/app/components/ui/formStyles';
import { useAuth } from '@/app/context/AuthContext';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { authErrorMessage } from '@/lib/auth-errors';
import { fmt } from '@/lib/format';
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '@/lib/legal';
import { EMAIL_RE } from '@/lib/site-settings';
import { getSupabase } from '@/lib/supabase';

/**
 * Obnova hesla ve dvou krocích:
 * 1. bez parametru: žádost o odkaz na e-mail (odpověď je vždy stejná, nelze zjistit, kdo má účet),
 * 2. `?krok=nove` (návrat přes /auth/callback): nastavení nového hesla v obnovené session.
 */
export default function ResetPasswordForm() {
  const lang = useLang();
  const dict = useDictionary();
  const t = dict.auth;
  const params = useSearchParams();
  const router = useRouter();
  const isNewStep = params.get('krok') === 'nove';

  const footer = (
    <Link href={`/${lang}/prihlaseni`} className={linkClass}>
      {t.common.backToLogin}
    </Link>
  );

  if (isNewStep) return <NewPasswordStep footer={footer} onRequestNew={() => router.replace(`/${lang}/obnova-hesla`)} />;

  return <RequestStep footer={footer} lang={lang} t={t} />;
}

function RequestStep({ footer, lang, t }: { footer: React.ReactNode; lang: string; t: ReturnType<typeof useDictionary>['auth'] }) {
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const value = email.trim();
    if (!EMAIL_RE.test(value)) {
      setError(t.common.emailInvalid);
      return;
    }
    setBusy(true);
    try {
      const nextPath = `/${lang}/obnova-hesla?krok=nove`;
      const { error: resetError } = await getSupabase().auth.resetPasswordForEmail(value, {
        redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(nextPath)}`,
      });
      if (resetError && (resetError.status === 429 || resetError.code?.startsWith('over_'))) {
        setError(authErrorMessage(resetError, t));
        return;
      }
      setSent(true);
    } catch (err) {
      setError(authErrorMessage(err, t));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthCard badge={t.reset.badge} title={t.reset.title} subtitle={t.reset.subtitle} footer={footer}>
      {sent ? (
        <Notice tone="success">{t.reset.sent}</Notice>
      ) : (
        <form onSubmit={onSubmit} noValidate className="space-y-5">
          {error ? <Notice tone="error">{error}</Notice> : null}
          <FormField label={t.common.email} name="email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          <button type="submit" disabled={busy} className={`${primaryButtonClass} w-full`}>
            <Send size={16} aria-hidden="true" />
            {busy ? t.reset.submitting : t.reset.submit}
          </button>
        </form>
      )}
    </AuthCard>
  );
}

function NewPasswordStep({ footer, onRequestNew }: { footer: React.ReactNode; onRequestNew: () => void }) {
  const lang = useLang();
  const dict = useDictionary();
  const t = dict.auth;
  const { status } = useAuth();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password.length < PASSWORD_MIN_LENGTH) return setError(fmt(t.register.passwordTooShort, { min: PASSWORD_MIN_LENGTH }));
    if (password.length > PASSWORD_MAX_LENGTH) return setError(fmt(t.register.passwordTooLong, { max: PASSWORD_MAX_LENGTH }));
    if (password !== confirm) return setError(t.register.passwordMismatch);
    setBusy(true);
    try {
      const { error: updateError } = await getSupabase().auth.updateUser({ password });
      if (updateError) {
        setError(authErrorMessage(updateError, t));
        return;
      }
      setSaved(true);
      setPassword('');
      setConfirm('');
    } catch (err) {
      setError(authErrorMessage(err, t));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthCard badge={t.reset.badge} title={t.reset.newTitle} subtitle={status === 'authenticated' && !saved ? t.reset.newSubtitle : undefined} footer={footer}>
      {status === 'loading' ? (
        <p className="text-sm font-bold text-stone-500 dark:text-stone-400" role="status">
          {dict.common.loading}
        </p>
      ) : saved ? (
        <div className="space-y-5">
          <Notice tone="success">{t.reset.saved}</Notice>
          <a href={`/${lang}`} className={`${primaryButtonClass} w-full`}>
            {t.reset.continue}
          </a>
        </div>
      ) : status === 'anonymous' ? (
        <div className="space-y-5">
          <Notice tone="error">{t.common.callbackError}</Notice>
          <button type="button" onClick={onRequestNew} className={`${secondaryButtonClass} w-full`}>
            {t.reset.requestNew}
          </button>
        </div>
      ) : (
        <form onSubmit={onSubmit} noValidate className="space-y-5">
          {error ? <Notice tone="error">{error}</Notice> : null}
          <FormField
            label={t.reset.newPassword}
            name="new-password"
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            hint={fmt(t.register.passwordHint, { min: PASSWORD_MIN_LENGTH })}
            toggleLabels={{ show: t.common.passwordShow, hide: t.common.passwordHide }}
            required
          />
          <FormField
            label={t.reset.newPasswordConfirm}
            name="new-password-confirm"
            type="password"
            autoComplete="new-password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            toggleLabels={{ show: t.common.passwordShow, hide: t.common.passwordHide }}
            required
          />
          <button type="submit" disabled={busy} className={`${primaryButtonClass} w-full`}>
            <KeyRound size={16} aria-hidden="true" />
            {busy ? t.reset.saving : t.reset.save}
          </button>
        </form>
      )}
    </AuthCard>
  );
}
