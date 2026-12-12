import Image from 'next/image';
import type { Metadata } from 'next';
import { getServerSupabase } from '@/lib/supabase-server';
import IgLinkButton from './IgLinkButton';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: 'Pupen – odkazy', robots: { index: false } };

export default async function IgPage({ params }: { params: Promise<{ lang: string }> }) {
  const { lang: raw } = await params;
  const lang = raw === 'en' ? 'en' : 'cs';
  const tx = (cs: string, en: string) => (lang === 'en' ? en : cs);
  const sb = getServerSupabase();

  const [linksRes, eventRes] = await Promise.all([
    sb.from('ig_links').select('id, title_cs, title_en, url, highlight').eq('is_active', true).order('sort_order').order('created_at'),
    sb.from('events').select('id, title, title_en, date, location, location_en').is('deleted_at', null)
      .gte('date', new Date(Date.now() - 12 * 3600_000).toISOString()).order('date').limit(1),
  ]);
  const links = linksRes.data || [];
  const ev = eventRes.data?.[0];
  const fmt = (d: string) =>
    new Date(d).toLocaleString(lang === 'en' ? 'en-GB' : 'cs-CZ', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Prague' });

  return (
    <div className="min-h-[80vh] bg-white text-black dark:bg-black dark:text-white px-5 py-10 flex justify-center">
      <div className="w-full max-w-md space-y-6">
        <header className="text-center space-y-3">
          <Image src="/logo.png" alt="Logo Spolek Pupen" width={88} height={88} className="mx-auto rounded-full border-2 border-black dark:border-white" priority />
          <h1 className="text-3xl font-black tracking-tighter">Pupen</h1>
          <p className="text-sm font-medium">{tx('Studentský spolek FAPPZ ČZU. Akce, komunita a služby pro studenty.', 'Student association of FAFNR CZU. Events, community and services for students.')}</p>
        </header>

        {ev ? (
          <a href={`/${lang}/akce/${ev.id}`} className="block rounded-2xl border-2 border-green-600 p-4 text-center hover:bg-green-50 dark:hover:bg-green-950 transition">
            <div className="text-[10px] font-black uppercase tracking-[0.2em] text-green-600">{tx('Nejbližší akce', 'Next event')}</div>
            <div className="mt-1 text-lg font-black">{lang === 'en' && ev.title_en ? ev.title_en : ev.title}</div>
            <div className="text-xs font-medium">
              {fmt(ev.date)}{(lang === 'en' ? ev.location_en || ev.location : ev.location) ? ` · ${lang === 'en' ? ev.location_en || ev.location : ev.location}` : ''}
            </div>
          </a>
        ) : null}

        <nav aria-label={tx('Odkazy', 'Links')} className="space-y-3">
          {links.map((l) => (
            <IgLinkButton key={l.id} id={l.id} href={l.url} highlight={!!l.highlight}>
              {lang === 'en' && l.title_en ? l.title_en : l.title_cs}
            </IgLinkButton>
          ))}
          {!links.length ? <p className="text-center text-sm">{tx('Aktuální odkazy zatím nejsou zveřejněné – sleduj náš Instagram.', 'No links are published yet – follow our Instagram.')}</p> : null}
        </nav>
      </div>
    </div>
  );
}
