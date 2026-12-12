import Link from 'next/link';
import { Handshake, ArrowLeft } from 'lucide-react';
import { getDictionary } from '@/lib/get-dictionary';
import { getSitePageContent } from '@/lib/site/page-content';
import PageHeader from '@/app/components/ui/PageHeader';
import Panel from '@/app/components/ui/Panel';
import PageBlocksRenderer from '@/app/[lang]/components/PageBlocksRenderer';
import { parsePageBlocks } from '@/lib/site/page-blocks';
import { getModuleVisibility } from '@/lib/site/modules-server';

// Obsah se načítá z tabulky `site_page_contents` a je editovatelný v adminu.
// Bez tohoto by Next stránku předrenderoval při buildu a změny z adminu by se
// na webu projevily až po dalším nasazení.
export const dynamic = 'force-dynamic';

export default async function PartnershipPage({ params }: { params: Promise<{ lang: string }> }) {
  const { lang: rawLang } = await params;
  const lang = rawLang === 'en' ? 'en' : 'cs';
  const dict = await getDictionary(lang);
  const common = dict?.common || {};

  const page = await getSitePageContent('partnerstvi', lang);
  const title = page?.title || (lang === 'en' ? 'Partnership' : 'Partnerství');
  const subtitle = lang === 'en' ? 'Cooperation and sponsors' : 'Spolupráce a sponzoři';
  const blocks = parsePageBlocks(page?.content_blocks);
  const partnersPortal = (await getModuleVisibility('partners_portal').catch(() => 'hidden')) !== 'hidden';

  return (
    <div className="min-h-screen bg-stone-50 pt-16 pb-24">
      <div className="max-w-3xl mx-auto px-6">
        <PageHeader
          icon={Handshake}
          badge={lang === 'en' ? 'Partnership' : 'Partnerství'}
          title={title}
          subtitle={subtitle}
          actions={
            <Link
              href={`/${lang}`}
              className="inline-flex items-center gap-2 rounded-xl px-4 py-3 text-[10px] font-black uppercase tracking-widest border border-stone-200 bg-white text-stone-700 hover:bg-stone-50 transition"
            >
              <ArrowLeft size={16} />
              {common.back || (lang === 'en' ? 'Back' : 'Zpět')}
            </Link>
          }
        />

        {partnersPortal ? (
          <Link href={`/${lang}/partneri`} className="mt-6 inline-flex items-center gap-2 rounded-2xl border-2 border-green-700 dark:border-green-400 px-5 py-3 text-sm font-black text-green-800 dark:text-green-200 hover:bg-green-50 dark:hover:bg-green-950 transition">
            <Handshake size={16} /> {dict.partnersPage.moreLink}
          </Link>
        ) : null}

        <Panel className="mt-8" padded>
          {blocks?.length ? (
            <div className="bg-white border border-stone-100 rounded-[2rem] p-6 shadow-sm">
              <PageBlocksRenderer blocks={blocks} />
            </div>
          ) : page?.content_html ? (
            <div className="bg-white border border-stone-100 rounded-[2rem] p-6 shadow-sm">
              <div className="prose prose-stone max-w-none" dangerouslySetInnerHTML={{ __html: page.content_html }} />
            </div>
          ) : (
            <div className="bg-white border border-stone-100 rounded-[2rem] p-6 shadow-sm">
              <div className="text-sm text-stone-600 font-medium">
                {lang === 'en'
                  ? 'Partnership page content is not set yet. You can edit it in Admin → Pages.'
                  : 'Obsah stránky partnerství ještě není nastavený. Upravte ho v Admin → Stránky.'}
              </div>
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
}
