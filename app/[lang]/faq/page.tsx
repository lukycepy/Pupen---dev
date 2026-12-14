import type { Metadata } from 'next';
import { HelpCircle } from 'lucide-react';
import PageIntro, { EmptyBox, PageShell } from '@/app/components/content/PageIntro';
import { getDictionary, normalizeLocale } from '@/lib/get-dictionary';
import { ensureModuleVisible } from '@/lib/module-page';
import { getModuleAccess, listFaq } from '@/lib/public-content';
import FaqList from './FaqList';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang } = await params;
  const t = (await getDictionary(lang)).faqPage;
  return { title: t.metaTitle, description: t.metaDescription, alternates: { canonical: `/${lang}/faq` } };
}

/** FAQ s živým vyhledáváním a filtrem kategorií (WEB-019). */
export default async function FaqPage({ params }: { params: Promise<{ lang: string }> }) {
  const { lang: rawLang } = await params;
  const lang = normalizeLocale(rawLang);
  await ensureModuleVisible('faq', lang, `/${lang}/faq`);
  const dict = await getDictionary(lang);
  const t = dict.faqPage;
  const [items, contactAccess] = await Promise.all([listFaq(), getModuleAccess('contact')]);

  return (
    <PageShell narrow>
      <PageIntro icon={HelpCircle} badge={t.badge} title={t.title} subtitle={t.subtitle} />
      {items.length === 0 ? <EmptyBox icon={HelpCircle} text={t.empty} /> : <FaqList items={items} contactHref={contactAccess === 'ok' ? `/${lang}/kontakt` : null} />}
    </PageShell>
  );
}
