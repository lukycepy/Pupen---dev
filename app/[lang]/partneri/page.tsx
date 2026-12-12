import Image from 'next/image';
import { Handshake, ExternalLink } from 'lucide-react';
import { getDictionary } from '@/lib/get-dictionary';
import { enforcePageModule } from '@/lib/site/modules-server';
import { getServerSupabase } from '@/lib/supabase-server';
import PartnerInquiryForm from './PartnerInquiryForm';

export const dynamic = 'force-dynamic';

type PartnerRow = { id: string; name: string; description: string | null; tier: string | null; logo_url: string | null; link_url: string | null; url: string | null };

async function loadPartners(): Promise<PartnerRow[]> {
  const res = await getServerSupabase()
    .from('partners')
    .select('id, name, description, tier, logo_url, link_url, url, is_public, sort_order')
    .eq('is_public', true)
    .order('sort_order', { ascending: true })
    .order('name', { ascending: true })
    .limit(100);
  return res.error ? [] : ((res.data || []) as PartnerRow[]);
}

const safeHref = (v: string | null) => (v && /^https?:\/\//i.test(v) ? v : null);

export default async function PartnersPage({ params }: { params: Promise<{ lang: string }> }) {
  await enforcePageModule('partners_portal');
  const { lang: raw } = await params;
  const lang = raw === 'en' ? 'en' : 'cs';
  const t = (await getDictionary(lang)).partnersPage;
  const partners = await loadPartners();

  return (
    <div className="min-h-screen bg-stone-50 dark:bg-stone-950 pt-20 pb-24">
      <div className="max-w-5xl mx-auto px-6 space-y-10">
        <header>
          <div className="inline-flex items-center gap-2 rounded-full bg-green-100 dark:bg-green-950 text-green-800 dark:text-green-300 px-3 py-1 text-[10px] font-black uppercase tracking-widest">
            <Handshake size={14} /> {t.badge}
          </div>
          <h1 className="mt-4 text-4xl md:text-5xl font-black tracking-tight text-stone-900 dark:text-white">{t.title}</h1>
          <p className="mt-3 max-w-2xl text-stone-600 dark:text-stone-300 font-medium">{t.subtitle}</p>
        </header>

        <section aria-labelledby="partners-list">
          <h2 id="partners-list" className="text-xl font-black text-stone-900 dark:text-white mb-4">{t.listTitle}</h2>
          {partners.length ? (
            <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {partners.map((p) => {
                const href = safeHref(p.link_url) || safeHref(p.url);
                return (
                  <li key={p.id} className="rounded-3xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-900 p-5 flex flex-col gap-3">
                    <div className="h-16 flex items-center">
                      {p.logo_url ? (
                        <Image src={p.logo_url} alt={p.name} width={160} height={64} unoptimized className="max-h-16 w-auto object-contain dark:bg-white dark:rounded-xl dark:p-1" />
                      ) : (
                        <span className="text-lg font-black text-stone-900 dark:text-white">{p.name}</span>
                      )}
                    </div>
                    <div className="font-black text-stone-900 dark:text-white">{p.name}</div>
                    {p.description ? <p className="text-sm text-stone-600 dark:text-stone-300 line-clamp-4">{p.description}</p> : null}
                    {href ? (
                      <a href={href} target="_blank" rel="noopener noreferrer" className="mt-auto inline-flex items-center gap-1 text-xs font-black text-green-700 dark:text-green-400 hover:underline">
                        {t.visit} <ExternalLink size={12} />
                      </a>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="rounded-3xl border border-dashed border-stone-300 dark:border-stone-700 p-8 text-center text-sm font-bold text-stone-500 dark:text-stone-400">{t.empty}</p>
          )}
        </section>

        <section aria-labelledby="partners-form" className="rounded-[2rem] border border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-900 p-6 md:p-8">
          <h2 id="partners-form" className="text-xl font-black text-stone-900 dark:text-white">{t.formTitle}</h2>
          <p className="mt-2 text-sm text-stone-600 dark:text-stone-300">{t.formHint}</p>
          <PartnerInquiryForm lang={lang} />
        </section>
      </div>
    </div>
  );
}
