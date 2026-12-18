import type { Metadata } from 'next';
import { ExternalLink, FileDown, Handshake, Mail } from 'lucide-react';
import PageIntro, { PageShell } from '@/app/components/content/PageIntro';
import { getDictionary, normalizeLocale } from '@/lib/get-dictionary';
import { ensureModuleVisible } from '@/lib/module-page';
import { groupByTier, type PartnerPage, type PublicPartner } from '@/lib/partners';
import { getReaderSupabase } from '@/lib/public-content';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang } = await params;
  const t = (await getDictionary(lang)).partnersPage;
  return { title: t.metaTitle, description: t.subtitle, alternates: { canonical: `/${lang}/partneri` } };
}

async function loadPartners(): Promise<{ page: PartnerPage | null; partners: PublicPartner[] }> {
  const client = await getReaderSupabase();
  if (!client) return { page: null, partners: [] };
  try {
    const { data, error } = await client.rpc('public_partners');
    if (error) throw error;
    const value = (data ?? null) as { page: PartnerPage | null; partners: PublicPartner[] } | null;
    return { page: value?.page ?? null, partners: value?.partners ?? [] };
  } catch (error) {
    console.error('[partneri]', error instanceof Error ? error.message : error);
    return { page: null, partners: [] };
  }
}

/** Partneři a sponzoři (WEB-017) a Spolupráce s media kitem (WEB-018). */
export default async function PartnersPage({ params }: { params: Promise<{ lang: string }> }) {
  const { lang: rawLang } = await params;
  const lang = normalizeLocale(rawLang);
  await ensureModuleVisible('partners', lang, `/${lang}/partneri`);
  const t = (await getDictionary(lang)).partnersPage;
  const { page, partners } = await loadPartners();
  const pick = (cs: string | undefined, en: string | undefined) => (lang === 'en' && en?.trim() ? en : (cs ?? ''));
  const intro = pick(page?.intro_cs, page?.intro_en);
  const offer = pick(page?.offer_cs, page?.offer_en);

  return (
    <PageShell>
      <PageIntro compact icon={Handshake} badge={t.badge} title={t.title} subtitle={intro || t.subtitle} />
      {partners.length ? (
        groupByTier(partners).map((group) => (
          <section key={group.tier} aria-labelledby={`tier-${group.tier}`} className="space-y-3">
            <h2 id={`tier-${group.tier}`} className="text-xs font-black uppercase tracking-[0.18em] text-green-700 dark:text-green-400">
              {t.tiers[group.tier]}
            </h2>
            <ul className={`grid gap-4 ${group.tier === 'general' ? 'sm:grid-cols-1' : 'sm:grid-cols-2 lg:grid-cols-3'}`}>
              {group.items.map((p) => {
                const body = (
                  <>
                    {p.logo_url ? (
                      // eslint-disable-next-line @next/next/no-img-element -- logo z veřejného bucketu, rozměry řídí CSS
                      <img decoding="async" src={p.logo_url} alt={p.name} loading="lazy" className="h-20 w-full rounded-lg bg-white object-contain p-2" />
                    ) : (
                      <span className="flex h-20 items-center justify-center text-xl font-extrabold text-black dark:text-white">{p.name}</span>
                    )}
                    <span className="flex items-center gap-1 text-sm font-extrabold text-black dark:text-white">
                      {p.name}
                      {p.url ? <ExternalLink size={12} aria-hidden="true" /> : null}
                    </span>
                    {pick(p.text_cs, p.text_en) ? <span className="text-xs font-medium text-stone-600 dark:text-stone-300">{pick(p.text_cs, p.text_en)}</span> : null}
                  </>
                );
                const cls = 'flex h-full flex-col gap-2 rounded-2xl border-2 border-black bg-white p-4 dark:border-white dark:bg-black';
                return (
                  <li key={p.id}>
                    {p.url ? (
                      <a href={p.url} target="_blank" rel="noopener sponsored" className={`${cls} transition hover:border-green-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500 dark:hover:border-green-500`}>
                        {body}
                      </a>
                    ) : (
                      <div className={cls}>{body}</div>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))
      ) : (
        <p className="text-sm font-bold text-stone-500 dark:text-stone-400">{t.empty}</p>
      )}

      <section id="spoluprace" aria-labelledby="cooperation" className="space-y-4 rounded-2xl border-2 border-black bg-white p-5 sm:p-6 dark:border-white dark:bg-black">
        <h2 id="cooperation" className="text-lg font-extrabold text-black dark:text-white">
          {t.cooperationTitle}
        </h2>
        <p className="whitespace-pre-line text-sm font-medium text-stone-700 dark:text-stone-300">{offer || t.cooperationFallback}</p>
        <div className="flex flex-wrap gap-3">
          {page?.media_kit_url ? (
            <a href={page.media_kit_url} target="_blank" rel="noopener" className="inline-flex items-center gap-2 rounded-xl border-2 border-green-600 bg-green-600 px-4 py-2 text-xs font-black uppercase tracking-[0.1em] text-white hover:bg-green-700 dark:border-green-500 dark:bg-green-500 dark:text-black dark:hover:bg-green-400">
              <FileDown size={16} aria-hidden="true" />
              {t.mediaKit}
            </a>
          ) : null}
          {page?.contact_email ? (
            <a href={`mailto:${page.contact_email}`} className="inline-flex items-center gap-2 rounded-xl border-2 border-black px-4 py-2 text-xs font-black uppercase tracking-[0.1em] text-black hover:border-green-600 hover:text-green-700 dark:border-white dark:text-white dark:hover:border-green-500 dark:hover:text-green-400">
              <Mail size={16} aria-hidden="true" />
              {page.contact_email}
            </a>
          ) : null}
        </div>
      </section>
    </PageShell>
  );
}
