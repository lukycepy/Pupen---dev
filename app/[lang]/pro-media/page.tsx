import type { Metadata } from 'next';
import { getServerSupabase } from '@/lib/supabase-server';
import Link from 'next/link';
import CopyHex from './CopyHex';
import { getDictionary } from '@/lib/get-dictionary';
import { getPublicDiscordLinks, getPublicMediaMentions } from '@/lib/pr/media-mentions';
import MediaMentionsList from '@/app/components/MediaMentionsList';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Pupen – pro média a partnery' };

type Item = { id: string; kind: string; label_cs: string; label_en: string | null; value: string };

export default async function ProMediaPage({ params }: { params: Promise<{ lang: string }> }) {
  const { lang: raw } = await params;
  const lang = raw === 'en' ? 'en' : 'cs';
  const tx = (cs: string, en: string) => (lang === 'en' ? en : cs);
  const res = await getServerSupabase().from('press_kit_items').select('id, kind, label_cs, label_en, value').eq('is_active', true).order('sort_order');
  const items = (res.data || []) as Item[];
  const dict = await getDictionary(lang);
  const tm = dict.mediaMentions as Record<string, string>;
  const ta = dict.publicApi as Record<string, string>;
  const [mentions, discord] = await Promise.all([getPublicMediaMentions(6), getPublicDiscordLinks()]);
  const site = (process.env.NEXT_PUBLIC_SITE_URL || 'https://pupen.org').replace(/\/+$/, '');
  const by = (k: string) => items.filter((i) => i.kind === k);
  const label = (i: Item) => (lang === 'en' && i.label_en ? i.label_en : i.label_cs);
  const h2 = 'text-xs font-black uppercase tracking-[0.2em] mb-4';

  return (
    <div className="bg-white text-black dark:bg-black dark:text-white px-5 py-12">
      <div className="mx-auto max-w-3xl space-y-12">
        <header className="space-y-3">
          <h1 className="text-4xl md:text-5xl font-black tracking-tighter">{tx('Pro média a partnery', 'Press kit')}</h1>
          <p className="text-lg font-medium">
            {tx('Pupen je studentský spolek FAPPZ ČZU. Pořádáme akce, provozujeme komunitu a služby pro studenty a spolupracujeme s fakultou i partnery.',
              'Pupen is the student association of FAFNR CZU. We run events, a community and services for students and work with the faculty and partners.')}
          </p>
        </header>

        {by('stat').length ? (
          <section aria-labelledby="pk-stats">
            <h2 id="pk-stats" className={h2}>{tx('Pupen v číslech', 'Pupen in numbers')}</h2>
            <dl className="grid grid-cols-2 md:grid-cols-3 gap-4">
              {by('stat').map((s) => (
                <div key={s.id} className="rounded-2xl border-2 border-black dark:border-white p-4">
                  <dd className="text-3xl font-black">{s.value}</dd>
                  <dt className="text-xs font-bold uppercase tracking-widest">{label(s)}</dt>
                </div>
              ))}
            </dl>
          </section>
        ) : null}

        {by('file').length || by('link').length ? (
          <section aria-labelledby="pk-dl">
            <h2 id="pk-dl" className={h2}>{tx('Ke stažení', 'Downloads')}</h2>
            <ul className="space-y-2">
              {[...by('file'), ...by('link')].map((f) => (
                <li key={f.id}>
                  <a href={f.value} {...(f.kind === 'file' ? { download: true } : {})} target={/^https?:/i.test(f.value) ? '_blank' : undefined} rel="noopener noreferrer"
                    className="block rounded-xl border-2 border-black dark:border-white px-4 py-3 font-bold hover:bg-green-600 hover:text-white hover:border-green-600 transition">
                    {label(f)}
                  </a>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {by('color').length ? (
          <section aria-labelledby="pk-colors">
            <h2 id="pk-colors" className={h2}>{tx('Barevná paleta (kliknutím zkopírujete HEX)', 'Colour palette (click to copy HEX)')}</h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {by('color').map((c) => <CopyHex key={c.id} hex={c.value} label={label(c)} />)}
            </div>
          </section>
        ) : null}

        <section aria-labelledby="pk-type">
          <h2 id="pk-type" className={h2}>{tx('Typografie', 'Typography')}</h2>
          <p className="text-2xl font-black tracking-tighter">{tx('Nadpisy: systémové bezpatkové písmo, tučné', 'Headings: system sans-serif, bold')}</p>
          <p className="font-medium">{tx('Běžný text: stejné písmo, střední tloušťka.', 'Body text: same typeface, medium weight.')}</p>
        </section>

        <section aria-labelledby="pk-mentions">
          <h2 id="pk-mentions" className={h2}>{tm.title}</h2>
          <MediaMentionsList mentions={mentions} lang={lang} t={tm} />
          {mentions.length >= 6 ? <Link href={`/${lang}/o-nas/media`} className="mt-4 inline-block text-sm font-bold underline">{tm.showAll}</Link> : null}
        </section>

        <section aria-labelledby="pk-api" className="space-y-3">
          <h2 id="pk-api" className={h2}>{ta.title}</h2>
          <p className="font-medium">{ta.lead}</p>
          <pre className="overflow-x-auto rounded-2xl bg-stone-900 p-4 text-xs text-green-300"><code>{`curl "${site}/api/public/v1/events?upcoming=true&limit=10&lang=${lang}"`}</code></pre>
          <ul className="list-disc space-y-1 pl-5 text-sm font-medium">
            <li><code>page</code>, <code>limit</code> (1–100) – {ta.paramPaging}</li>
            <li><code>upcoming=true</code> – {ta.paramUpcoming}</li>
            <li><code>lang=cs|en</code>, <code>category</code> – {ta.paramLang}</li>
          </ul>
          <p className="text-sm text-stone-500">{ta.note}</p>
        </section>

        {discord.length ? (
          <section aria-labelledby="pk-discord">
            <h2 id="pk-discord" className={h2}>Discord</h2>
            <ul className="space-y-2">
              {discord.map((d) => (
                <li key={d.id}>
                  <a href={d.invite_url} target="_blank" rel="noopener noreferrer" className="block rounded-xl border-2 border-black px-4 py-3 font-bold transition hover:border-indigo-600 hover:bg-indigo-600 hover:text-white dark:border-white">
                    {d.label}{d.description ? <span className="block text-sm font-medium opacity-80">{d.description}</span> : null}
                  </a>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {by('contact').length ? (
          <section aria-labelledby="pk-contact">
            <h2 id="pk-contact" className={h2}>{tx('Kontakt', 'Contact')}</h2>
            <ul className="space-y-2">
              {by('contact').map((c) => (
                <li key={c.id} className="font-bold">
                  {label(c)}: {c.value.includes('@') ? <a className="underline" href={`mailto:${c.value}`}>{c.value}</a> : c.value}
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>
    </div>
  );
}
