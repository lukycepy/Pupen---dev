import Link from 'next/link';
import { APPLICANTS_CONFIG as C } from '@/lib/applicants/config';

export const dynamic = 'force-static';

export default async function UchazeciPage({ params }: { params: Promise<{ lang: string }> }) {
  const { lang: rawLang } = await params;
  const lang = rawLang === 'en' ? 'en' : 'cs';
  const tx = (cs: string, en: string) => (lang === 'en' ? en : cs);
  const pick = (o: { cs: string; en: string }) => o[lang];
  return (
    <div className="min-h-screen bg-stone-50 py-24 px-6">
      <div className="max-w-4xl mx-auto space-y-12">
        <div className="text-center space-y-3">
          <h1 className="text-5xl font-black text-stone-900 uppercase tracking-tighter">{tx('Pro uchazeče', 'For applicants')}</h1>
          <p className="text-lg text-stone-500 font-medium">{tx('Přemýšlíš o studiu na FAPPZ ČZU? Tady je to hlavní.', 'Thinking about studying at FAPPZ ČZU? Here is what matters.')}</p>
        </div>
        <section className="bg-white border rounded-3xl p-8 shadow-sm">
          <h2 className="text-2xl font-black text-stone-900 mb-4">{tx('Proč FAPPZ ČZU', 'Why FAPPZ ČZU')}</h2>
          <ul className="space-y-2 list-disc pl-5 text-stone-700 font-medium">{C.reasons.map((r, i) => <li key={i}>{pick(r)}</li>)}</ul>
        </section>
        <section className="bg-white border rounded-3xl p-8 shadow-sm">
          <h2 className="text-2xl font-black text-stone-900 mb-4">{tx('Jak funguje studium', 'How studying works')}</h2>
          <ol className="space-y-2 list-decimal pl-5 text-stone-700 font-medium">{C.steps.map((s, i) => <li key={i}>{pick(s)}</li>)}</ol>
        </section>
        <section className="bg-white border rounded-3xl p-8 shadow-sm">
          <h2 className="text-2xl font-black text-stone-900 mb-4">{tx('Ambasadoři – zeptej se studentů', 'Ambassadors – ask a student')}</h2>
          {C.ambassadors.length ? (
            <ul className="space-y-2 text-stone-700 font-medium">{C.ambassadors.map((a, i) => <li key={i}><b>{a.name}</b> · {a.role} · {a.contact}</li>)}</ul>
          ) : (
            <p className="text-stone-700 font-medium">{tx('Napiš nám přes ', 'Write to us via the ')}<Link className="text-green-700 font-bold underline" href={`/${lang}/kontakt`}>{tx('kontaktní formulář', 'contact form')}</Link>{tx(' a propojíme tě se studentem tvého oboru.', ' and we will connect you with a student of your programme.')}</p>
          )}
        </section>
        <div className="grid sm:grid-cols-2 gap-5">
          <Link href={`/${lang}/pruvodce`} className="bg-green-600 text-white rounded-3xl p-6 font-black text-lg hover:bg-green-700 transition">{tx('Průvodce prváka →', "Freshman's guide →")}</Link>
          <Link href={`/${lang}/patroni`} className="bg-white border-2 border-green-600 text-green-700 rounded-3xl p-6 font-black text-lg hover:bg-green-50 transition sm:col-span-2">{tx('Patroni pro prváky – starší student ti pomůže se startem →', 'Freshman mentors – an older student helps you get started →')}</Link>
          <a href={C.openDayUrl} target="_blank" rel="noopener noreferrer" className="bg-white border-2 border-green-600 text-green-700 rounded-3xl p-6 font-black text-lg hover:bg-green-50 transition">{tx('Den otevřených dveří →', 'Open day →')}</a>
        </div>
      </div>
    </div>
  );
}
