import Link from 'next/link';
import Image from 'next/image';
import { ArrowRight, Calendar, Leaf, Mail, Newspaper, Users } from 'lucide-react';
import { getDictionary, normalizeLocale } from '@/lib/get-dictionary';

/**
 * Homepage Design Shellu. Čistě statická (jen slovník), žádné dotazy do DB.
 * Sekce #akce a #novinky jsou připravené pro moduly Akce / Novinky: až modul vznikne
 * (za feature flagem v `module_settings`), nahradí prázdný stav skutečným výpisem.
 */
export default async function HomePage({ params }: { params: Promise<{ lang: string }> }) {
  const { lang: rawLang } = await params;
  const lang = normalizeLocale(rawLang);
  const dict = await getDictionary(lang);
  const t = dict.homePage;
  const contactEmail = dict.footer.contactEmail;

  const features = [
    { Icon: Users, title: t.feat1Title, text: t.feat1Text },
    { Icon: Calendar, title: t.feat2Title, text: t.feat2Text },
    { Icon: Leaf, title: t.feat3Title, text: t.feat3Text },
  ];

  return (
    <div className="min-h-screen bg-white dark:bg-black text-black dark:text-white font-sans selection:bg-green-100 selection:text-green-900">
      {/* --- HERO --- */}
      <header className="relative min-h-[70vh] sm:min-h-[85vh] lg:min-h-[90vh] flex items-center justify-center text-center px-4 overflow-visible bg-black">
        <div className="absolute inset-0 z-0">
          <div className="absolute inset-0 bg-gradient-to-b from-black/60 via-black/20 to-black/40 z-10" />
          <Image src="/img/prezentace_pupen.jpg" alt={t.heroImageAlt} fill priority sizes="100vw" className="object-cover" />
        </div>
        <div className="relative z-20 w-full max-w-5xl mx-auto -mt-10 sm:-mt-20">
          <h1 className="text-4xl sm:text-6xl md:text-7xl lg:text-8xl font-extrabold mb-4 leading-tight tracking-tighter text-white drop-shadow-2xl px-2">
            {t.heroTitleStart} <span className="text-green-400">{t.heroTitleGreen}</span>.
          </h1>
          <p className="text-sm sm:text-xl lg:text-2xl mb-8 text-stone-100/90 max-w-2xl mx-auto font-medium px-6">{t.heroSub}</p>
        </div>
      </header>

      {/* --- RYCHLÝ PŘEHLED --- */}
      <section className="relative z-40 px-4 sm:px-6 max-w-6xl mx-auto -mt-24 sm:-mt-34">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5 sm:gap-6">
          {features.map(({ Icon, title, text }) => (
            <div
              key={title}
              className="group rounded-[2rem] border-2 border-black bg-white p-8 text-center transition-all duration-300 hover:-translate-y-2 hover:border-green-600 hover:bg-green-50 dark:border-white dark:bg-black dark:hover:border-green-500 dark:hover:bg-green-950"
            >
              <div className="w-14 h-14 mx-auto bg-white dark:bg-black rounded-2xl flex items-center justify-center mb-6 group-hover:scale-110 group-hover:bg-green-600 transition-all duration-500 border-2 border-black dark:border-white group-hover:border-green-600 dark:group-hover:border-green-600">
                <Icon className="w-7 h-7 text-green-600 dark:text-green-400 group-hover:text-white transition-colors duration-500" aria-hidden="true" />
              </div>
              <h3 className="text-xl font-bold mb-3 text-black dark:text-white tracking-tight">{title}</h3>
              <p className="text-black dark:text-white text-sm leading-relaxed px-2">{text}</p>
              <div className="w-0 h-1 bg-green-500 mx-auto mt-6 rounded-full group-hover:w-12 transition-all duration-500" />
            </div>
          ))}
        </div>
      </section>

      {/* --- O NÁS --- */}
      <section id="o-nas" className="scroll-mt-20 py-20 sm:py-16 px-6 max-w-6xl mx-auto overflow-hidden">
        <div className="grid lg:grid-cols-2 gap-12 lg:gap-20 items-center">
          <div className="order-2 lg:order-1">
            <span className="text-green-600 dark:text-green-400 font-bold uppercase tracking-widest text-xs sm:text-sm mb-3 block">{t.aboutBadge}</span>
            <h2 className="text-3xl sm:text-4xl lg:text-5xl font-extrabold text-black dark:text-white mb-6 leading-tight">
              {t.aboutTitleStart}{' '}
              <span className="text-green-600 dark:text-green-400 underline decoration-4 decoration-green-200 dark:decoration-green-800">{t.aboutTitleUnderline}</span>.
            </h2>
            <div className="space-y-5 text-base sm:text-lg text-stone-500 dark:text-stone-400 leading-relaxed">
              <p>{t.aboutP1}</p>
              <p>{t.aboutP2}</p>
            </div>
          </div>
          <div className="relative order-1 lg:order-2 px-4 sm:px-0">
            <div className="absolute -inset-4 bg-green-50 dark:bg-green-950 rounded-3xl rotate-2 -z-10 hidden sm:block border-2 border-green-600 dark:border-green-400" />
            <Image
              src="/img/listopad_pupen.jpg"
              alt={t.aboutImageAlt}
              width={800}
              height={550}
              sizes="(max-width: 1024px) 100vw, 50vw"
              className="rounded-2xl border-2 border-black dark:border-white w-full aspect-[4/3] lg:aspect-auto object-cover h-auto lg:h-[550px]"
              style={{ objectPosition: '50% 25%' }}
            />
          </div>
        </div>
      </section>

      {/* --- AKCE + NOVINKY (připravené sekce, zatím prázdný stav) --- */}
      <section className="py-20 sm:py-28 px-6 max-w-6xl mx-auto">
        <div className="grid lg:grid-cols-2 gap-8">
          <EmptySection id="akce" badge={t.eventsBadge} title={t.eventsTitle} text={t.eventsEmpty} Icon={Calendar} />
          <EmptySection id="novinky" badge={t.newsBadge} title={t.newsTitle} text={t.newsEmpty} Icon={Newspaper} />
        </div>
      </section>

      {/* --- CTA / KONTAKT --- */}
      <section
        id="kontakt"
        className="scroll-mt-20 py-24 sm:py-32 px-6 text-center bg-white dark:bg-black relative overflow-hidden border-t-2 border-black dark:border-white"
      >
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-full h-full bg-[radial-gradient(circle_at_center,rgba(22,163,74,0.08)_0%,transparent_70%)] pointer-events-none" />
        <div className="relative z-10 max-w-4xl mx-auto">
          <span className="block text-green-600 dark:text-green-400 font-bold uppercase tracking-widest text-xs sm:text-sm mb-4">{t.ctaBadge}</span>
          <h2 className="text-4xl sm:text-5xl lg:text-6xl font-extrabold text-black dark:text-white mb-8 leading-tight tracking-tight">{t.ctaTitle}</h2>
          <p className="text-stone-500 dark:text-stone-400 text-base sm:text-xl mb-12 leading-relaxed max-w-2xl mx-auto px-4 font-light">{t.ctaSub}</p>
          <div className="flex flex-col sm:flex-row gap-4 justify-center items-center px-6">
            <a
              href={`mailto:${contactEmail}`}
              className="bg-green-600 text-white px-10 py-4 rounded-xl font-bold hover:bg-green-700 transition-all flex items-center justify-center gap-2 group hover:scale-105 active:scale-95 w-full sm:w-auto border-2 border-green-600 hover:border-green-700"
            >
              <Mail size={20} aria-hidden="true" /> {t.ctaBtnJoin}
              <ArrowRight className="group-hover:translate-x-1 transition-transform" size={20} aria-hidden="true" />
            </a>
            <Link
              href={`/${lang}#akce`}
              className="bg-white dark:bg-black border-2 border-black dark:border-white text-black dark:text-white px-10 py-4 rounded-xl font-bold hover:border-green-600 dark:hover:border-green-400 hover:text-green-600 dark:hover:text-green-400 hover:bg-green-50 dark:hover:bg-green-950 transition-all flex items-center justify-center hover:scale-105 active:scale-95 w-full sm:w-auto"
            >
              {t.ctaBtnEvents}
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}

function EmptySection({
  id,
  badge,
  title,
  text,
  Icon,
}: {
  id: string;
  badge: string;
  title: string;
  text: string;
  Icon: typeof Calendar;
}) {
  return (
    <div id={id} className="scroll-mt-20">
      <span className="text-green-600 dark:text-green-400 font-bold uppercase tracking-widest text-xs sm:text-sm mb-3 block">{badge}</span>
      <h2 className="text-3xl sm:text-4xl font-black text-black dark:text-white tracking-tighter leading-none mb-8">{title}</h2>
      <div className="rounded-[2.5rem] border-2 border-dashed border-black/30 dark:border-white/30 px-6 py-12 text-center">
        <Icon className="mx-auto mb-4 text-green-600 dark:text-green-400" size={32} aria-hidden="true" />
        <p className="font-medium text-stone-500 dark:text-stone-400">{text}</p>
      </div>
    </div>
  );
}
