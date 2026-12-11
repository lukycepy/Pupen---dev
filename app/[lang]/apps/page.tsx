import Link from 'next/link';
import { Bus, Utensils, Map as MapIcon, Phone, KeyRound, BookOpen, GraduationCap, School } from 'lucide-react';

import { getServerSupabase } from '@/lib/supabase-server';

export const dynamic = 'force-dynamic';

async function isCanteenPublic() {
  try {
    const r = await getServerSupabase().from('canteen_sync_state').select('public_enabled').eq('id', 1).maybeSingle();
    return !!r.data?.public_enabled;
  } catch {
    return false;
  }
}

export default async function AppsHubPage({ params }: { params: Promise<{ lang: string }> }) {
  const { lang: rawLang } = await params;
  const lang = rawLang === 'en' ? 'en' : 'cs';
  const tx = (cs: string, en: string) => (lang === 'en' ? en : cs);
  const canteenOn = await isCanteenPublic();
  const tools = [
    { href: 'doprava', icon: Bus, title: tx('Odjezdy MHD', 'Live departures'), sub: tx('Linky 107 a 147 živě', 'Lines 107 and 147 live') },
    { href: 'menza', icon: Utensils, title: tx('Menu menzy', 'Canteen menu'), sub: tx('Co se dnes vaří', "Today's menu") },
    { href: 'mapa', icon: MapIcon, title: tx('Mapa kampusu', 'Campus map'), sub: tx('AED, pítka, mikrovlnky, boxy', 'AED, fountains, microwaves, lockers') },
    { href: 'kontakt', icon: Phone, title: 'Pupen Linka', sub: tx('Důležité kontakty a pomoc', 'Important contacts and help') },
    { href: 'ztraty-a-nalezy', icon: KeyRound, title: tx('Ztráty a nálezy', 'Lost & found'), sub: tx('ISIC, klíče, věci', 'ISIC, keys, belongings') },
    { href: 'burza', icon: BookOpen, title: tx('Burza učebnic', 'Textbook exchange'), sub: tx('Skripta a učebnice', 'Notes and textbooks') },
    { href: 'doucovani', icon: GraduationCap, title: tx('Doučování', 'Tutoring'), sub: tx('Nabídky a poptávky mezi studenty', 'Offers and requests between students') },
    { href: 'uchazeci', icon: School, title: tx('Pro uchazeče', 'For applicants'), sub: tx('Proč studovat na FAPPZ', 'Why study at FAPPZ') },
  ].filter((t) => t.href !== 'menza' || canteenOn);
  return (
    <div className="min-h-screen bg-stone-50 py-24 px-6">
      <div className="max-w-5xl mx-auto space-y-10">
        <div className="text-center space-y-3">
          <h1 className="text-5xl font-black text-stone-900 uppercase tracking-tighter">Apps Hub</h1>
          <p className="text-lg text-stone-500 font-medium">{tx('Všechny studentské nástroje na jednom místě.', 'All student tools in one place.')}</p>
        </div>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {tools.map((t) => (
            <Link key={t.href} href={`/${lang}/${t.href}`} className="bg-white border rounded-3xl p-6 shadow-sm hover:shadow-lg hover:border-green-300 transition block">
              <t.icon size={28} className="text-green-600 mb-3" />
              <div className="text-xl font-black text-stone-900">{t.title}</div>
              <div className="text-sm text-stone-500 font-medium">{t.sub}</div>
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}
