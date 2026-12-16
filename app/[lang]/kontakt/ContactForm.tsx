'use client';

import Turnstile, { turnstileToken } from '@/app/components/site/Turnstile';
import React, { useId, useState } from 'react';
import Link from 'next/link';
import { Send } from 'lucide-react';
import FormField from '@/app/components/ui/FormField';
import Notice from '@/app/components/ui/Notice';
import { checkboxClass, inputClass, labelClass, linkClass, primaryButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { CONTACT_HONEYPOT, CONTACT_LIMITS as L, CONTACT_TOPICS, EMAIL_RE, type ContactTopic } from '@/lib/content';
import { fmt } from '@/lib/format';

type Errors = Partial<Record<'name' | 'email' | 'message' | 'ack', string>>;

/** Kontaktní formulář bez cookies a služeb třetích stran (CUST-002). Honeypot je skrytý pro lidi i čtečky. */
export default function ContactForm() {
  const lang = useLang();
  const dict = useDictionary();
  const t = dict.contactPage;
  const ids = { topic: useId(), message: useId(), privacy: useId(), ack: useId() };
  const [topic, setTopic] = useState<ContactTopic>('general');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [ack, setAck] = useState(false);
  const [honeypot, setHoneypot] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const [serverError, setServerError] = useState('');

  const validate = (): Errors => {
    const next: Errors = {};
    if (name.trim().length < L.nameMin) next.name = t.nameError;
    if (!EMAIL_RE.test(email.trim())) next.email = t.emailError;
    if (message.trim().length < L.messageMin) next.message = fmt(t.messageError, { min: L.messageMin });
    if (!ack) next.ack = t.ackError;
    return next;
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const turnstile = turnstileToken(e.currentTarget as HTMLFormElement);
    const next = validate();
    setErrors(next);
    if (Object.keys(next).length) {
      setState('error');
      setServerError(t.errorInvalid);
      return;
    }
    setState('sending');
    setServerError('');
    try {
      const res = await fetch('/api/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic, name: name.trim(), email: email.trim(), message: message.trim(), lang, privacy_ack: true, turnstile, [CONTACT_HONEYPOT]: honeypot }),
      });
      if (res.ok) {
        setState('sent');
        setName('');
        setEmail('');
        setMessage('');
        setAck(false);
        return;
      }
      const body = await res.json().catch(() => ({}));
      setState('error');
      setServerError(res.status === 429 || body?.error === 'rate_limited' ? t.errorRateLimited : res.status === 400 ? t.errorInvalid : t.errorServer);
    } catch {
      setState('error');
      setServerError(t.errorServer);
    }
  };

  if (state === 'sent') return <Notice tone="success">{t.success}</Notice>;

  return (
    <form onSubmit={submit} noValidate className="relative space-y-5">
      {state === 'error' && serverError ? <Notice tone="error">{serverError}</Notice> : null}

      <div>
        <label htmlFor={ids.topic} className={labelClass}>
          {t.topic}
        </label>
        <select id={ids.topic} value={topic} onChange={(e) => setTopic(e.target.value as ContactTopic)} className={inputClass}>
          {CONTACT_TOPICS.map((c) => (
            <option key={c} value={c}>
              {dict.taxonomy.contactTopics[c]}
            </option>
          ))}
        </select>
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <FormField label={t.name} value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" maxLength={L.name} required error={errors.name} />
        <FormField label={t.email} type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" maxLength={L.email} required error={errors.email} />
      </div>

      <div>
        <label htmlFor={ids.message} className={labelClass}>
          {t.message}
        </label>
        <textarea
          id={ids.message}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          rows={7}
          maxLength={L.message}
          required
          aria-invalid={errors.message ? true : undefined}
          aria-describedby={`${ids.message}-hint${errors.message ? ` ${ids.message}-error` : ''}`}
          className={`${inputClass} ${errors.message ? 'border-red-600 dark:border-red-500' : ''}`}
        />
        <p id={`${ids.message}-hint`} className="mt-2 text-xs font-medium text-stone-600 dark:text-stone-400">
          {fmt(t.messageHint, { min: L.messageMin, max: L.message })}
        </p>
        {errors.message ? (
          <p id={`${ids.message}-error`} className="mt-2 text-xs font-bold text-red-600 dark:text-red-400">
            {errors.message}
          </p>
        ) : null}
      </div>

      {/* Honeypot: mimo obrazovku, bez fokusu, čtečky ho přeskočí. */}
      <div aria-hidden="true" className="absolute -left-[10000px] h-px w-px overflow-hidden">
        <label>
          {t.honeypot}
          <input type="text" tabIndex={-1} autoComplete="off" value={honeypot} onChange={(e) => setHoneypot(e.target.value)} name={CONTACT_HONEYPOT} />
        </label>
      </div>

      <section aria-labelledby={ids.privacy} className="rounded-xl border-2 border-black bg-stone-50 p-4 text-sm dark:border-white dark:bg-stone-950">
        <h3 id={ids.privacy} className="mb-2 font-extrabold text-black dark:text-white">
          {t.privacyTitle}
        </h3>
        <p className="font-medium text-stone-700 dark:text-stone-300">{t.privacyText}</p>
        <Link href={`/${lang}/ochrana-osobnich-udaju`} className={`${linkClass} mt-2 inline-block`}>
          {t.privacyLink}
        </Link>
      </section>

      <div>
        <label htmlFor={ids.ack} className="flex items-start gap-3 text-sm font-bold text-black dark:text-white">
          <input
            id={ids.ack}
            type="checkbox"
            checked={ack}
            onChange={(e) => setAck(e.target.checked)}
            className={`${checkboxClass} mt-0.5`}
            aria-invalid={errors.ack ? true : undefined}
            aria-describedby={errors.ack ? `${ids.ack}-error` : undefined}
          />
          <span>{t.privacyAck}</span>
        </label>
        {errors.ack ? (
          <p id={`${ids.ack}-error`} className="mt-2 text-xs font-bold text-red-600 dark:text-red-400">
            {errors.ack}
          </p>
        ) : null}
      </div>

      <Turnstile />
      <button type="submit" disabled={state === 'sending'} className={primaryButtonClass}>
        <Send size={16} aria-hidden="true" />
        {state === 'sending' ? t.sending : t.send}
      </button>
    </form>
  );
}
