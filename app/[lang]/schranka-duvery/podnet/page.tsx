import type { Metadata } from 'next';
import { ShieldCheck } from 'lucide-react';
import PageIntro, { PageShell } from '@/app/components/content/PageIntro';
import { getDictionary, normalizeLocale } from '@/lib/get-dictionary';
import { ensureModuleVisible } from '@/lib/module-page';
import TrustboxThreadView from './TrustboxThreadView';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang } = await params;
  return { title: (await getDictionary(lang)).trustboxPage.threadMetaTitle, robots: { index: false, follow: false }, referrer: 'no-referrer' };
}

/** Vlákno podnětu podle přístupového kódu (ADM-004). Kód je jen v prohlížeči (fragment URL / sessionStorage). */
export default async function TrustboxThreadPage({ params }: { params: Promise<{ lang: string }> }) {
  const { lang: rawLang } = await params;
  const lang = normalizeLocale(rawLang);
  await ensureModuleVisible('trustbox', lang, `/${lang}/schranka-duvery/podnet`);
  const t = (await getDictionary(lang)).trustboxPage;
  return (
    <PageShell narrow>
      <PageIntro compact icon={ShieldCheck} badge={t.badge} title={t.threadTitle} />
      <TrustboxThreadView />
    </PageShell>
  );
}
