'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { GraduationCap, Users } from 'lucide-react';
import Turnstile, { turnstileToken } from '@/app/components/site/Turnstile';
import Notice from '@/app/components/ui/Notice';
import SignaturePad from '@/app/components/ui/SignaturePad';
import { checkboxClass, inputClass, labelClass, primaryButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { isNamePart } from '@/lib/real-name';

type MembershipType = 'regular' | 'external';

export default function ApplicationForm({ referral }: { referral?: string }) {
  const t = useDictionary().communityPage.apply;
  const lang = useLang();
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'error'>('idle');
  const [type, setType] = useState<MembershipType>('regular');
  const [signature, setSignature] = useState('');
  const [problem, setProblem] = useState<string | null>(null);

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const get = (k: string) => String(f.get(k) ?? '').trim();
    if (!isNamePart(get('first_name')) || !isNamePart(get('last_name'))) return setProblem(t.errorName);
    if (!signature) return setProblem(t.errorSignature);
    setProblem(null);
    setState('busy');
    const turnstile = turnstileToken(e.currentTarget);
    const res = await fetch('/api/public/application', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        first_name: get('first_name'),
        last_name: get('last_name'),
        membership_type: type,
        email: get('email'),
        university_email: type === 'regular' ? get('university_email') : '',
        phone: get('phone'),
        study_program: get('study_program'),
        faculty: get('faculty'),
        motivation: get('motivation'),
        website: get('website'),
        signature,
        bylaws_consent: true,
        ref: referral,
        lang,
        gdpr_consent: true,
        turnstile,
      }),
    }).catch(() => null);
    setState(res?.ok ? 'done' : 'error');
  };

  if (state === 'done') return <Notice tone="success">{t.done}</Notice>;
  const cards: { key: MembershipType; title: string; desc: string; Icon: typeof Users }[] = [
    { key: 'regular', title: t.typeRegular, desc: t.typeRegularDesc, Icon: GraduationCap },
    { key: 'external', title: t.typeExternal, desc: t.typeExternalDesc, Icon: Users },
  ];
  return (
    <form onSubmit={submit} className="space-y-5">
      <fieldset className="space-y-3">
        <legend className={labelClass}>{t.typeLabel}</legend>
        <div className="grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label={t.typeLabel}>
          {cards.map(({ key, title, desc, Icon }) => (
            <button key={key} type="button" role="radio" aria-checked={type === key} onClick={() => setType(key)} className={`rounded-2xl border-2 p-4 text-left focus-visible:ring-2 focus-visible:ring-green-600 ${type === key ? 'border-green-600 bg-green-600 text-white dark:border-green-500 dark:bg-green-500 dark:text-black' : 'border-black bg-white text-black dark:border-white dark:bg-black dark:text-white'}`}>
              <span className="flex items-center gap-2 text-sm font-black uppercase tracking-wide"><Icon size={16} aria-hidden="true" />{title}</span>
              <span className="mt-2 block text-sm font-medium">{desc}</span>
            </button>
          ))}
        </div>
      </fieldset>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className={labelClass}>{t.firstName}<input name="first_name" required minLength={2} maxLength={60} autoComplete="given-name" className={inputClass} /></label>
        <label className={labelClass}>{t.lastName}<input name="last_name" required minLength={2} maxLength={60} autoComplete="family-name" className={inputClass} /></label>
      </div>
      <label className={labelClass}>{t.email}<input name="email" type="email" required maxLength={200} autoComplete="email" className={inputClass} /></label>
      {type === 'regular' ? <label className={labelClass}>{t.universityEmail}<input name="university_email" type="email" required maxLength={200} placeholder="jmeno@student.czu.cz" className={inputClass} /></label> : null}
      <label className={labelClass}>{t.phone}<input name="phone" type="tel" maxLength={30} autoComplete="tel" className={inputClass} /></label>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className={labelClass}>{t.program}<input name="study_program" maxLength={120} className={inputClass} /></label>
        <label className={labelClass}>{t.faculty}<input name="faculty" maxLength={60} className={inputClass} /></label>
      </div>
      <label className={labelClass}>{t.motivation}<textarea name="motivation" rows={4} maxLength={1500} className={inputClass} /></label>
      <input name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" className="absolute -left-[9999px]" />
      <SignaturePad label={t.signature} hint={t.signatureHint} clearLabel={t.signatureClear} onChange={setSignature} />
      <label className="flex gap-2 text-sm font-medium">
        <input type="checkbox" required className={checkboxClass} />
        <span>{t.consent} <Link href={`/${lang}/ochrana-osobnich-udaju`} className="underline">{t.privacy}</Link></span>
      </label>
      <label className="flex gap-2 text-sm font-medium">
        <input type="checkbox" required className={checkboxClass} />
        <span>{t.bylawsConsent}</span>
      </label>
      {problem ? <Notice tone="error">{problem}</Notice> : null}
      {state === 'error' ? <Notice tone="error">{t.error}</Notice> : null}
      <Turnstile />
      <button type="submit" className={primaryButtonClass} disabled={state === 'busy'}>{t.send}</button>
    </form>
  );
}
