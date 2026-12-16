import React from 'react';
import { notFound } from 'next/navigation';
import Notice from '@/app/components/ui/Notice';
import { inputClass, labelClass, primaryButtonClass, smallButtonClass } from '@/app/components/ui/formStyles';
import { getSessionUser } from '@/lib/auth';
import { getDictionary, normalizeLocale } from '@/lib/get-dictionary';
import { effectiveAccess } from '@/lib/rbac';

export const dynamic = 'force-dynamic';
export const metadata = { robots: { index: false } };

/** Přehled základních komponent vedle sebe ve světlém i tmavém režimu (DEV-022/023). */
export default async function ComponentsPage({ params }: { params: Promise<{ lang: string }> }) {
  const lang = normalizeLocale((await params).lang);
  const session = await getSessionUser();
  if (!session || effectiveAccess(session.profile, 'analytics') === null) notFound();
  const t = (await getDictionary(lang)).analyticsPage.components;
  const sample = (
    <div className="space-y-4 rounded-2xl border-2 border-black bg-white p-5 text-black dark:border-white dark:bg-black dark:text-white">
      <button type="button" className={primaryButtonClass}>{t.primary}</button>
      <button type="button" className={smallButtonClass}>{t.small}</button>
      <label className={labelClass}>{t.input}<input className={inputClass} /></label>
      <Notice tone="info">{t.info}</Notice>
      <Notice tone="success">{t.success}</Notice>
      <Notice tone="error">{t.error}</Notice>
    </div>
  );
  return (
    <div className="mx-auto grid max-w-4xl gap-6 px-4 py-10 md:grid-cols-2">
      <section>{sample}</section>
      <section className="dark">{sample}</section>
    </div>
  );
}
