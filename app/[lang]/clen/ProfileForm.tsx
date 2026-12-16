'use client';

import React, { useId, useState } from 'react';
import { Save } from 'lucide-react';
import Notice from '@/app/components/ui/Notice';
import { checkboxClass, inputClass, labelClass, primaryButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary } from '@/app/context/DictionaryContext';
import { ApiError, authFetch } from '@/lib/auth-fetch';
import { fmt } from '@/lib/format';
import { MEMBER_LIMITS, MEMBER_PHONE_RE, SKILLS_MAX, TSHIRT_SIZES, normalizeSkills, type MemberProfile, type TshirtSize } from '@/lib/members';

/** Samoobslužná úprava profilu a opt-in přepínače interního adresáře (výchozí vypnuto, CUST-001/002). */
export default function ProfileForm({ initial, isMember, bio }: { initial: MemberProfile; isMember: boolean; bio: string }) {
  const t = useDictionary().memberPortal.profile;
  const id = useId();
  const [form, setForm] = useState({
    study_program: initial.study_program ?? '',
    study_year: initial.study_year,
    faculty: initial.faculty ?? '',
    dietary: initial.dietary ?? '',
    tshirt_size: initial.tshirt_size as TshirtSize | null,
    skills: initial.skills.join(', '),
    phone: initial.phone ?? '',
    bio,
    directory_visible: initial.directory_visible,
    directory_share_email: initial.directory_share_email,
    directory_share_phone: initial.directory_share_phone,
  });
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'invalid' | 'error'>('idle');
  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setState('idle');
  };
  const phoneFilled = form.phone.trim().length > 0;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const phone = form.phone.trim();
    if (phone && !MEMBER_PHONE_RE.test(phone)) {
      setState('invalid');
      return;
    }
    setState('saving');
    try {
      await authFetch('/api/members/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          study_program: form.study_program.trim() || null,
          study_year: form.study_year,
          faculty: form.faculty.trim() || null,
          dietary: form.dietary.trim() || null,
          tshirt_size: form.tshirt_size,
          skills: normalizeSkills(form.skills),
          phone: phone || null,
          bio: form.bio.trim() || null,
          directory_visible: form.directory_visible,
          directory_share_email: form.directory_visible && form.directory_share_email,
          directory_share_phone: form.directory_visible && !!phone && form.directory_share_phone,
        }),
      });
      setState('saved');
    } catch (error) {
      setState(error instanceof ApiError && error.code === 'invalid_input' ? 'invalid' : 'error');
    }
  };

  return (
    <form onSubmit={submit} className="space-y-6" noValidate>
      <div>
        <label htmlFor={`${id}-bio`} className={labelClass}>
          {t.bio}
        </label>
        <textarea id={`${id}-bio`} rows={3} maxLength={500} value={form.bio} onChange={(e) => set('bio', e.target.value)} className={inputClass} />
      </div>
      <div className="grid gap-5 md:grid-cols-3">
        <div className="md:col-span-2">
          <label htmlFor={`${id}-program`} className={labelClass}>
            {t.studyProgram}
          </label>
          <input id={`${id}-program`} value={form.study_program} maxLength={MEMBER_LIMITS.studyProgram} onChange={(e) => set('study_program', e.target.value)} className={inputClass} autoComplete="off" />
        </div>
        <div>
          <label htmlFor={`${id}-year`} className={labelClass}>
            {t.studyYear}
          </label>
          <select id={`${id}-year`} value={form.study_year ?? ''} onChange={(e) => set('study_year', e.target.value ? Number(e.target.value) : null)} className={inputClass}>
            <option value="">{t.yearNone}</option>
            {Array.from({ length: MEMBER_LIMITS.studyYearMax }, (_, i) => i + 1).map((y) => (
              <option key={y} value={y}>
                {fmt(t.yearOption, { year: y })}
              </option>
            ))}
          </select>
        </div>
        <div className="md:col-span-2">
          <label htmlFor={`${id}-phone`} className={labelClass}>
            {t.phone}
          </label>
          <input
            id={`${id}-phone`}
            type="tel"
            value={form.phone}
            maxLength={MEMBER_LIMITS.phone}
            onChange={(e) => set('phone', e.target.value)}
            aria-describedby={`${id}-phone-hint`}
            aria-invalid={state === 'invalid' ? true : undefined}
            className={inputClass}
            autoComplete="tel"
          />
          <p id={`${id}-phone-hint`} className="mt-2 text-xs font-medium text-stone-500 dark:text-stone-400">
            {t.phoneHint}
          </p>
        </div>
      </div>

      <div className="grid gap-5 md:grid-cols-3">
        <div>
          <label htmlFor={`${id}-faculty`} className={labelClass}>
            {t.faculty}
          </label>
          <input id={`${id}-faculty`} value={form.faculty} maxLength={120} onChange={(e) => set('faculty', e.target.value)} className={inputClass} autoComplete="off" />
        </div>
        <div>
          <label htmlFor={`${id}-tshirt`} className={labelClass}>
            {t.tshirt}
          </label>
          <select id={`${id}-tshirt`} value={form.tshirt_size ?? ''} onChange={(e) => set('tshirt_size', (e.target.value || null) as TshirtSize | null)} className={inputClass}>
            <option value="">{t.tshirtNone}</option>
            {TSHIRT_SIZES.map((size) => (
              <option key={size} value={size}>
                {size}
              </option>
            ))}
          </select>
        </div>
        <div className="md:col-span-3">
          <label htmlFor={`${id}-skills`} className={labelClass}>
            {t.skills}
          </label>
          <input id={`${id}-skills`} value={form.skills} onChange={(e) => set('skills', e.target.value)} className={inputClass} autoComplete="off" aria-describedby={`${id}-skills-hint`} />
          <p id={`${id}-skills-hint`} className="mt-2 text-xs font-medium text-stone-500 dark:text-stone-400">
            {fmt(t.skillsHint, { max: SKILLS_MAX })}
          </p>
        </div>
        <div className="md:col-span-3">
          <label htmlFor={`${id}-dietary`} className={labelClass}>
            {t.dietary}
          </label>
          <input id={`${id}-dietary`} value={form.dietary} maxLength={300} onChange={(e) => set('dietary', e.target.value)} className={inputClass} autoComplete="off" aria-describedby={`${id}-dietary-hint`} />
          <p id={`${id}-dietary-hint`} className="mt-2 text-xs font-medium text-stone-500 dark:text-stone-400">
            {t.dietaryHint}
          </p>
        </div>
      </div>

      {isMember ? (
        <fieldset className="space-y-4 rounded-2xl border-2 border-black p-5 dark:border-white">
          <legend className="px-2 text-xs font-black uppercase tracking-[0.12em] text-black dark:text-white">{t.privacyTitle}</legend>
          <label className="flex items-start gap-3 text-sm font-bold text-black dark:text-white">
            <input type="checkbox" className={`${checkboxClass} mt-0.5`} checked={form.directory_visible} onChange={(e) => set('directory_visible', e.target.checked)} />
            <span>
              {t.directoryVisible}
              <span className="mt-1 block text-xs font-medium text-stone-500 dark:text-stone-400">{t.directoryVisibleHint}</span>
            </span>
          </label>
          <label className="flex items-start gap-3 pl-8 text-sm font-bold text-black dark:text-white">
            <input type="checkbox" className={`${checkboxClass} mt-0.5`} disabled={!form.directory_visible} checked={form.directory_visible && form.directory_share_email} onChange={(e) => set('directory_share_email', e.target.checked)} />
            <span>{t.shareEmail}</span>
          </label>
          <label className="flex items-start gap-3 pl-8 text-sm font-bold text-black dark:text-white">
            <input
              type="checkbox"
              className={`${checkboxClass} mt-0.5`}
              disabled={!form.directory_visible || !phoneFilled}
              checked={form.directory_visible && phoneFilled && form.directory_share_phone}
              onChange={(e) => set('directory_share_phone', e.target.checked)}
            />
            <span>
              {t.sharePhone}
              {!phoneFilled ? <span className="mt-1 block text-xs font-medium text-stone-500 dark:text-stone-400">{t.sharePhoneDisabled}</span> : null}
            </span>
          </label>
        </fieldset>
      ) : null}

      {state === 'saved' ? <Notice tone="success">{t.saved}</Notice> : null}
      {state === 'invalid' ? <Notice tone="error">{t.invalid}</Notice> : null}
      {state === 'error' ? <Notice tone="error">{t.error}</Notice> : null}

      <button type="submit" disabled={state === 'saving'} className={primaryButtonClass}>
        <Save size={16} aria-hidden="true" />
        {state === 'saving' ? t.saving : t.save}
      </button>
    </form>
  );
}
