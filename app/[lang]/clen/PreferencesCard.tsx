'use client';

import React, { useEffect, useId, useState } from 'react';
import { Facebook, Globe, Instagram, Linkedin } from 'lucide-react';
import Notice from '@/app/components/ui/Notice';
import { checkboxClass, inputClass, labelClass, primaryButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary } from '@/app/context/DictionaryContext';
import { ApiError, authFetch } from '@/lib/auth-fetch';
import { MEMBER_PHONE_RE } from '@/lib/members';
import { INTEREST_KEYS, NOTIFY_KEYS, SOCIAL_KEYS, type InterestKey, type NotifyPrefs, type Socials } from '@/lib/profile-prefs';
import { isRealName } from '@/lib/real-name';

type Prefs = { full_name: string; nickname: string; phone: string; bio: string; socials: Socials; preferred_lang: 'cs' | 'en'; notify: NotifyPrefs; interests: InterestKey[] };
const ICONS = { instagram: Instagram, facebook: Facebook, linkedin: Linkedin, web: Globe } as const;

/** Nastavení profilu: skutečné jméno, přezdívka, telefon, bio, sociální sítě, jazyk a e-mailová upozornění. */
export default function PreferencesCard() {
  const t = useDictionary().memberPortal.prefs;
  const id = useId();
  const [data, setData] = useState<Prefs | null>(null);
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'name' | 'invalid' | 'error'>('idle');

  useEffect(() => {
    authFetch<Prefs>('/api/members/preferences').then(setData).catch(() => setState('error'));
  }, []);
  if (!data) return state === 'error' ? <Notice tone="error">{t.error}</Notice> : null;

  const set = <K extends keyof Prefs>(key: K, value: Prefs[K]) => {
    setData((d) => (d ? { ...d, [key]: value } : d));
    setState('idle');
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isRealName(data.full_name)) return setState('name');
    if (data.phone.trim() && !MEMBER_PHONE_RE.test(data.phone.trim())) return setState('invalid');
    setState('saving');
    try {
      await authFetch('/api/members/preferences', { method: 'PATCH', body: JSON.stringify({ ...data, full_name: data.full_name.trim(), nickname: data.nickname.trim(), phone: data.phone.trim(), bio: data.bio.trim() }) });
      setState('saved');
      // Jazyk rozhraní: uložená volba přepne cookie a adresu.
      document.cookie = `NEXT_LOCALE=${data.preferred_lang}; path=/; max-age=31536000; samesite=lax`;
      const current = window.location.pathname.split('/')[1];
      if (current !== data.preferred_lang && (current === 'cs' || current === 'en')) window.location.assign(window.location.pathname.replace(`/${current}`, `/${data.preferred_lang}`));
    } catch (error) {
      setState(error instanceof ApiError && error.code === 'invalid_input' ? 'invalid' : 'error');
    }
  };

  return (
    <form onSubmit={submit} noValidate className="space-y-5 rounded-2xl border-2 border-black p-5 dark:border-white" aria-label={t.title}>
      <h3 className="text-lg font-extrabold text-black dark:text-white">{t.title}</h3>
      <div className="grid gap-4 sm:grid-cols-2">
        <label htmlFor={`${id}-name`} className={labelClass}>{t.fullName}<input id={`${id}-name`} className={inputClass} value={data.full_name} maxLength={120} autoComplete="name" onChange={(e) => set('full_name', e.target.value)} /></label>
        <label htmlFor={`${id}-nick`} className={labelClass}>{t.nickname}<input id={`${id}-nick`} className={inputClass} value={data.nickname} maxLength={40} onChange={(e) => set('nickname', e.target.value)} /></label>
        <label htmlFor={`${id}-phone`} className={labelClass}>{t.phone}<input id={`${id}-phone`} className={inputClass} type="tel" value={data.phone} maxLength={30} autoComplete="tel" onChange={(e) => set('phone', e.target.value)} /></label>
        <label htmlFor={`${id}-lang`} className={labelClass}>{t.language}
          <select id={`${id}-lang`} className={inputClass} value={data.preferred_lang} onChange={(e) => set('preferred_lang', e.target.value === 'en' ? 'en' : 'cs')}>
            <option value="cs">Čeština</option>
            <option value="en">English</option>
          </select>
        </label>
      </div>
      <label htmlFor={`${id}-bio`} className={labelClass}>{t.bio}<textarea id={`${id}-bio`} rows={3} maxLength={500} className={inputClass} value={data.bio} onChange={(e) => set('bio', e.target.value)} /></label>
      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className={labelClass}>{t.socials}</legend>
        {SOCIAL_KEYS.map((k) => {
          const Icon = ICONS[k];
          return (
            <label key={k} htmlFor={`${id}-${k}`} className={labelClass}>
              <span className="flex items-center gap-2"><Icon size={14} aria-hidden="true" />{t.socialNames[k]}</span>
              <input id={`${id}-${k}`} className={inputClass} type="url" placeholder="https://" maxLength={300} value={data.socials[k]} onChange={(e) => set('socials', { ...data.socials, [k]: e.target.value })} />
            </label>
          );
        })}
      </fieldset>
      <fieldset className="space-y-2">
        <legend className={labelClass}>{t.notifications}</legend>
        <p className="text-xs font-medium text-black/70 dark:text-white/70">{t.notificationsHint}</p>
        {NOTIFY_KEYS.map((k) => (
          <label key={k} className="flex items-center gap-2 text-sm font-medium text-black dark:text-white">
            <input type="checkbox" className={checkboxClass} checked={data.notify[k]} onChange={(e) => set('notify', { ...data.notify, [k]: e.target.checked })} />
            {t.notifyNames[k]}
          </label>
        ))}
      </fieldset>
      <fieldset className="space-y-2">
        <legend className={labelClass}>{t.interests}</legend>
        <p className="text-xs font-medium text-black/70 dark:text-white/70">{t.interestsHint}</p>
        {INTEREST_KEYS.map((k) => (
          <label key={k} className="flex items-center gap-2 text-sm font-medium text-black dark:text-white">
            <input type="checkbox" className={checkboxClass} checked={data.interests.includes(k)} onChange={(e) => set('interests', e.target.checked ? [...data.interests, k] : data.interests.filter((x) => x !== k))} />
            {t.interestNames[k]}
          </label>
        ))}
      </fieldset>
      {state === 'saved' ? <Notice tone="success">{t.saved}</Notice> : null}
      {state === 'name' ? <Notice tone="error">{t.errorName}</Notice> : null}
      {state === 'invalid' ? <Notice tone="error">{t.invalid}</Notice> : null}
      {state === 'error' ? <Notice tone="error">{t.error}</Notice> : null}
      <button type="submit" className={primaryButtonClass} disabled={state === 'saving'}>{t.save}</button>
    </form>
  );
}
