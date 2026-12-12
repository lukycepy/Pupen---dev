import type { Metadata } from 'next';
import { getSitePageContent } from '@/lib/site/page-content';
import { parsePageBlocks } from '@/lib/site/page-blocks';
import { getLegalDocument } from '@/lib/legal/documents';
import DbContentPage from '@/app/[lang]/components/DbContentPage';
import LegalDocumentView from '@/app/[lang]/components/LegalDocumentView';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang: rawLang } = await params;
  const lang = rawLang === 'en' ? 'en' : 'cs';
  const doc = getLegalDocument('privacy', lang);
  const canonical = `/${lang}/ochrana-soukromi`;
  return {
    title: doc.title,
    description: doc.intro,
    alternates: { canonical, languages: { 'cs-CZ': '/cs/ochrana-soukromi', 'en-US': '/en/ochrana-soukromi' } },
    openGraph: { title: doc.title, description: doc.intro, url: `https://pupen.org${canonical}`, type: 'article' },
  };
}

export default async function LegalPage({ params }: { params: Promise<{ lang: string }> }) {
  const { lang: rawLang } = await params;
  const lang = rawLang === 'en' ? 'en' : 'cs';
  // Kanonický text je v lib/legal/documents.ts. CMS jej přepíše jen záměrně postavenou stránkou z bloků.
  const page = await getSitePageContent('ochrana-soukromi', lang);
  if (parsePageBlocks(page?.content_blocks)?.length) {
    return <DbContentPage title={page?.title || getLegalDocument('privacy', lang).title} html={page?.content_html} blocks={page?.content_blocks} />;
  }
  return <LegalDocumentView doc={getLegalDocument('privacy', lang)} lang={lang} />;
}
