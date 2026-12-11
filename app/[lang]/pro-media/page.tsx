import type { Metadata } from 'next';
import { getServerSupabase } from '@/lib/supabase-server';
import CopyHex from './CopyHex';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Pupen – pro média a partnery' };

type Item = { id: string; kind: string; label_cs: string; label_en: string | null; value: string };

export default async function ProMediaPage({ params }: { params: Promise<{ lang: string }> }) {
  const { lang: raw } = await params;
  const lang = raw === 'en' ? 'en' : 'cs';
  const tx = (cs: string, en: string) => (lang === 'en' ? en : cs);
  const res = await getServerSupabase().from('press_kit_items').select('id, kind, label_cs, label_en, value').eq('is_active', true).order('sort_order');
  const items = (res.data || []) as Item[];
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
