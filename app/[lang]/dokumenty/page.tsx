import type { Metadata } from 'next';
import { Download, FileText } from 'lucide-react';
import PageIntro, { EmptyBox, PageShell } from '@/app/components/content/PageIntro';
import { DOCUMENT_CATEGORIES, pick } from '@/lib/content';
import { fmt } from '@/lib/format';
import { getDictionary, normalizeLocale } from '@/lib/get-dictionary';
import { ensureModuleVisible } from '@/lib/module-page';
import { listDocuments } from '@/lib/public-content';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang } = await params;
  const t = (await getDictionary(lang)).documentsPage;
  return { title: t.metaTitle, description: t.metaDescription, alternates: { canonical: `/${lang}/dokumenty` } };
}

/** Veřejné dokumenty spolku (WEB-012) seskupené podle kategorie. */
export default async function DocumentsPage({ params }: { params: Promise<{ lang: string }> }) {
  const { lang: rawLang } = await params;
  const lang = normalizeLocale(rawLang);
  await ensureModuleVisible('documents', lang, `/${lang}/dokumenty`);
  const dict = await getDictionary(lang);
  const t = dict.documentsPage;
  const documents = await listDocuments();
  const groups = DOCUMENT_CATEGORIES.map((c) => ({ category: c, items: documents.filter((d) => d.category === c) })).filter((g) => g.items.length);

  return (
    <PageShell>
      <PageIntro icon={FileText} badge={t.badge} title={t.title} subtitle={t.subtitle} />
      {groups.length === 0 ? (
        <EmptyBox icon={FileText} text={t.empty} />
      ) : (
        groups.map((group) => (
          <section key={group.category} aria-labelledby={`doc-${group.category}`} className="space-y-4">
            <h2 id={`doc-${group.category}`} className="text-2xl font-extrabold tracking-tight text-black dark:text-white">
              {dict.taxonomy.documentCategories[group.category]}
            </h2>
            <ul className="grid gap-4 md:grid-cols-2">
              {group.items.map((doc) => {
                const title = pick(doc, 'title', lang);
                return (
                  <li key={doc.id} className="flex flex-col gap-4 rounded-[2rem] border-2 border-black p-6 sm:flex-row sm:items-center sm:justify-between dark:border-white">
                    <div className="min-w-0">
                      <p className="font-extrabold text-black dark:text-white">{title}</p>
                      {doc.year ? <p className="text-xs font-black uppercase tracking-[0.12em] text-green-700 dark:text-green-400">{fmt(t.year, { year: doc.year })}</p> : null}
                      {pick(doc, 'description', lang) ? <p className="mt-2 text-sm font-medium text-stone-700 dark:text-stone-300">{pick(doc, 'description', lang)}</p> : null}
                    </div>
                    <a
                      href={doc.file_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={fmt(t.downloadLabel, { title })}
                      className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl border-2 border-black bg-white px-4 py-2 text-xs font-black uppercase tracking-[0.1em] text-black transition hover:border-green-600 hover:bg-green-600 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500 dark:border-white dark:bg-black dark:text-white dark:hover:border-green-500 dark:hover:bg-green-500 dark:hover:text-black"
                    >
                      <Download size={14} aria-hidden="true" />
                      {t.download}
                    </a>
                  </li>
                );
              })}
            </ul>
          </section>
        ))
      )}
    </PageShell>
  );
}
