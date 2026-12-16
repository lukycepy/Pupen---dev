'use client';

import { track } from '@/lib/track-client';
import { teamMembers, teamSizeOk } from '@/lib/event-program';
import React, { useEffect, useId, useState } from 'react';
import Link from 'next/link';
import { Send, Ticket, Users } from 'lucide-react';
import FormField from '@/app/components/ui/FormField';
import Notice from '@/app/components/ui/Notice';
import { checkboxClass, inputClass, labelClass, linkClass, primaryButtonClass } from '@/app/components/ui/formStyles';
import { useAuth } from '@/app/context/AuthContext';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { ApiError, authFetch } from '@/lib/auth-fetch';
import { EMAIL_RE, formatDate, type PublicEvent } from '@/lib/content';
import { fmt } from '@/lib/format';
import {
  CODE_RE,
  PHONE_RE,
  REGISTRATION_HONEYPOT,
  REGISTRATION_LIMITS as L,
  customFieldLabel,
  emailDomainAllowed,
  formatCzk,
  memberEarlyAccess,
  ticketPath,
  type CustomAnswers,
  type RegistrationStatus,
  type RegistrationWindow,
} from '@/lib/registrations';

type Props = {
  newsletter?: boolean;
  event: Pick<
    PublicEvent,
    'slug' | 'capacity' | 'price_czk' | 'price_member_czk' | 'waitlist_enabled' | 'custom_fields' | 'registration_opens_at' | 'registration_closes_at' | 'registration_retention_days' | 'status' | 'registration_rules'
  >;
  window: RegistrationWindow;
  stats: { taken: number; waitlist: number } | null;
  /** Tajný token neveřejné akce (EVT-037), posílá se s registrací. */
  privateToken: string | null;
};

type Result = { status: RegistrationStatus; ticket_token: string; mailed: boolean };

/**
 * Registrace na akci (EVT-002/003/005/008/036/038/039, CUST-002). Funguje bez účtu; přihlášenému
 * se údaje předvyplní a platí členská cena. Honeypot je skrytý pro lidi i čtečky.
 */
export default function RegistrationPanel({ newsletter, event, window: regWindow, stats, privateToken }: Props) {
  const lang = useLang();
  const dict = useDictionary();
  const t = dict.eventsPage.registration;
  const { status: authStatus, user, profile } = useAuth();
  const ids = { consent: useId(), privacy: useId() };
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [answers, setAnswers] = useState<CustomAnswers>({});
  const [consent, setConsent] = useState(false);
  const [guests, setGuests] = useState(0);
  const [guestNames, setGuestNames] = useState('');
  const [teamName, setTeamName] = useState('');
  const [photoConsent, setPhotoConsent] = useState(false);
  const [optIn, setOptIn] = useState(false);
  const [code, setCode] = useState('');
  const [honeypot, setHoneypot] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [sending, setSending] = useState(false);
  const [serverError, setServerError] = useState('');
  const [result, setResult] = useState<Result | null>(null);
  const [prefilled, setPrefilled] = useState(false);

  // Předvyplnění pro přihlášeného člena (EVT-039), jen dokud uživatel pole sám nevyplnil.
  useEffect(() => {
    if (authStatus !== 'authenticated' || prefilled) return;
    const fullName = profile?.full_name || '';
    const mail = profile?.email || user?.email || '';
    if (!fullName && !mail) return;
    setName((v) => v || fullName);
    setEmail((v) => v || mail);
    setPrefilled(true);
  }, [authStatus, profile, user, prefilled]);

  const signedIn = authStatus === 'authenticated';
  const rules = event.registration_rules;
  const early = memberEarlyAccess(event, signedIn);
  const effectiveWindow: RegistrationWindow = regWindow === 'not_yet' && early ? 'open' : regWindow;
  const team = rules.team;
  const maxGuests = team ? 0 : (rules.max_guests ?? 0);
  // U týmu se počet míst odvodí ze jmen členů.
  const guestCount = team ? teamMembers(guestNames).length : guests;
  const seatsWanted = 1 + guestCount;
  const hasMemberPrice = event.price_member_czk !== null && event.price_member_czk !== event.price_czk;
  const myPrice = signedIn && event.price_member_czk !== null ? event.price_member_czk : event.price_czk;
  const free = event.price_czk === 0 && (event.price_member_czk === null || event.price_member_czk === 0);
  const spotsLeft = event.capacity && stats ? Math.max(0, event.capacity - stats.taken) : null;
  const isFull = event.status === 'sold_out' || spotsLeft === 0;
  const canRegister = effectiveWindow === 'open' && (!isFull || event.waitlist_enabled);

  const validate = () => {
    const next: Record<string, string> = {};
    if (name.trim().length < L.nameMin) next.name = t.nameError;
    if (!EMAIL_RE.test(email.trim())) next.email = t.emailError;
    if (phone.trim() && !PHONE_RE.test(phone.trim())) next.phone = t.phoneError;
    for (const f of event.custom_fields) {
      const v = answers[f.id];
      if (f.required && (f.type === 'checkbox' ? v !== true : !(typeof v === 'string' && v.trim()))) next[`f:${f.id}`] = t.required;
    }
    if (!emailDomainAllowed(email, rules.email_domains)) next.email = fmt(t.domainError, { domains: (rules.email_domains ?? []).join(', ') });
    if (rules.require_code && !CODE_RE.test(code.trim().toUpperCase())) next.code = t.codeRequired;
    if (code.trim() && !CODE_RE.test(code.trim().toUpperCase())) next.code = t.codeInvalid;
    if (rules.require_photo_consent && !photoConsent) next.photo = t.photoRequired;
    if (team && teamName.trim().length < 2) next.team = t.teamNameError;
    if (team && !teamSizeOk(team, guestCount)) next.members = fmt(t.teamSizeError, { min: team.min - 1, max: team.max - 1 });
    if (!consent) next.consent = t.consentError;
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setServerError('');
    if (!validate()) {
      setServerError(t.errorInvalid);
      return;
    }
    setSending(true);
    try {
      const custom: CustomAnswers = {};
      for (const f of event.custom_fields) {
        const v = answers[f.id];
        if (f.type === 'checkbox') custom[f.id] = v === true;
        else if (typeof v === 'string' && v.trim()) custom[f.id] = v.trim();
      }
      const res = await authFetch<Result>(`/api/public/events/${event.slug}/register`, {
        method: 'POST',
        body: JSON.stringify({
          full_name: name.trim(),
          email: email.trim(),
          phone: phone.trim(),
          custom_answers: custom,
          gdpr_consent: true,
          lang,
          guests: guestCount,
          ...(guestCount > 0 && guestNames.trim() ? { guest_names: team ? teamMembers(guestNames).join(', ') : guestNames.trim() } : {}),
          ...(team ? { team_name: teamName.trim() } : {}),
          ...(rules.require_photo_consent ? { photo_consent: photoConsent } : {}),
          ...(code.trim() ? { code: code.trim().toUpperCase() } : {}),
          ...(privateToken ? { token: privateToken } : {}),
          ...(optIn ? { newsletter: true } : {}),
          [REGISTRATION_HONEYPOT]: honeypot,
        }),
      });
      setResult(res);
      track('register_click');
    } catch (error) {
      const code = error instanceof ApiError ? error.code : 'server_error';
      const messages: Record<string, string> = {
        invalid_input: t.errorInvalid,
        already_registered: t.errorDuplicate,
        full: t.errorFull,
        registration_closed: t.errorClosed,
        registration_not_open: t.errorNotOpen,
        rate_limited: t.errorRateLimited,
        email_domain_not_allowed: fmt(t.domainError, { domains: (rules.email_domains ?? []).join(', ') }),
        too_many_guests: t.errorGuests,
        team_invalid: t.errorTeam,
        team_taken: t.errorTeamTaken,
        code_invalid: t.codeInvalid,
        code_required: t.codeRequired,
      };
      setServerError(messages[code] ?? t.errorServer);
    } finally {
      setSending(false);
    }
  };

  const capacityInfo = (
    <div className="space-y-2 text-sm font-bold text-black dark:text-white">
      <p className="flex items-center gap-2">
        <Users size={16} className="text-green-600 dark:text-green-400" aria-hidden="true" />
        {spotsLeft === null
          ? event.capacity
            ? fmt(t.spotsLeft, { count: event.capacity, capacity: event.capacity })
            : t.unlimited
          : isFull
            ? event.waitlist_enabled
              ? t.fullWaitlist
              : t.full
            : spotsLeft <= 5
              ? fmt(t.lastSpots, { count: spotsLeft })
              : fmt(t.spotsLeft, { count: spotsLeft, capacity: event.capacity ?? 0 })}
      </p>
      {event.capacity && stats && spotsLeft !== null ? (
        <div className="h-3 overflow-hidden rounded-full border-2 border-black dark:border-white" aria-hidden="true">
          <div className="h-full bg-green-600 dark:bg-green-500" style={{ width: `${Math.min(100, Math.round((stats.taken / event.capacity) * 100))}%` }} />
        </div>
      ) : null}
      {stats && stats.waitlist > 0 ? <p className="text-xs font-medium text-stone-600 dark:text-stone-400">{fmt(t.waitlistCount, { count: stats.waitlist })}</p> : null}
    </div>
  );

  return (
    <section id="registrace" aria-labelledby="registration-title" className="scroll-mt-24 space-y-5 rounded-[2rem] border-2 border-black p-6 dark:border-white">
      <h2 id="registration-title" className="flex items-center gap-2 text-xl font-extrabold tracking-tight text-black dark:text-white">
        <Ticket size={20} className="text-green-600 dark:text-green-400" aria-hidden="true" />
        {t.title}
      </h2>

      <div>
        <p className="text-xs font-black uppercase tracking-[0.12em] text-stone-600 dark:text-stone-400">{t.price}</p>
        <p className="text-2xl font-extrabold text-black dark:text-white">{free ? t.free : formatCzk(event.price_czk, lang)}</p>
        {hasMemberPrice && event.price_member_czk !== null ? (
          <p className="mt-1 text-sm font-bold text-green-700 dark:text-green-400">{fmt(t.memberPrice, { price: event.price_member_czk === 0 ? t.free : formatCzk(event.price_member_czk, lang) })}</p>
        ) : null}
        {hasMemberPrice && signedIn ? <p className="mt-1 text-xs font-medium text-stone-600 dark:text-stone-400">{fmt(t.memberPriceApplied, { price: myPrice === 0 ? t.free : formatCzk(myPrice, lang) })}</p> : null}
        {hasMemberPrice && authStatus === 'anonymous' ? (
          <p className="mt-1 text-xs font-medium text-stone-600 dark:text-stone-400">
            <Link className={linkClass} href={`/${lang}/prihlaseni?next=${encodeURIComponent(`/${lang}/akce/${event.slug}${privateToken ? `?token=${privateToken}` : ''}#registrace`)}`}>
              {t.memberPriceLogin}
            </Link>
          </p>
        ) : null}
      </div>

      {capacityInfo}

      {effectiveWindow === 'not_yet' && event.registration_opens_at ? <Notice tone="info">{fmt(t.notYet, { date: formatDate(event.registration_opens_at, lang) })}</Notice> : null}
      {effectiveWindow === 'closed' || (effectiveWindow === 'open' && !canRegister) ? <Notice tone="info">{t.closed}</Notice> : null}
      {effectiveWindow === 'open' && event.registration_closes_at ? (
        <p className="text-xs font-medium text-stone-600 dark:text-stone-400">{fmt(t.closesAt, { date: formatDate(event.registration_closes_at, lang) })}</p>
      ) : null}

      {result ? (
        <div className="space-y-3">
          <Notice tone="success">{result.status === 'waitlist' ? t.successWaitlist : result.status === 'pending_payment' ? t.successPayment : t.successConfirmed}</Notice>
          {!result.mailed ? <Notice tone="info">{t.mailFailed}</Notice> : null}
          <Link href={ticketPath(lang, result.ticket_token)} className={`${primaryButtonClass} w-full`}>
            <Ticket size={16} aria-hidden="true" />
            {t.openTicket}
          </Link>
        </div>
      ) : canRegister ? (
        <form onSubmit={submit} noValidate className="relative space-y-4">
          {serverError ? <Notice tone="error">{serverError}</Notice> : null}
          {prefilled ? <p className="text-xs font-medium text-stone-600 dark:text-stone-400">{t.prefilled}</p> : null}
          <FormField label={t.fullName} value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" maxLength={L.name} required error={errors.name} />
          <FormField label={t.email} type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" maxLength={L.email} required error={errors.email} />
          <FormField label={t.phone} type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} autoComplete="tel" maxLength={L.phone} error={errors.phone} />

          {rules.email_domains?.length ? <p className="text-xs font-medium text-stone-600 dark:text-stone-400">{fmt(t.domainHint, { domains: rules.email_domains.join(', ') })}</p> : null}
          {team ? (
            <div className="space-y-3">
              <FormField label={t.teamName} value={teamName} onChange={(e) => setTeamName(e.target.value)} maxLength={60} required error={errors.team} />
              <FormField label={t.teamMembers} value={guestNames} onChange={(e) => setGuestNames(e.target.value)} maxLength={500} required hint={fmt(t.teamMembersHint, { min: team.min - 1, max: team.max - 1 })} error={errors.members} />
            </div>
          ) : null}
          {maxGuests > 0 ? (
            <div className="space-y-3">
              <SelectAnswer
                label={t.guests}
                options={Array.from({ length: maxGuests + 1 }, (_, i) => String(i))}
                placeholder={t.guestsNone}
                value={String(guests)}
                onChange={(v) => setGuests(Number(v) || 0)}
              />
              {guests > 0 ? <FormField label={t.guestNames} value={guestNames} onChange={(e) => setGuestNames(e.target.value)} maxLength={500} hint={fmt(t.guestsSeats, { count: seatsWanted })} /> : null}
            </div>
          ) : null}
          {(rules.require_code || event.price_czk > 0 || event.price_member_czk) ? (
            <FormField label={rules.require_code ? `${t.code} *` : t.code} value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} maxLength={32} autoComplete="off" hint={t.codeHint} error={errors.code} className="font-mono" />
          ) : null}

          {event.custom_fields.map((f) => {
            const label = `${customFieldLabel(f, lang)}${f.required ? ' *' : ''}`;
            const error = errors[`f:${f.id}`];
            if (f.type === 'checkbox') {
              return (
                <div key={f.id}>
                  <label className="flex items-start gap-3 text-sm font-bold text-black dark:text-white">
                    <input
                      type="checkbox"
                      className={`${checkboxClass} mt-0.5`}
                      checked={answers[f.id] === true}
                      aria-invalid={error ? true : undefined}
                      onChange={(e) => setAnswers((a) => ({ ...a, [f.id]: e.target.checked }))}
                    />
                    <span>{label}</span>
                  </label>
                  {error ? <p className="mt-2 text-xs font-bold text-red-600 dark:text-red-400">{error}</p> : null}
                </div>
              );
            }
            if (f.type === 'select') {
              return (
                <SelectAnswer key={f.id} label={label} options={f.options} placeholder={t.choose} value={typeof answers[f.id] === 'string' ? (answers[f.id] as string) : ''} error={error} onChange={(v) => setAnswers((a) => ({ ...a, [f.id]: v }))} />
              );
            }
            return (
              <FormField
                key={f.id}
                label={label}
                value={typeof answers[f.id] === 'string' ? (answers[f.id] as string) : ''}
                maxLength={L.answer}
                error={error}
                onChange={(e) => setAnswers((a) => ({ ...a, [f.id]: e.target.value }))}
              />
            );
          })}

          {/* Honeypot: mimo obrazovku, mimo pořadí tabulátoru a skrytý čtečkám. */}
          <div aria-hidden="true" className="absolute -left-[9999px] top-0 h-px w-px overflow-hidden">
            <label>
              {t.honeypot}
              <input type="text" name={REGISTRATION_HONEYPOT} tabIndex={-1} autoComplete="off" value={honeypot} onChange={(e) => setHoneypot(e.target.value)} />
            </label>
          </div>

          <div id={ids.privacy} className="rounded-xl border-2 border-black bg-stone-50 p-4 text-xs font-medium text-stone-700 dark:border-white dark:bg-stone-950 dark:text-stone-300">
            <p>{fmt(t.privacyInfo, { days: event.registration_retention_days })}</p>
            <p className="mt-2">
              <Link href={`/${lang}/ochrana-osobnich-udaju`} className={linkClass} target="_blank" rel="noopener noreferrer">
                {t.privacyLink}
              </Link>
            </p>
          </div>
          {rules.require_photo_consent ? (
            <div>
              <label className="flex items-start gap-3 text-sm font-bold text-black dark:text-white">
                <input type="checkbox" className={`${checkboxClass} mt-0.5`} checked={photoConsent} aria-invalid={errors.photo ? true : undefined} onChange={(e) => setPhotoConsent(e.target.checked)} />
                <span>{t.photoConsent}</span>
              </label>
              {errors.photo ? <p className="mt-2 text-xs font-bold text-red-600 dark:text-red-400">{errors.photo}</p> : null}
            </div>
          ) : null}
          {newsletter ? (
            <label className="flex items-start gap-3 text-sm font-bold text-black dark:text-white">
              <input type="checkbox" className={`${checkboxClass} mt-0.5`} checked={optIn} onChange={(e) => setOptIn(e.target.checked)} />
              <span>{t.newsletterOptIn}</span>
            </label>
          ) : null}
          <div>
            <label htmlFor={ids.consent} className="flex items-start gap-3 text-sm font-bold text-black dark:text-white">
              <input
                id={ids.consent}
                type="checkbox"
                className={`${checkboxClass} mt-0.5`}
                checked={consent}
                required
                aria-describedby={ids.privacy}
                aria-invalid={errors.consent ? true : undefined}
                onChange={(e) => setConsent(e.target.checked)}
              />
              <span>{t.consent}</span>
            </label>
            {errors.consent ? <p className="mt-2 text-xs font-bold text-red-600 dark:text-red-400">{errors.consent}</p> : null}
          </div>

          <button type="submit" className={`${primaryButtonClass} w-full`} disabled={sending}>
            <Send size={16} aria-hidden="true" />
            {sending ? t.sending : isFull ? t.submitWaitlist : t.submit}
          </button>
        </form>
      ) : null}
    </section>
  );
}

function SelectAnswer({ label, options, placeholder, value, error, onChange }: { label: string; options: string[]; placeholder: string; value: string; error?: string; onChange: (v: string) => void }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className={labelClass}>
        {label}
      </label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)} aria-invalid={error ? true : undefined} className={`${inputClass} ${error ? 'border-red-600 dark:border-red-500' : ''}`}>
        <option value="">{placeholder}</option>
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
      {error ? <p className="mt-2 text-xs font-bold text-red-600 dark:text-red-400">{error}</p> : null}
    </div>
  );
}
