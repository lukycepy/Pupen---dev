export type SitePageGroup = 'Navbar' | 'Nástroje' | 'Ostatní';

export type SitePageRegistryItem = {
  slug: string;
  group: SitePageGroup;
  labelKey?: string;
  toolKey?: string;
  defaults: { enabled: boolean; navbar?: boolean; tools?: boolean };
};

/**
 * Skupina „Nástroje“ = dropdown v Navbaru. Stránky, které už odkazuje patička (podpora, roadmapa,
 * changelog, první pomoc, bezpečnost, pro média, výroční zprávy) nebo rozcestník `apps`
 * (duplikuje samotný dropdown), patří do „Ostatní“, aby se odkazy neopakovaly.
 */
export const SITE_PAGES: SitePageRegistryItem[] = [
  { slug: 'akce', group: 'Navbar', labelKey: 'events', defaults: { enabled: true, navbar: true } },
  { slug: 'novinky', group: 'Navbar', labelKey: 'news', defaults: { enabled: true, navbar: true } },
  { slug: 'o-nas', group: 'Navbar', labelKey: 'about', defaults: { enabled: true, navbar: true } },
  { slug: 'kontakt', group: 'Navbar', labelKey: 'contact', defaults: { enabled: true, navbar: true } },

  { slug: 'prihlaska', group: 'Ostatní', defaults: { enabled: true } },
  { slug: 'tos', group: 'Ostatní', defaults: { enabled: true } },
  { slug: 'cookies', group: 'Ostatní', defaults: { enabled: true } },
  { slug: 'ochrana-soukromi', group: 'Ostatní', defaults: { enabled: true } },
  { slug: 'obchodni-podminky', group: 'Ostatní', defaults: { enabled: true } },

  { slug: 'sos', group: 'Nástroje', toolKey: 'sos', defaults: { enabled: true, tools: true } },
  { slug: 'schranka-duvery', group: 'Nástroje', toolKey: 'trustbox', defaults: { enabled: true, tools: true } },
  { slug: 'ztraty-a-nalezy', group: 'Nástroje', toolKey: 'lostFound', defaults: { enabled: true, tools: true } },
  { slug: 'predmety', group: 'Nástroje', toolKey: 'subjects', defaults: { enabled: true, tools: true } },
  { slug: 'harmonogram', group: 'Nástroje', toolKey: 'schedule', defaults: { enabled: true, tools: true } },
  { slug: 'pruvodce', group: 'Nástroje', toolKey: 'guide', defaults: { enabled: true, tools: true } },
  { slug: 'partaci', group: 'Nástroje', toolKey: 'partners', defaults: { enabled: true, tools: true } },
  { slug: 'archiv', group: 'Nástroje', toolKey: 'archive', defaults: { enabled: true, tools: true } },
  { slug: 'galerie', group: 'Nástroje', toolKey: 'gallery', defaults: { enabled: true, tools: true } },
  { slug: 'daruj', group: 'Nástroje', toolKey: 'donate', defaults: { enabled: true, tools: true } },
  { slug: 'merch', group: 'Nástroje', toolKey: 'merch', defaults: { enabled: true, tools: true } },
  { slug: 'partnerstvi', group: 'Nástroje', toolKey: 'partnership', defaults: { enabled: true, tools: true } },
  { slug: 'slevy', group: 'Nástroje', toolKey: 'discounts', defaults: { enabled: true, tools: true } },
  { slug: 'oteviraci-doba', group: 'Nástroje', toolKey: 'hours', defaults: { enabled: true, tools: true } },
  { slug: 'blog', group: 'Nástroje', toolKey: 'blog', defaults: { enabled: true, tools: true } },
  { slug: 'kvizy', group: 'Nástroje', toolKey: 'quizzes', defaults: { enabled: true, tools: true } },
  { slug: 'kariera', group: 'Nástroje', toolKey: 'jobs', defaults: { enabled: true, tools: true } },
  { slug: 'faq', group: 'Nástroje', toolKey: 'faq', defaults: { enabled: true, tools: true } },
  { slug: 'changelog', group: 'Ostatní', defaults: { enabled: true, tools: true } },
  { slug: 'support', group: 'Ostatní', defaults: { enabled: true, tools: true } },
  { slug: 'roadmap', group: 'Ostatní', defaults: { enabled: true, tools: true } },
  { slug: 'prvni-pomoc', group: 'Ostatní', defaults: { enabled: true, tools: true } },
  { slug: 'bezpecnost', group: 'Ostatní', defaults: { enabled: true, tools: true } },
  { slug: 'doprava', group: 'Nástroje', toolKey: 'transit', defaults: { enabled: true, tools: true } },
  { slug: 'menza', group: 'Nástroje', toolKey: 'canteen', defaults: { enabled: true, tools: true } },
  { slug: 'apps', group: 'Ostatní', toolKey: 'appsHub', defaults: { enabled: true, tools: true } },
  { slug: 'doucovani', group: 'Nástroje', toolKey: 'tutoring', defaults: { enabled: true, tools: true } },
  { slug: 'pro-media', group: 'Ostatní', defaults: { enabled: true, tools: true } },
  { slug: 'pristupnost', group: 'Ostatní', defaults: { enabled: true } },
  { slug: 'uchazeci', group: 'Nástroje', toolKey: 'applicants', defaults: { enabled: true, tools: true } },
  { slug: 'vybor', group: 'Ostatní', labelKey: 'board', defaults: { enabled: true } },
  { slug: 'vyrocni-zpravy', group: 'Ostatní', defaults: { enabled: true, tools: true } },
];

type SitePagesConfig = Record<string, SitePageRegistryItem['defaults']>;

export function buildDefaultPagesConfig() {
  const out: SitePagesConfig = {};
  for (const p of SITE_PAGES) out[p.slug] = { ...p.defaults };
  return out;
}
