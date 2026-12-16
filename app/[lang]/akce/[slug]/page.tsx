import type { Metadata } from 'next';
import SongQueueLink from '@/app/components/board/SongQueueLink';
import Comments from '@/app/components/board/Comments';
import type { SiteModule } from '@/lib/content';
import { getModuleAccess } from '@/lib/public-content';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import QRCode from 'qrcode';
import ShareBar from '@/app/components/content/ShareBar';
import { AlertTriangle, ArrowLeft, CalendarDays, CalendarPlus, ExternalLink, Lock, MapPin, Navigation, Users } from 'lucide-react';
import Cover from '@/app/components/content/Cover';
import EventWeather from '@/app/components/content/EventWeather';
import EventCard, { EventStatusBadge, eventWhen } from '@/app/components/content/EventCard';
import { PageShell } from '@/app/components/content/PageIntro';
import RichText from '@/app/components/content/RichText';
import Notice from '@/app/components/ui/Notice';
import { SLUG_RE, buildMapLinks, pick, formatDate } from '@/lib/content';
import { fmt } from '@/lib/format';
import { getDictionary, normalizeLocale } from '@/lib/get-dictionary';
import { ensureModuleVisible } from '@/lib/module-page';
import { getEvent, getEventRegistrationStats, relatedEvents } from '@/lib/public-content';
import { registrationWindow } from '@/lib/registrations';
import { getPublicBaseUrl } from '@/lib/public-base-url';
import { eventJsonLd, jsonLdString } from '@/lib/seo';
import RegistrationPanel from './RegistrationPanel';
import QuestionForm from './QuestionForm';
import { blocksByDay } from '@/lib/event-program';
import { readProgram } from '@/lib/event-program-server';
import { DEFAULT_EXTRAS, questionsOpen } from '@/lib/event-extras';
import { readEventExtras } from '@/lib/event-extras-server';

export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ lang: string; slug: string }>; searchParams: Promise<{ token?: string | string[] }> };

async function load({ params, searchParams }: Props) {
  const { lang: rawLang, slug } = await params;
  const lang = normalizeLocale(rawLang);
  const { token: rawToken } = await searchParams;
  const token = typeof rawToken === 'string' ? rawToken : null;
  const event = SLUG_RE.test(slug) ? await getEvent(slug, token) : null;
  return { lang, slug, token, event };
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const { lang, slug, event } = await load(props);
  if (!event) return { title: (await getDictionary(lang)).eventsPage.metaTitle };
  const title = pick(event, 'title', lang);
  const description = pick(event, 'description', lang).slice(0, 200);
  // Neveřejné akce a akce pro členy nepatří do vyhledávačů.
  const indexable = event.visibility === 'public';
  return {
    title,
    description,
    robots: indexable ? undefined : { index: false, follow: false },
    alternates: indexable ? { canonical: `/${lang}/akce/${slug}`, languages: { cs: `/cs/akce/${slug}`, en: `/en/akce/${slug}` } } : undefined,
    openGraph: indexable ? { title, description, ...(event.cover_image_url ? { images: [{ url: event.cover_image_url }] } : {}) } : undefined,
  };
}

/** Detail akce (EVT-042, EVT-035, EVT-037, EVT-045): mapová karta bez vložených map třetích stran, .ics, spolupořadatelé. */
export default async function EventPage(props: Props) {
  const newsletterVisible = (await getModuleAccess('newsletter' as SiteModule)) === 'ok';
  const { lang: rawLang, slug } = await props.params;
  const lang = normalizeLocale(rawLang);
  await ensureModuleVisible('events', lang, `/${lang}/akce/${slug}`);
  const { token, event } = await load(props);
  if (!event) notFound();
  const dict = await getDictionary(lang);
  const t = dict.eventsPage;
  const maps = buildMapLinks(event);
  const related = await relatedEvents(event);
  // Registrace (Modul 3): jen se zapnutým přepínačem akce (CUST-001), obsazenost jen jako počty.
  const regWindow = registrationWindow(event);
  const regStats = regWindow === 'disabled' ? null : await getEventRegistrationStats(event.id);
  const instructions = pick(event, 'location_instructions', lang);
  const extras = (await readEventExtras([event.id])).get(event.id) ?? DEFAULT_EXTRAS;
  const recap = pick(extras, 'recap', lang);
  const program = blocksByDay(await readProgram(event.id));
  // Sdílení a JSON-LD jen u veřejných akcí; tajný odkaz se nikdy nešíří.
  const isPublic = event.visibility === 'public';
  const base = getPublicBaseUrl();
  const shareUrl = `${base}/${lang}/akce/${event.slug}`;
  const qr = isPublic ? await QRCode.toDataURL(shareUrl, { margin: 1, width: 240 }) : '';
  const ld = isPublic ? eventJsonLd({ event, title: pick(event, 'title', lang), description: pick(event, 'description', lang).slice(0, 300), url: shareUrl, base, publisher: 'Studentský spolek Pupen', lang }) : null;
  const icsHref = `/api/events/${event.slug}/ics?lang=${lang}${event.visibility === 'private_link' && token ? `&token=${encodeURIComponent(token)}` : ''}`;
  const mapButton =
    'inline-flex items-center gap-2 rounded-xl border-2 border-black bg-white px-4 py-2 text-xs font-black uppercase tracking-[0.1em] text-black transition hover:border-green-600 hover:bg-green-600 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500 dark:border-white dark:bg-black dark:text-white dark:hover:border-green-500 dark:hover:bg-green-500 dark:hover:text-black';

  return (
    <PageShell>
      <Link href={`/${lang}/akce`} className="inline-flex items-center gap-2 text-xs font-black uppercase tracking-[0.12em] text-black hover:text-green-700 dark:text-white dark:hover:text-green-400">
        <ArrowLeft size={14} aria-hidden="true" />
        {t.back}
      </Link>

      {event.visibility === 'private_link' ? <Notice tone="info">{t.privateNotice}</Notice> : null}
      {event.visibility === 'members_only' ? <Notice tone="info">{t.membersNotice}</Notice> : null}
      {event.status === 'cancelled' ? <Notice tone="error">{t.cancelledNotice}</Notice> : null}

      <article className="grid gap-8 lg:grid-cols-[1fr_22rem]">
        <div className="space-y-8">
          <header className="space-y-4">
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-black uppercase tracking-[0.12em]">
              <span className="text-green-700 dark:text-green-400">{dict.taxonomy.eventTypes[event.event_type]}</span>
              <EventStatusBadge event={event} dict={dict} />
              {event.visibility !== 'public' ? (
                <span className="inline-flex items-center gap-1 text-stone-600 dark:text-stone-400">
                  <Lock size={12} aria-hidden="true" />
                  {dict.taxonomy.eventVisibilities[event.visibility]}
                </span>
              ) : null}
            </div>
            <h1 className="text-3xl font-extrabold tracking-tight text-black sm:text-5xl dark:text-white">{pick(event, 'title', lang)}</h1>
          </header>
          {event.cover_image_url ? <Cover src={event.cover_image_url} className="w-full rounded-[2rem] border-2 border-black dark:border-white" /> : null}
          <RichText text={pick(event, 'description', lang)} />
          {isPublic ? <ShareBar url={shareUrl} title={pick(event, 'title', lang)} qr={qr} /> : null}
          {isPublic ? <Comments target="event" id={event.id} /> : null}
          {isPublic ? <SongQueueLink eventId={event.id} lang={lang} /> : null}
          {ld ? <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(ld) }} /> : null}

          {program.length ? (
            <section aria-labelledby="program" className="space-y-4 rounded-[2rem] border-2 border-black p-6 dark:border-white">
              <h2 id="program" className="text-lg font-extrabold tracking-tight text-black dark:text-white">{t.program}</h2>
              {program.map((day) => (
                <div key={day.day} className="space-y-2">
                  <h3 className="text-xs font-black uppercase tracking-[0.12em] text-green-700 dark:text-green-400">{formatDate(day.items[0].starts_at, lang, { dateStyle: 'full' })}</h3>
                  <ol className="space-y-1">
                    {day.items.map((b) => (
                      <li key={b.id} className="flex flex-wrap gap-x-3 text-sm font-medium text-black dark:text-white">
                        <span className="tabular-nums text-stone-600 dark:text-stone-400">
                          {formatDate(b.starts_at, lang, { timeStyle: 'short' })}–{formatDate(b.ends_at, lang, { timeStyle: 'short' })}
                        </span>
                        <span className="font-bold">{pick(b, 'title', lang)}</span>
                        {b.location ? <span className="text-stone-600 dark:text-stone-400">{b.location}</span> : null}
                        {b.signup ? <span className="text-xs font-black uppercase text-green-700 dark:text-green-400">{t.programSignup}</span> : null}
                      </li>
                    ))}
                  </ol>
                </div>
              ))}
            </section>
          ) : null}
          {event.co_organizers.length ? (
            <section aria-labelledby="co-organizers" className="rounded-[2rem] border-2 border-black p-6 dark:border-white">
              <h2 id="co-organizers" className="mb-4 text-lg font-extrabold tracking-tight text-black dark:text-white">
                {t.coOrganizers}
              </h2>
              <ul className="flex flex-wrap gap-3">
                {event.co_organizers.map((c) => (
                  <li key={c.name}>
                    {c.url ? (
                      <a href={c.url} target="_blank" rel="noopener noreferrer" className={mapButton}>
                        {c.name}
                        <ExternalLink size={12} aria-hidden="true" />
                        <span className="sr-only">{dict.common.externalLink}</span>
                      </a>
                    ) : (
                      <span className="inline-flex rounded-xl border-2 border-black px-4 py-2 text-xs font-black uppercase tracking-[0.1em] text-black dark:border-white dark:text-white">{c.name}</span>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>

        <aside className="space-y-6">
          {regWindow !== 'disabled' ? (
            <RegistrationPanel newsletter={newsletterVisible} event={event} window={regWindow} stats={regStats} privateToken={event.visibility === 'private_link' ? token : null} />
          ) : null}
          <div className="space-y-5 rounded-[2rem] border-2 border-black p-6 dark:border-white">
            <div>
              <h2 className="mb-1 flex items-center gap-2 text-xs font-black uppercase tracking-[0.12em] text-stone-600 dark:text-stone-400">
                <CalendarDays size={14} className="text-green-600 dark:text-green-400" aria-hidden="true" />
                {t.when}
              </h2>
              <p className="font-bold text-black dark:text-white">
                <time dateTime={event.starts_at}>{eventWhen(event, lang)}</time>
              </p>
            </div>
            {event.capacity ? (
              <p className="flex items-center gap-2 text-sm font-bold text-black dark:text-white">
                <Users size={16} className="text-green-600 dark:text-green-400" aria-hidden="true" />
                {fmt(t.capacity, { count: event.capacity })}
              </p>
            ) : null}
            <div>
              <a href={icsHref} className="inline-flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-green-600 bg-green-600 px-5 py-3 text-xs font-black uppercase tracking-[0.12em] text-white transition hover:border-green-500 hover:bg-green-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500 focus-visible:ring-offset-2 dark:border-green-500 dark:bg-green-500 dark:text-black dark:hover:bg-green-400 dark:focus-visible:ring-offset-black" download>
                <CalendarPlus size={16} aria-hidden="true" />
                {t.addToCalendar}
              </a>
              <p className="mt-2 text-xs font-medium text-stone-600 dark:text-stone-400">{t.calendarHint}</p>
            </div>
          </div>

          {event.location_name || event.location_address || maps ? (
            <section aria-labelledby="event-place" className="space-y-4 rounded-[2rem] border-2 border-black p-6 dark:border-white">
              <h2 id="event-place" className="flex items-center gap-2 text-xs font-black uppercase tracking-[0.12em] text-stone-600 dark:text-stone-400">
                <MapPin size={14} className="text-green-600 dark:text-green-400" aria-hidden="true" />
                {t.where}
              </h2>
              <address className="not-italic">
                {event.location_name ? <p className="font-bold text-black dark:text-white">{event.location_name}</p> : null}
                {event.location_address ? <p className="text-sm font-medium text-stone-700 dark:text-stone-300">{event.location_address}</p> : null}
                {maps?.hasGps ? <p className="mt-1 font-mono text-xs text-stone-600 dark:text-stone-400">{fmt(t.gps, { lat: maps.lat ?? '', lng: maps.lng ?? '' })}</p> : null}
              </address>
              {instructions ? (
                <div>
                  <h3 className="mb-1 flex items-center gap-2 text-xs font-black uppercase tracking-[0.12em] text-stone-600 dark:text-stone-400">
                    <Navigation size={14} className="text-green-600 dark:text-green-400" aria-hidden="true" />
                    {t.howToGetThere}
                  </h3>
                  <p className="whitespace-pre-line text-sm font-medium text-stone-700 dark:text-stone-300">{instructions}</p>
                </div>
              ) : null}
              {maps ? (
                <div>
                  <ul className="flex flex-wrap gap-2" aria-label={t.mapTitle}>
                    {[
                      [maps.mapy_cz, t.openMapy],
                      [maps.google_maps, t.openGoogle],
                      [maps.osm, t.openOsm],
                    ].map(([href, label]) => (
                      <li key={label}>
                        <a href={href} target="_blank" rel="noopener noreferrer" className={mapButton}>
                          {label}
                          <ExternalLink size={12} aria-hidden="true" />
                          <span className="sr-only">{dict.common.externalLink}</span>
                        </a>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-3 flex items-start gap-2 text-xs font-medium text-stone-600 dark:text-stone-400">
                    <AlertTriangle size={12} className="mt-0.5 shrink-0" aria-hidden="true" />
                    {t.mapHint}
                  </p>
                </div>
              ) : null}
            </section>
          ) : null}
          {event.outdoor && maps?.hasGps ? <EventWeather lat={maps.lat} lng={maps.lng} startsAt={event.starts_at} dict={dict} /> : null}
          {recap || extras.attendees !== null ? (
            <section className="space-y-2 rounded-[2rem] border-2 border-black p-6 dark:border-white">
              <h2 className="text-lg font-extrabold text-black dark:text-white">{t.recapTitle}</h2>
              {extras.attendees !== null ? <p className="text-sm font-bold text-green-700 dark:text-green-400">{fmt(t.attendeesCount, { count: extras.attendees })}</p> : null}
              {recap ? <p className="whitespace-pre-line text-sm font-medium text-stone-700 dark:text-stone-300">{recap}</p> : null}
            </section>
          ) : null}
          {event.visibility === 'public' && questionsOpen(extras, event.starts_at) ? (
            <section className="space-y-3 rounded-[2rem] border-2 border-green-600 p-6 dark:border-green-500">
              <h2 className="text-lg font-extrabold text-black dark:text-white">{extras.guest_name ? fmt(t.questions.titleGuest, { guest: extras.guest_name }) : t.questions.title}</h2>
              <p className="text-sm font-medium text-stone-700 dark:text-stone-300">{t.questions.hint}</p>
              <QuestionForm slug={event.slug} />
            </section>
          ) : null}
        </aside>
      </article>

      {related.length ? (
        <section aria-labelledby="related-events" className="space-y-6 pt-6">
          <h2 id="related-events" className="text-2xl font-extrabold tracking-tight text-black dark:text-white">
            {t.related}
          </h2>
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {related.map((e) => (
              <EventCard key={e.id} event={e} lang={lang} dict={dict} />
            ))}
          </div>
        </section>
      ) : null}
    </PageShell>
  );
}
