import AnonTrustBoxClient from './AnonTrustBoxClient';
import LegalDocumentView from '@/app/[lang]/components/LegalDocumentView';
import { getLegalDocument } from '@/lib/legal/documents';

export const metadata = { robots: { index: false, follow: false } };

export default async function AnonTrustBoxPage({ params }: { params: Promise<{ lang: string }> }) {
  const { lang: rawLang } = await params;
  const lang = rawLang === 'en' ? 'en' : 'cs';
  return (
    <>
      <AnonTrustBoxClient />
      {/* SEC-034/035: právní poučení – přesný popis mazání e-mailu, nulového logování a šifrování */}
      <div id="pravni-pouceni" className="max-w-4xl mx-auto px-6 pb-20 scroll-mt-24">
        <LegalDocumentView doc={getLegalDocument('trustbox', lang)} lang={lang} embedded />
      </div>
    </>
  );
}
