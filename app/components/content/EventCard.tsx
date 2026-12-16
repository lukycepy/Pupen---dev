import Link from 'next/link';
import { CalendarDays, MapPin, Star } from 'lucide-react';
import { formatDate, isOngoingEvent, pick, type Lang, type PublicEvent } from '@/lib/content';
import type { Dictionary } from '@/lib/dictionary-types';
import Cover, { thumbUrl } from './Cover';

export function EventStatusBadge({ event, dict }: { event: PublicEvent; dict: Dictionary }) {
  if (event.status === 'cancelled') {
    return <span className="rounded-full border-2 border-red-600 px-2.5 py-0.5 text-red-700 dark:border-red-500 dark:text-red-400">{dict.taxonomy.eventStatuses.cancelled}</span>;
  }
  if (event.status === 'sold_out' || event.status === 'registration_open') {
    return <span className="rounded-full border-2 border-black px-2.5 py-0.5 text-black dark:border-white dark:text-white">{dict.taxonomy.eventStatuses[event.status]}</span>;
  }
  if (isOngoingEvent(event)) {
    return <span className="rounded-full bg-green-600 px-2.5 py-0.5 text-white dark:bg-green-500 dark:text-black">{dict.eventsPage.ongoing}</span>;
  }
  return null;
}

/** Datum a čas akce; vícedenní akce s koncem jiný den, jednodenní s časem konce. */
export function eventWhen(event: Pick<PublicEvent, 'starts_at' | 'ends_at'>, lang: Lang) {
  const start = formatDate(event.starts_at, lang, { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  if (!event.ends_at) return start;
  const sameDay = formatDate(event.starts_at, lang, { dateStyle: 'short' }) === formatDate(event.ends_at, lang, { dateStyle: 'short' });
  const end = sameDay
    ? formatDate(event.ends_at, lang, { hour: '2-digit', minute: '2-digit' })
    : formatDate(event.ends_at, lang, { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
  return `${start} – ${end}`;
}

export default function EventCard({ event, lang, dict }: { event: PublicEvent; lang: Lang; dict: Dictionary }) {
  const title = pick(event, 'title', lang);
  const place = event.location_name || event.location_address;
  return (
    <article className="group relative flex flex-col overflow-hidden rounded-[2rem] border-2 border-black bg-white transition hover:-translate-y-1 hover:border-green-600 dark:border-white dark:bg-black dark:hover:border-green-500">
      <Cover src={thumbUrl(event.cover_image_url)} className="aspect-[16/9] w-full border-b-2 border-black dark:border-white" fallback={<CalendarDays size={36} />} />
      <div className="flex flex-1 flex-col p-6">
        <div className="mb-3 flex flex-wrap items-center gap-2 text-[11px] font-black uppercase tracking-[0.12em]">
          {event.is_featured ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-green-600 px-2.5 py-0.5 text-white dark:bg-green-500 dark:text-black">
              <Star size={12} aria-hidden="true" />
              {dict.eventsPage.featured}
            </span>
          ) : null}
          <span className="text-green-700 dark:text-green-400">{dict.taxonomy.eventTypes[event.event_type]}</span>
          <EventStatusBadge event={event} dict={dict} />
        </div>
        <h3 className={`text-xl font-extrabold tracking-tight text-black dark:text-white ${event.status === 'cancelled' ? 'line-through decoration-2' : ''}`}>
          <Link href={`/${lang}/akce/${event.slug}`} className="after:absolute after:inset-0 focus:outline-none focus-visible:underline">
            {title}
          </Link>
        </h3>
        <ul className="mt-4 space-y-2 text-sm font-medium text-stone-700 dark:text-stone-300">
          <li className="flex items-start gap-2">
            <CalendarDays size={16} className="mt-0.5 shrink-0 text-green-600 dark:text-green-400" aria-hidden="true" />
            <time dateTime={event.starts_at}>{eventWhen(event, lang)}</time>
          </li>
          {place ? (
            <li className="flex items-start gap-2">
              <MapPin size={16} className="mt-0.5 shrink-0 text-green-600 dark:text-green-400" aria-hidden="true" />
              <span>{place}</span>
            </li>
          ) : null}
        </ul>
      </div>
    </article>
  );
}
