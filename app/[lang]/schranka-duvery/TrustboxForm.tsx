'use client';

import React, { useRef, useState } from 'react';
import { ImagePlus, Send, X } from 'lucide-react';
import Notice from '@/app/components/ui/Notice';
import { checkboxClass, inputClass, labelClass, primaryButtonClass, smallButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { fmt } from '@/lib/format';
import { CZU_EMAIL_RE, TRUSTBOX_CATEGORIES, TRUSTBOX_MAX_IMAGES, TRUSTBOX_MESSAGE_MAX, type TrustboxCategory } from '@/lib/trustbox';

/** Formulář podání. Posílá se i bez přihlášení. Cookie se posílá jen kvůli kontrole viditelnosti modulu (stav „členové“), server identitu nikam neukládá. */
export default function TrustboxForm() {
  const dict = useDictionary();
  const lang = useLang();
  const t = dict.trustboxPage;
  const errors = dict.admin.errors as Record<string, string>;
  const id = React.useId();
  const fileRef = useRef<HTMLInputElement>(null);
  const [category, setCategory] = useState<TrustboxCategory>('other');
  const [message, setMessage] = useState('');
  const [email, setEmail] = useState('');
  const [consent, setConsent] = useState(false);
  const [images, setImages] = useState<File[]>([]);
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [error, setError] = useState<string | null>(null);

  if (state === 'sent') {
    return (
      <div role="status" className="space-y-2">
        <Notice tone="success">
          <strong>{t.sentTitle}</strong> {t.sentText}
        </Notice>
      </div>
    );
  }

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    if (!CZU_EMAIL_RE.test(email.trim())) {
      setError(errors.invalid_input);
      return;
    }
    setState('sending');
    const data = new FormData();
    data.set('category', category);
    data.set('message', message);
    data.set('email', email.trim());
    data.set('consent', String(consent));
    data.set('lang', lang);
    data.set('website', String(new FormData(e.currentTarget).get('website') ?? ''));
    for (const file of images) data.append('images', file);
    try {
      const res = await fetch('/api/trustbox/reports', { method: 'POST', body: data, credentials: 'same-origin', cache: 'no-store', referrerPolicy: 'no-referrer' });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setError(body.error === 'unauthorized' ? t.loginRequired : (errors[body.error ?? ''] ?? errors.server_error));
        setState('idle');
        return;
      }
      setState('sent');
      setMessage('');
      setEmail('');
      setImages([]);
    } catch {
      setError(errors.server_error);
      setState('idle');
    }
  };

  return (
    <form className="space-y-5" onSubmit={(e) => void submit(e)}>
      {error ? <Notice tone="error">{error}</Notice> : null}
      <div>
        <label htmlFor={`${id}-cat`} className={labelClass}>
          {t.category}
        </label>
        <select id={`${id}-cat`} value={category} onChange={(e) => setCategory(e.target.value as TrustboxCategory)} className={inputClass}>
          {TRUSTBOX_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {t.categories[c]}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor={`${id}-msg`} className={labelClass}>
          {t.message}
        </label>
        <textarea id={`${id}-msg`} required minLength={10} maxLength={TRUSTBOX_MESSAGE_MAX} rows={8} value={message} onChange={(e) => setMessage(e.target.value)} className={inputClass} aria-describedby={`${id}-msg-h`} />
        <p id={`${id}-msg-h`} className="mt-2 text-xs font-medium text-stone-500 dark:text-stone-400">
          {t.messageHint}
        </p>
      </div>
      <div>
        <p className={labelClass}>{t.images}</p>
        <input
          ref={fileRef}
          type="file"
          multiple
          accept="image/jpeg,image/png,image/webp"
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(e) => setImages(Array.from(e.target.files ?? []).slice(0, TRUSTBOX_MAX_IMAGES))}
        />
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className={smallButtonClass} onClick={() => fileRef.current?.click()}>
            <ImagePlus size={14} aria-hidden="true" />
            {t.chooseImages}
          </button>
          {images.length ? (
            <>
              <span className="text-xs font-bold text-black dark:text-white">{fmt(t.imagesSelected, { count: images.length })}</span>
              <button
                type="button"
                className={smallButtonClass}
                aria-label={t.removeImages}
                onClick={() => {
                  setImages([]);
                  if (fileRef.current) fileRef.current.value = '';
                }}
              >
                <X size={14} aria-hidden="true" />
              </button>
            </>
          ) : null}
        </div>
        <p className="mt-2 text-xs font-medium text-stone-500 dark:text-stone-400">{t.imagesHint}</p>
      </div>
      <div>
        <label htmlFor={`${id}-mail`} className={labelClass}>
          {t.email}
        </label>
        <input
          id={`${id}-mail`}
          type="email"
          required
          autoComplete="off"
          maxLength={254}
          pattern="[^\s@]+@([A-Za-z0-9\-]+\.)*czu\.cz"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className={inputClass}
          aria-describedby={`${id}-mail-h`}
        />
        <p id={`${id}-mail-h`} className="mt-2 text-xs font-medium text-stone-500 dark:text-stone-400">
          {t.emailHint}
        </p>
      </div>
      {/* Honeypot pro boty: lidé pole nevidí. */}
      <div className="hidden" aria-hidden="true">
        <input name="website" tabIndex={-1} autoComplete="off" defaultValue="" />
      </div>
      <label className="flex items-start gap-3 text-sm font-bold text-black dark:text-white">
        <input type="checkbox" required className={`${checkboxClass} mt-0.5`} checked={consent} onChange={(e) => setConsent(e.target.checked)} />
        {t.consent}
      </label>
      <div className="flex justify-end">
        <button type="submit" className={primaryButtonClass} disabled={state === 'sending'}>
          <Send size={16} aria-hidden="true" />
          {state === 'sending' ? t.submitting : t.submit}
        </button>
      </div>
    </form>
  );
}
