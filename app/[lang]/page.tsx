import Link from 'next/link';
import ExperimentCta from '@/app/components/pwa/ExperimentCta';
import { loadAnalyticsConfig } from '@/lib/analytics-server';
import Image from 'next/image';
import QRCode from 'qrcode';
import { ArrowRight, Calendar, ExternalLink, HeartHandshake, Leaf, Mail, Newspaper, Users } from 'lucide-react';
import ArticleCard from '@/app/components/content/ArticleCard';
import EventCard from '@/app/components/content/EventCard';
import { pick, type SupportContent } from '@/lib/content';
import type { Dictionary, Locale } from '@/lib/dictionary-types';
import { getDictionary, normalizeLocale } from '@/lib/get-dictionary';
import { getContent, getReadableModules, getReaderSupabase, listArticles, listEvents } from '@/lib/public-content';
import { addDays, formatDay, itemTitle, todayPrague } from '@/lib/calendar';
import { readCalendarItems } from '@/lib/calendar-server';
import { getServerSupabase } from '@/lib/supabase-server';
import { buildSpayd, isValidIban } from '@/lib/spayd';

export const dynamic = 'force-dynamic';

async function loadExperiment(lang: Locale) {
  try {
    const e = (await loadAnalyticsConfig()).experiment;
    const variant = (v: 'a' | 'b') => ({ label: (lang === 'en' && e[`${v}_en`]) || e[`${v}_cs`], href: e[`${v}_href`] });
    const out = { a: variant('a'), b: variant('b') };
    return e.enabled && out.a.label && out.a.href && out.b.label && out.b.href ? out : null;
  } catch {
    return null;
  }
}

async function loadSocialPicks(): Promise<{ title: string; image: string; url: string }[]> {
  // Vědomá výjimka z pravidla 7: jen zveřejněné příspěvky označené pro homepage; chyba = bez sekce.
  try {
    const { data } = await getServerSupabase().from('pr_posts').select('title, image, url').eq('show_on_home', true).eq('stage', 'published').neq('image', '').neq('url', '').order('publish_at', { ascending: false }).limit(9);
    return data ?? [];
  } catch {
    return [];
  }
}

/**
 * Homepage (WEB-001, WEB-049): hero, nejbližší akce a nejnovější aktuality (jen když je modul pro návštěvníka
 * viditelný), podpora spolku (vlastní přepínač, výchozí vypnutý). Urgentní banner (WEB-022) vykresluje layout.
 * Bez DB (build, výpadek) se sekce modulů nezobrazí, stránka nepadá.
 */
export default async function HomePage({ params }: { params: Promise<{ lang: string }> }) {
  const { lang: rawLang } = await params;
  const lang = normalizeLocale(rawLang);
  const dict = await getDictionary(lang);
  const t = dict.homePage;
  const contactEmail = dict.footer.contactEmail;

  const supabase = await getReaderSupabase();
  const readable = await getReadableModules(['events', 'news', 'contact', 'calendar', 'newsletter', 'analytics'], supabase);
  const experiment = readable.has('analytics') ? await loadExperiment(lang) : null;
  // Ručně vybrané příspěvky z Instagramu (COM-049); bez napojení na cizí API.
  const social = readable.has('newsletter') ? await loadSocialPicks() : [];
  const today = todayPrague();
  const [events, articles, support, week] = await Promise.all([
    readable.has('events') ? listEvents({ scope: 'upcoming', limit: 3, client: supabase }) : Promise.resolve([]),
    readable.has('news') ? listArticles({ limit: 3, client: supabase }) : Promise.resolve([]),
    getContent('support', supabase),
    readable.has('calendar') ? readCalendarItems({ from: today, to: addDays(today, 6), lang, client: supabase }) : Promise.resolve([]),
  ]);
  const weekItems = week.filter((i) => !i.is_background).slice(0, 8);
  const showEvents = readable.has('events');
  const showNews = readable.has('news');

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
          <Image src="/img/prezentace_pupen.jpg" alt={t.heroImageAlt} fill priority quality={60} sizes="100vw" className="object-cover" />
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

      {/* --- AKCE + AKTUALITY (jen viditelné moduly) --- */}
      {showEvents ? (
        <HomeSection id="akce" badge={t.eventsBadge} title={t.eventsTitle} moreHref={`/${lang}/akce`} moreLabel={dict.homeSections.allEvents}>
          {events.length ? (
            <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {events.map((e) => (
                <EventCard key={e.id} event={e} lang={lang} dict={dict} />
              ))}
            </div>
          ) : (
            <EmptyState text={t.eventsEmpty} Icon={Calendar} />
          )}
        </HomeSection>
      ) : null}
      {readable.has('calendar') ? (
        <HomeSection id="tento-tyden" badge={dict.calendarPage.badge} title={dict.calendarPage.widgetTitle} moreHref={`/${lang}/kalendar`} moreLabel={dict.calendarPage.widgetAll}>
          {weekItems.length ? (
            <ul className="grid gap-3 sm:grid-cols-2">
              {weekItems.map((item) => (
                <li key={item.key} className="flex items-start gap-4 rounded-2xl border-2 border-black bg-white p-4 dark:border-white dark:bg-black">
                  <span className="w-24 shrink-0 text-xs font-black uppercase tracking-[0.08em] text-green-700 dark:text-green-400">
                    {formatDay(item.startDay, lang, { weekday: 'short', day: 'numeric', month: 'numeric' })}
                    <br />
                    <span className="text-stone-600 dark:text-stone-300">{item.startTime ?? dict.calendar.allDay}</span>
                  </span>
                  <span className="min-w-0">
                    <span className="block font-extrabold text-black dark:text-white">
                      {item.is_tentative ? '? ' : ''}
                      {itemTitle(item, lang)}
                    </span>
                    <span className="block text-xs font-medium text-stone-600 dark:text-stone-300">
                      {dict.calendar.categories[item.category]}
                      {item.location ? ` · ${item.location}` : ''}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState text={dict.calendarPage.widgetEmpty} Icon={Calendar} />
          )}
        </HomeSection>
      ) : null}
      {showNews ? (
        <HomeSection id="novinky" badge={t.newsBadge} title={t.newsTitle} moreHref={`/${lang}/aktuality`} moreLabel={dict.homeSections.allNews}>
          {articles.length ? (
            <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {articles.map((a) => (
                <ArticleCard key={a.id} article={a} lang={lang} dict={dict} />
              ))}
            </div>
          ) : (
            <EmptyState text={t.newsEmpty} Icon={Newspaper} />
          )}
        </HomeSection>
      ) : null}

      {support ? <SupportSection support={support} lang={lang} dict={dict} /> : null}

      {social.length ? (
        <section aria-labelledby="instagram-title" className="mx-auto max-w-6xl px-6 py-14">
          <h2 id="instagram-title" className="mb-6 text-3xl font-extrabold tracking-tight text-black dark:text-white">{dict.newsletterPage.instagram}</h2>
          <ul className="grid grid-cols-3 gap-3">
            {social.map((post) => (
              <li key={post.url}>
                <a href={post.url} target="_blank" rel="noopener noreferrer" className="block overflow-hidden rounded-2xl border-2 border-black hover:border-green-600 focus-visible:ring-2 focus-visible:ring-green-500 dark:border-white">
                  {/* eslint-disable-next-line @next/next/no-img-element -- adresa obrázku ze správy PR */}
                  <img decoding="async" src={post.image} alt={post.title} loading="lazy" className="aspect-square w-full object-cover" />
                </a>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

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
          {experiment ? <ExperimentCta a={experiment.a} b={experiment.b} /> : null}
          <div className="flex flex-col sm:flex-row gap-4 justify-center items-center px-6">
            <a
              href={readable.has('contact') ? `/${lang}/kontakt` : `mailto:${contactEmail}`}
              className="bg-green-600 text-white px-10 py-4 rounded-xl font-bold hover:bg-green-700 transition-all flex items-center justify-center gap-2 group hover:scale-105 active:scale-95 w-full sm:w-auto border-2 border-green-600 hover:border-green-700"
            >
              <Mail size={20} aria-hidden="true" /> {t.ctaBtnJoin}
              <ArrowRight className="group-hover:translate-x-1 transition-transform" size={20} aria-hidden="true" />
            </a>
            {showEvents ? (
              <Link
                href={`/${lang}/akce`}
                className="bg-white dark:bg-black border-2 border-black dark:border-white text-black dark:text-white px-10 py-4 rounded-xl font-bold hover:border-green-600 dark:hover:border-green-400 hover:text-green-600 dark:hover:text-green-400 hover:bg-green-50 dark:hover:bg-green-950 transition-all flex items-center justify-center hover:scale-105 active:scale-95 w-full sm:w-auto"
              >
                {t.ctaBtnEvents}
              </Link>
            ) : null}
          </div>
        </div>
      </section>
    </div>
  );
}

function HomeSection({
  id,
  badge,
  title,
  moreHref,
  moreLabel,
  children,
}: {
  id: string;
  badge: string;
  title: string;
  moreHref: string;
  moreLabel: string;
  children: React.ReactNode;
}) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="scroll-mt-20 py-14 sm:py-20 px-6 max-w-6xl mx-auto">
      <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <span className="text-green-700 dark:text-green-400 font-bold uppercase tracking-widest text-xs sm:text-sm mb-3 block">{badge}</span>
          <h2 id={`${id}-title`} className="text-3xl sm:text-4xl font-black text-black dark:text-white tracking-tighter leading-none">
            {title}
          </h2>
        </div>
        <Link
          href={moreHref}
          className="inline-flex items-center gap-2 text-xs font-black uppercase tracking-[0.12em] text-black hover:text-green-700 dark:text-white dark:hover:text-green-400"
        >
          {moreLabel}
          <ArrowRight size={16} aria-hidden="true" />
        </Link>
      </div>
      {children}
    </section>
  );
}

function EmptyState({ text, Icon }: { text: string; Icon: typeof Calendar }) {
  return (
    <div className="rounded-[2.5rem] border-2 border-dashed border-black/30 dark:border-white/30 px-6 py-12 text-center">
      <Icon className="mx-auto mb-4 text-green-600 dark:text-green-400" size={32} aria-hidden="true" />
      <p className="font-medium text-stone-600 dark:text-stone-300">{text}</p>
    </div>
  );
}

/** Podpora spolku (WEB-049): číslo účtu, odkaz na transparentní účet a QR platba (SPAYD) bez pevné částky. */
async function SupportSection({ support, lang, dict }: { support: SupportContent; lang: Locale; dict: Dictionary }) {
  const t = dict.support;
  const note = pick(support, 'note', lang);
  let qr: string | null = null;
  if (support.show_qr && isValidIban(support.iban)) {
    try {
      qr = await QRCode.toString(buildSpayd(support.iban, t.qrMessage), { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });
    } catch {
      qr = null;
    }
  }
  return (
    <section id="podpora" aria-labelledby="podpora-title" className="scroll-mt-20 py-14 sm:py-20 px-6 max-w-6xl mx-auto">
      <div className="grid gap-8 rounded-[2.5rem] border-2 border-black bg-white p-8 sm:p-12 lg:grid-cols-[1fr_auto] dark:border-white dark:bg-black">
        <div>
          <span className="mb-3 flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-green-700 sm:text-sm dark:text-green-400">
            <HeartHandshake size={18} aria-hidden="true" />
            {t.badge}
          </span>
          <h2 id="podpora-title" className="text-3xl font-black tracking-tighter text-black sm:text-4xl dark:text-white">
            {t.title}
          </h2>
          <p className="mt-4 max-w-2xl font-medium text-stone-700 dark:text-stone-300">{note || t.text}</p>
          <dl className="mt-6 grid gap-4 sm:grid-cols-2">
            {support.account_number ? (
              <div>
                <dt className="text-xs font-black uppercase tracking-[0.12em] text-stone-600 dark:text-stone-400">{t.account}</dt>
                <dd className="font-mono text-lg font-bold text-black dark:text-white">{support.account_number}</dd>
              </div>
            ) : null}
            {support.iban ? (
              <div>
                <dt className="text-xs font-black uppercase tracking-[0.12em] text-stone-600 dark:text-stone-400">{t.iban}</dt>
                <dd className="break-all font-mono text-lg font-bold text-black dark:text-white">{support.iban.replace(/(.{4})/g, '$1 ').trim()}</dd>
              </div>
            ) : null}
          </dl>
          {support.transparent_url ? (
            <a
              href={support.transparent_url}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-6 inline-flex items-center gap-2 rounded-2xl border-2 border-black px-5 py-3 text-xs font-black uppercase tracking-[0.12em] text-black transition hover:border-green-600 hover:bg-green-600 hover:text-white dark:border-white dark:text-white dark:hover:border-green-500 dark:hover:bg-green-500 dark:hover:text-black"
            >
              {t.transparent}
              <ExternalLink size={14} aria-hidden="true" />
              <span className="sr-only">{dict.common.externalLink}</span>
            </a>
          ) : null}
        </div>
        {qr ? (
          <figure className="mx-auto w-48 text-center">
            {/* eslint-disable-next-line @next/next/no-img-element -- QR je lokálně vygenerované SVG (data URI) */}
            <img src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(qr)}`} alt={t.qrAlt} width={192} height={192} className="rounded-xl border-2 border-black bg-white p-2 dark:border-white" />
            <figcaption className="mt-2 text-xs font-medium text-stone-600 dark:text-stone-400">{t.qrHint}</figcaption>
          </figure>
        ) : null}
      </div>
    </section>
  );
}
