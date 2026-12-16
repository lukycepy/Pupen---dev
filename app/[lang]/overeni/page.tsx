import React from 'react';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { inputClass, labelClass, primaryButtonClass } from '@/app/components/ui/formStyles';
import type { SiteModule } from '@/lib/content';
import { getDictionary, normalizeLocale } from '@/lib/get-dictionary';
import { ensureModuleVisible } from '@/lib/module-page';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { robots: { index: false } };

/** Zadání ověřovacího kódu ručně (bez QR). */
export default async function VerifyForm({ params, searchParams }: { params: Promise<{ lang: string }>; searchParams: Promise<{ code?: string }> }) {
  const lang = normalizeLocale((await params).lang);
  await ensureModuleVisible('office' as SiteModule, lang, `/${lang}/overeni`);
  const code = (await searchParams).code?.trim().toUpperCase();
  if (code && /^[A-F0-9]{16}$/.test(code)) redirect(`/${lang}/overeni/${code}`);
  const t = (await getDictionary(lang)).officePage;
  return (
    <form className="mx-auto max-w-md space-y-4 px-4 py-12 text-black dark:text-white">
      <h1 className="text-2xl font-extrabold">{t.verifyTitle}</h1>
      <label className={labelClass}>
        {t.code}
        <input name="code" required maxLength={16} defaultValue={code ?? ''} className={inputClass} />
      </label>
      <button type="submit" className={primaryButtonClass}>{t.verify}</button>
    </form>
  );
}
