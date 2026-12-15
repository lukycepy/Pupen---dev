import type { Article, PublicEvent } from '@/lib/content';

/** Serializace JSON-LD do `<script>`: `<` se escapuje, takže se z textu nedá vyskočit z elementu. */
export function jsonLdString(data: unknown): string {
  return JSON.stringify(data).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}

const absolute = (base: string, url: string | null) => (url ? (url.startsWith('http') ? url : `${base}${url}`) : undefined);

export function articleJsonLd(input: { article: Pick<Article, 'published_at' | 'updated_at' | 'cover_image_url'>; title: string; description: string; url: string; base: string; publisher: string; lang: string }) {
  const { article, base } = input;
  return {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: input.title.slice(0, 110),
    description: input.description || undefined,
    inLanguage: input.lang,
    mainEntityOfPage: input.url,
    datePublished: article.published_at ?? undefined,
    dateModified: article.updated_at,
    image: absolute(base, article.cover_image_url),
    author: { '@type': 'Organization', name: input.publisher },
    publisher: { '@type': 'Organization', name: input.publisher, url: base },
  };
}

type EventLd = Pick<PublicEvent, 'starts_at' | 'ends_at' | 'status' | 'location_name' | 'location_address' | 'cover_image_url'>;

export function eventJsonLd(input: { event: EventLd; online?: boolean; title: string; description: string; url: string; base: string; publisher: string; lang: string }) {
  const { event, base } = input;
  const online = !!input.online;
  return {
    '@context': 'https://schema.org',
    '@type': 'Event',
    name: input.title,
    description: input.description || undefined,
    inLanguage: input.lang,
    url: input.url,
    startDate: event.starts_at,
    endDate: event.ends_at ?? undefined,
    eventStatus: event.status === 'cancelled' ? 'https://schema.org/EventCancelled' : 'https://schema.org/EventScheduled',
    eventAttendanceMode: online ? 'https://schema.org/OnlineEventAttendanceMode' : 'https://schema.org/OfflineEventAttendanceMode',
    location: online
      ? { '@type': 'VirtualLocation', url: input.url }
      : { '@type': 'Place', name: event.location_name || undefined, address: event.location_address || event.location_name || undefined },
    image: absolute(base, event.cover_image_url),
    organizer: { '@type': 'Organization', name: input.publisher, url: base },
  };
}
