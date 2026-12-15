import { formatDate, pick, type Lang } from '@/lib/content';

type ExportEvent = {
  title_cs: string;
  title_en: string;
  description_cs: string;
  description_en: string;
  starts_at: string;
  ends_at: string | null;
  location_name: string;
  location_address: string;
  price_czk: number;
};

/** Odstraní naše Markdown značky (EVT-053): Facebook je nevykresluje. */
export function plainText(markup: string): string {
  return markup
    .replace(/^:::.*$/gm, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[\[([^|\]]*)\|[^\]]*\]\]/g, '$1')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1 ($2)')
    .replace(/^#{1,3}\s+/gm, '')
    .replace(/(\*\*|\*|`)/g, '')
    .replace(/^>\s?/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Text a parametry akce pro ruční vytvoření události na Facebooku (EVT-053). Facebook neumožňuje bezplatnou
 * automatickou synchronizaci, proto se jen připraví text k vložení; žádná data se nikam neodesílají.
 */
export function facebookEventText(event: ExportEvent, lang: Lang, url: string): { name: string; when: string; place: string; description: string } {
  const title = pick(event, 'title', lang);
  const description = plainText(pick(event, 'description', lang));
  const when = [formatDate(event.starts_at, lang, { dateStyle: 'full', timeStyle: 'short' }), event.ends_at ? formatDate(event.ends_at, lang, { dateStyle: 'full', timeStyle: 'short' }) : ''].filter(Boolean).join(' – ');
  const place = [event.location_name, event.location_address].filter(Boolean).join(', ');
  const price = event.price_czk > 0 ? `${event.price_czk} Kč` : lang === 'en' ? 'Free' : 'Zdarma';
  const more = lang === 'en' ? 'More info and registration' : 'Více informací a registrace';
  const priceLabel = lang === 'en' ? 'Price' : 'Cena';
  return { name: title, when, place, description: `${description}\n\n${priceLabel}: ${price}\n${more}: ${url}`.trim() };
}
