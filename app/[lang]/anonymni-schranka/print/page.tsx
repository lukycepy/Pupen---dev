import { getLegalDocument } from '@/lib/legal/documents';
import LegalDocumentView from '@/app/[lang]/components/LegalDocumentView';

export const metadata = { robots: { index: false, follow: false } };

export default async function TrustBoxLegalPrintPage({ params }: { params: Promise<{ lang: string }> }) {
  const { lang: rawLang } = await params;
  const lang = rawLang === 'en' ? 'en' : 'cs';
  return <LegalDocumentView doc={getLegalDocument('trustbox', lang)} lang={lang} print />;
}
