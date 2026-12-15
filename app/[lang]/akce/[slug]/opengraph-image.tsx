import { notFound } from 'next/navigation';
import { formatDate, pick, SLUG_RE } from '@/lib/content';
import { getDictionary, normalizeLocale } from '@/lib/get-dictionary';
import { OG_CONTENT_TYPE, OG_SIZE, renderOg } from '@/lib/og';
import { getEvent, getModuleAccess } from '@/lib/public-content';

export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;
export const dynamic = 'force-dynamic';

/** OG obrázek veřejné akce bez titulní fotky: název, typ a datum. Tajné a členské akce se nevykreslují. */
export default async function Image({ params }: { params: Promise<{ lang: string; slug: string }> }) {
  const { lang: rawLang, slug } = await params;
  const lang = normalizeLocale(rawLang);
  if (!SLUG_RE.test(slug) || (await getModuleAccess('events')) !== 'ok') notFound();
  const event = await getEvent(slug, null);
  if (!event || event.visibility !== 'public') notFound();
  const dict = await getDictionary(lang);
  return renderOg({ badge: dict.taxonomy.eventTypes[event.event_type], title: pick(event, 'title', lang), footer: formatDate(event.starts_at, lang, { dateStyle: 'long' }) });
}
