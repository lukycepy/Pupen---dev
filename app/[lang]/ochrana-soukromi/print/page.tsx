import type { Metadata } from 'next';
import { getLegalDocument } from '@/lib/legal/documents';
import LegalDocumentView from '@/app/[lang]/components/LegalDocumentView';

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang: rawLang } = await params;
  const lang = rawLang === 'en' ? 'en' : 'cs';
  return { title: `${getLegalDocument('privacy', lang).title} – ${lang === 'en' ? 'Print' : 'Tisk'}`, alternates: { canonical: `/${lang}/ochrana-soukromi/print` }, robots: { index: false, follow: true } };
}

export default async function LegalPrintPage({ params }: { params: Promise<{ lang: string }> }) {
  const { lang: rawLang } = await params;
  const lang = rawLang === 'en' ? 'en' : 'cs';
  return <LegalDocumentView doc={getLegalDocument('privacy', lang)} lang={lang} print />;
}
