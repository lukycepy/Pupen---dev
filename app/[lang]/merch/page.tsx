import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ShoppingBag } from 'lucide-react';
import { getDictionary } from '@/lib/get-dictionary';
import { getPublicSitePages } from '@/lib/site/public-config-server';
import PageHeader from '@/app/components/ui/PageHeader';
import MerchShopClient from './MerchShopClient';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang: rawLang } = await params;
  const dict = await getDictionary(rawLang === 'en' ? 'en' : 'cs');
  return { title: dict.merchPage.title, description: dict.merchPage.subtitle };
}

export default async function MerchPage({ params }: { params: Promise<{ lang: string }> }) {
  const { lang: rawLang } = await params;
  const lang = rawLang === 'en' ? 'en' : 'cs';
  // Stránku lze skrýt v Pupen Control → Web (SiteConfigTab).
  const pages = await getPublicSitePages().catch(() => ({} as Record<string, { enabled?: boolean }>));
  if (pages?.merch?.enabled === false) notFound();
  const dict = await getDictionary(lang);
  const t = dict.merchPage;

  return (
    <div className="min-h-screen bg-stone-50 pt-16 pb-24">
      <div className="max-w-6xl mx-auto px-6">
        <PageHeader icon={ShoppingBag} badge={t.badge} title={t.title} subtitle={t.subtitle} />
        <MerchShopClient lang={lang} />
      </div>
    </div>
  );
}
