'use client';

import { isRealName } from '@/lib/real-name';
import React, { useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { UserPlus } from 'lucide-react';
import AuthCard from '@/app/components/auth/AuthCard';
import FormField from '@/app/components/ui/FormField';
import Notice from '@/app/components/ui/Notice';
import { checkboxClass, linkClass, primaryButtonClass } from '@/app/components/ui/formStyles';
import { usePublicSiteSettings } from '@/app/components/site/usePublicSiteSettings';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { writeAccessTokenCookie } from '@/lib/auth-cookie';
import { authErrorMessage } from '@/lib/auth-errors';
import { fmt } from '@/lib/format';
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, PRIVACY_POLICY_VERSION } from '@/lib/legal';
import { safeNextPath } from '@/lib/safe-redirect';
import { EMAIL_RE, USERNAME_RE } from '@/lib/site-settings';
import { getSupabase } from '@/lib/supabase';

type Errors = Partial<Record<'fullName' | 'username' | 'email' | 'password' | 'passwordConfirm' | 'privacy', string>>;

export default function RegisterForm() {
  const lang = useLang();
  const dict = useDictionary();
  const t = dict.auth;
  const params = useSearchParams();
  const next = safeNextPath(params.get('next'), `/${lang}`);

  const { data: settings } = usePublicSiteSettings();
  const emailOn = !!settings?.auth_methods.email_password;
  const usernameOn = !!settings?.auth_methods.username_password;
  const enabled = emailOn || usernameOn;
  // Když je zapnuté jen přihlášení jménem, bez jména by se uživatel nepřihlásil.
  const usernameRequired = usernameOn && !emailOn;

  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [passwordConfirm, setPasswordConfirm] = useState('');
  const [privacy, setPrivacy] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<'check-email' | 'signed-in' | null>(null);

  const validate = (): Errors => {
    const next: Errors = {};
    if (!fullName.trim()) next.fullName = t.register.nameRequired;
    else if (!isRealName(fullName)) next.fullName = t.register.nameInvalid;
    const uname = username.trim().toLowerCase();
    if (usernameOn && (uname || usernameRequired)) {
      if (!uname) next.username = t.common.required;
      else if (!USERNAME_RE.test(uname)) next.username = t.common.usernameInvalid;
    }
    if (!EMAIL_RE.test(email.trim())) next.email = t.common.emailInvalid;
    if (password.length < PASSWORD_MIN_LENGTH) next.password = fmt(t.register.passwordTooShort, { min: PASSWORD_MIN_LENGTH });
    else if (password.length > PASSWORD_MAX_LENGTH) next.password = fmt(t.register.passwordTooLong, { max: PASSWORD_MAX_LENGTH });
    if (passwordConfirm !== password) next.passwordConfirm = t.register.passwordMismatch;
    if (!privacy) next.privacy = t.register.privacyRequired;
    return next;
  };

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const found = validate();
    setErrors(found);
    if (Object.keys(found).length) return;

    setBusy(true);
    try {
      const uname = usernameOn ? username.trim().toLowerCase() : '';
      if (uname) {
        const res = await fetch(`/api/auth/username-available?u=${encodeURIComponent(uname)}`, { cache: 'no-store' });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) {
          setFormError(authErrorMessage({ code: body?.error, status: res.status }, t));
          return;
        }
        if (!body.available) {
          setErrors({ username: t.common.usernameTaken });
          return;
        }
      }

      const { data, error } = await getSupabase().auth.signUp({
        email: email.trim(),
        password,
        options: {
          data: {
            full_name: fullName.trim(),
            ...(uname ? { username: uname } : {}),
            privacy_policy_version: PRIVACY_POLICY_VERSION,
          },
          emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(`/${lang}/prihlaseni?next=${encodeURIComponent(next)}`)}`,
        },
      });
      if (error) {
        setFormError(authErrorMessage(error, t));
        return;
      }
      if (data.session) {
        writeAccessTokenCookie(data.session);
        setDone('signed-in');
      } else {
        setDone('check-email');
      }
      setPassword('');
      setPasswordConfirm('');
    } catch (err) {
      setFormError(authErrorMessage(err, t));
    } finally {
      setBusy(false);
    }
  };

  const footer = (
    <>
      {t.register.haveAccount}{' '}
      <Link href={`/${lang}/prihlaseni`} className={linkClass}>
        {t.register.loginLink}
      </Link>
    </>
  );

  if (done) {
    return (
      <AuthCard
        badge={t.register.badge}
        title={done === 'signed-in' ? t.register.signedInTitle : t.register.checkEmailTitle}
        footer={done === 'check-email' ? footer : null}
      >
        <div className="space-y-5">
          <Notice tone="success">{done === 'signed-in' ? t.register.signedIn : t.register.checkEmail}</Notice>
          {done === 'signed-in' ? (
            <a href={next} className={`${primaryButtonClass} w-full`}>
              {t.login.continue}
            </a>
          ) : null}
        </div>
      </AuthCard>
    );
  }

  return (
    <AuthCard badge={t.register.badge} title={t.register.title} subtitle={t.register.subtitle} footer={footer}>
      {!enabled ? (
        <Notice tone="info">{t.register.disabled}</Notice>
      ) : (
        <form onSubmit={onSubmit} noValidate className="space-y-5">
          {formError ? <Notice tone="error">{formError}</Notice> : null}
          <FormField
            label={t.common.fullName}
            name="full_name"
            autoComplete="name"
            maxLength={120}
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            error={errors.fullName}
            required
          />
          {usernameOn ? (
            <FormField
              label={usernameRequired ? t.common.username : t.common.usernameOptional}
              name="username"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              maxLength={32}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              hint={t.common.usernameHint}
              error={errors.username}
              required={usernameRequired}
            />
          ) : null}
          <FormField
            label={t.common.email}
            name="email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            error={errors.email}
            required
          />
          <FormField
            label={t.common.password}
            name="password"
            type="password"
            autoComplete="new-password"
            minLength={PASSWORD_MIN_LENGTH}
            maxLength={PASSWORD_MAX_LENGTH}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            hint={fmt(t.register.passwordHint, { min: PASSWORD_MIN_LENGTH })}
            error={errors.password}
            toggleLabels={{ show: t.common.passwordShow, hide: t.common.passwordHide }}
            required
          />
          <FormField
            label={t.register.passwordConfirm}
            name="password_confirm"
            type="password"
            autoComplete="new-password"
            maxLength={PASSWORD_MAX_LENGTH}
            value={passwordConfirm}
            onChange={(e) => setPasswordConfirm(e.target.value)}
            error={errors.passwordConfirm}
            toggleLabels={{ show: t.common.passwordShow, hide: t.common.passwordHide }}
            required
          />
          <div>
            <label className="flex items-start gap-3 text-sm font-medium text-black dark:text-white">
              <input
                type="checkbox"
                name="privacy_ack"
                checked={privacy}
                onChange={(e) => setPrivacy(e.target.checked)}
                aria-invalid={errors.privacy ? true : undefined}
                aria-describedby={errors.privacy ? 'privacy-error' : undefined}
                className={`${checkboxClass} mt-0.5`}
                required
              />
              <span>
                {t.register.privacyAckStart}{' '}
                <Link href={`/${lang}/ochrana-osobnich-udaju`} target="_blank" className={linkClass}>
                  {t.register.privacyAckLink}
                </Link>
                {t.register.privacyAckEnd}
              </span>
            </label>
            {errors.privacy ? (
              <p id="privacy-error" className="mt-2 text-xs font-bold text-red-600 dark:text-red-400">
                {errors.privacy}
              </p>
            ) : null}
          </div>
          <button type="submit" disabled={busy} className={`${primaryButtonClass} w-full`}>
            <UserPlus size={16} aria-hidden="true" />
            {busy ? t.register.submitting : t.register.submit}
          </button>
        </form>
      )}
    </AuthCard>
  );
}
