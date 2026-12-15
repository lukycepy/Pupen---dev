import type { Metadata } from 'next';
import Link from 'next/link';
import { KeyRound, Lock, ShieldCheck } from 'lucide-react';
import PageIntro, { PageShell } from '@/app/components/content/PageIntro';
import Notice from '@/app/components/ui/Notice';
import { secondaryButtonClass } from '@/app/components/ui/formStyles';
import { getDictionary, normalizeLocale } from '@/lib/get-dictionary';
import { ensureModuleVisible } from '@/lib/module-page';
import { isTrustboxConfigured } from '@/lib/trustbox-crypto';
import TrustboxForm from './TrustboxForm';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang } = await params;
  const t = (await getDictionary(lang)).trustboxPage;
  return { title: t.metaTitle, description: t.metaDescription, alternates: { canonical: `/${lang}/schranka-duvery` }, referrer: 'no-referrer' };
}

/** Schránka důvěry (ADM-003): anonymní podání, právní informace o tom, co se ukládá (SEC-035). */
export default async function TrustboxPage({ params }: { params: Promise<{ lang: string }> }) {
  const { lang: rawLang } = await params;
  const lang = normalizeLocale(rawLang);
  await ensureModuleVisible('trustbox', lang, `/${lang}/schranka-duvery`);
  const t = (await getDictionary(lang)).trustboxPage;
  const privacy = Object.values(t.privacy);

  return (
    <PageShell>
      <PageIntro compact icon={ShieldCheck} badge={t.badge} title={t.title} subtitle={t.subtitle} />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <section aria-labelledby="trustbox-form" className="rounded-2xl border-2 border-black bg-white p-5 sm:p-6 dark:border-white dark:bg-black">
          <h2 id="trustbox-form" className="mb-5 text-lg font-extrabold text-black dark:text-white">
            {t.formTitle}
          </h2>
          {isTrustboxConfigured() ? <TrustboxForm /> : <Notice tone="error">{t.notConfigured}</Notice>}
        </section>
        <aside className="space-y-6">
          <section aria-labelledby="trustbox-code" className="space-y-3 rounded-2xl border-2 border-black bg-white p-5 dark:border-white dark:bg-black">
            <h2 id="trustbox-code" className="flex items-center gap-2 text-base font-extrabold text-black dark:text-white">
              <KeyRound size={16} className="text-green-600 dark:text-green-400" aria-hidden="true" />
              {t.haveCode}
            </h2>
            <p className="text-sm font-medium text-stone-600 dark:text-stone-300">{t.haveCodeText}</p>
            <Link href={`/${lang}/schranka-duvery/podnet`} className={secondaryButtonClass}>
              {t.openThread}
            </Link>
          </section>
          <section aria-labelledby="trustbox-privacy" className="space-y-3 rounded-2xl border-2 border-black bg-white p-5 dark:border-white dark:bg-black">
            <h2 id="trustbox-privacy" className="flex items-center gap-2 text-base font-extrabold text-black dark:text-white">
              <Lock size={16} className="text-green-600 dark:text-green-400" aria-hidden="true" />
              {t.privacyTitle}
            </h2>
            <ul className="list-disc space-y-2 pl-5 text-sm font-medium text-stone-700 dark:text-stone-300">
              {privacy.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </section>
        </aside>
      </div>
    </PageShell>
  );
}
