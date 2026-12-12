export const RBAC_MODULE_IDS = [
  'events',
  'news',
  'messages',
  'partners',
  'banners',
  'faq',
  'feedback',
  'apps',
  'budget',
  'assets',
  'documents',
  'guide',
  'hunts',
  'map',
  'meetings',
  'governance',
  'polls',
  'quizzes',
  'jobs',
  'schedule',
  'hours',
  'discounts',
  'qr',
  'archive',
  'gallery',
  'logs',
  'analytics',
  'projects',
  'moderation',
  'refunds',
  'ticket_security',
  'blog_mod',
  'og_preview',
  'member_portal',
  'reviews',
  'books',
  'newsletter',
  'email_settings',
  'site_pages',
  'site_nav',
  'site_home',
  'site_member_portal',
  'site_maintenance',
  'links',
  'payments',
  'voting',
  'shifts',
  'roadmap',
  'merch',
  'gamification',
  'skills',
  'wiki',
  'gdpr',
  'canteen',
  'tutoring',
  'pr',
  'event_live',
  'inventory',
  'archive_docs',
  'reports',
  'ball',
  'mentoring',
  'editorial',
  'integrations',
  'trash',
  'pdf_branding',
  'pi',
] as const;

/** Speciální oprávnění Anonymní schránky důvěry (mimo matici rolí; tabulka trust_box_handlers, max. 2 osoby). */
export const TRUST_BOX_HANDLER_PERMISSION = 'trust_box_handler' as const;
export const TRUST_BOX_HANDLER_MAX = 2;

export type RbacModuleId = (typeof RBAC_MODULE_IDS)[number];

export const PROFILE_BASE_PERMISSION_KEYS = ['is_admin', 'is_member', 'can_manage_admins'] as const;

export function viewKey(moduleId: RbacModuleId) {
  return `can_view_${moduleId}` as const;
}

export function editKey(moduleId: RbacModuleId) {
  return `can_edit_${moduleId}` as const;
}

export function getProfilePermissionKeys() {
  const keys: string[] = [...PROFILE_BASE_PERMISSION_KEYS];
  for (const m of RBAC_MODULE_IDS) {
    keys.push(`can_view_${m}`);
    keys.push(`can_edit_${m}`);
  }
  return keys;
}

export const PROFILE_PERMISSION_KEYS_SET = new Set(getProfilePermissionKeys());

/** Kategorie modulů pro přehlednou matici oprávnění (RolesTab). Každý modul patří právě do jedné kategorie. */
export type RbacCategory = {
  id: 'content' | 'site' | 'community' | 'operations' | 'finance' | 'system';
  labelCs: string;
  labelEn: string;
  modules: readonly RbacModuleId[];
};

export const RBAC_MODULE_CATEGORIES: readonly RbacCategory[] = [
  {
    id: 'content',
    labelCs: 'Obsah',
    labelEn: 'Content',
    modules: ['news', 'events', 'gallery', 'banners', 'faq', 'partners', 'reviews', 'documents', 'archive', 'og_preview', 'blog_mod', 'editorial'],
  },
  {
    id: 'site',
    labelCs: 'Web & CMS',
    labelEn: 'Website & CMS',
    modules: ['site_pages', 'site_nav', 'site_home', 'site_member_portal', 'site_maintenance'],
  },
  {
    id: 'community',
    labelCs: 'Členové & spolek',
    labelEn: 'Members & association',
    modules: ['apps', 'messages', 'member_portal', 'polls', 'voting', 'feedback', 'projects', 'shifts', 'moderation', 'meetings', 'governance', 'gamification', 'skills', 'wiki', 'mentoring'],
  },
  {
    id: 'operations',
    labelCs: 'Provoz',
    labelEn: 'Operations',
    modules: ['guide', 'schedule', 'hours', 'jobs', 'quizzes', 'discounts', 'books', 'map', 'hunts', 'qr', 'assets', 'canteen', 'tutoring', 'pr', 'event_live', 'ball', 'inventory', 'archive_docs'],
  },
  {
    id: 'finance',
    labelCs: 'Finance & vstupenky',
    labelEn: 'Finance & tickets',
    modules: ['budget', 'payments', 'merch', 'refunds', 'ticket_security'],
  },
  {
    id: 'system',
    labelCs: 'Systém & komunikace',
    labelEn: 'System & communication',
    modules: ['analytics', 'reports', 'logs', 'newsletter', 'email_settings', 'links', 'roadmap', 'gdpr', 'integrations', 'trash', 'pdf_branding', 'pi'],
  },
];

export function getModuleCategory(moduleId: RbacModuleId) {
  return RBAC_MODULE_CATEGORIES.find((c) => c.modules.includes(moduleId)) || null;
}

/** Lidské názvy modulů pro matici oprávnění. */
export const RBAC_MODULE_LABELS: Record<RbacModuleId, { cs: string; en: string }> = {
  events: { cs: 'Akce', en: 'Events' },
  news: { cs: 'Novinky / blog', en: 'News / blog' },
  messages: { cs: 'Zprávy', en: 'Messages' },
  partners: { cs: 'Partneři', en: 'Partners' },
  banners: { cs: 'Bannery', en: 'Banners' },
  faq: { cs: 'FAQ', en: 'FAQ' },
  feedback: { cs: 'Zpětná vazba', en: 'Feedback' },
  apps: { cs: 'Přihlášky', en: 'Applications' },
  budget: { cs: 'Rozpočet', en: 'Budget' },
  assets: { cs: 'Majetek', en: 'Assets' },
  documents: { cs: 'Dokumenty', en: 'Documents' },
  guide: { cs: 'Průvodce', en: 'Guide' },
  hunts: { cs: 'Hry / šifrovačky', en: 'Hunts' },
  map: { cs: 'Mapa', en: 'Map' },
  meetings: { cs: 'Schůze', en: 'Meetings' },
  governance: { cs: 'Řízení spolku', en: 'Governance' },
  polls: { cs: 'Ankety', en: 'Polls' },
  quizzes: { cs: 'Kvízy', en: 'Quizzes' },
  jobs: { cs: 'Brigády / pozice', en: 'Jobs' },
  schedule: { cs: 'Rozvrh', en: 'Schedule' },
  hours: { cs: 'Otevírací doba', en: 'Opening hours' },
  discounts: { cs: 'Slevy', en: 'Discounts' },
  qr: { cs: 'QR kódy', en: 'QR codes' },
  archive: { cs: 'Archiv', en: 'Archive' },
  gallery: { cs: 'Galerie', en: 'Gallery' },
  logs: { cs: 'Logy', en: 'Logs' },
  analytics: { cs: 'Analytika', en: 'Analytics' },
  projects: { cs: 'Projekty', en: 'Projects' },
  moderation: { cs: 'Moderace', en: 'Moderation' },
  refunds: { cs: 'Refundace', en: 'Refunds' },
  ticket_security: { cs: 'Zabezpečení vstupenek', en: 'Ticket security' },
  blog_mod: { cs: 'Moderace blogu', en: 'Blog moderation' },
  og_preview: { cs: 'OG náhledy', en: 'OG previews' },
  member_portal: { cs: 'Členský portál', en: 'Member portal' },
  reviews: { cs: 'Recenze', en: 'Reviews' },
  books: { cs: 'Knihovna', en: 'Books' },
  newsletter: { cs: 'Newsletter', en: 'Newsletter' },
  email_settings: { cs: 'E-mail (nastavení, šablony)', en: 'Email (settings, templates)' },
  site_pages: { cs: 'CMS stránky', en: 'CMS pages' },
  site_nav: { cs: 'Navigace webu', en: 'Site navigation' },
  site_home: { cs: 'Úvodní stránka', en: 'Homepage' },
  site_member_portal: { cs: 'Konfigurace portálu', en: 'Portal config' },
  site_maintenance: { cs: 'Odstávka / režim webu', en: 'Maintenance / site mode' },
  links: { cs: 'Zkracovač odkazů', en: 'Link shortener' },
  payments: { cs: 'Bankovní pohyby a párování plateb', en: 'Bank transactions & payment matching' },
  voting: { cs: 'Formální hlasování (per rollam)', en: 'Formal voting (per rollam)' },
  shifts: { cs: 'Směny a tým akcí (odbavení)', en: 'Shifts & event staff (check-in)' },
  roadmap: { cs: 'Roadmapa a changelog', en: 'Roadmap & changelog' },
  merch: { cs: 'Merch a e-shop (produkty, sklad, objednávky)', en: 'Merch & shop (products, stock, orders)' },
  gamification: { cs: 'Pupen body, odměny a kudos', en: 'Pupen points, rewards & kudos' },
  skills: { cs: 'Skill Matrix (dovednosti členů)', en: 'Skill matrix (member skills)' },
  wiki: { cs: 'Pupen Wiki (znalostní báze)', en: 'Pupen Wiki (knowledge base)' },
  canteen: { cs: 'Menu menzy a bufetů', en: 'Canteen & buffet menu' },
  tutoring: { cs: 'Doučování (moderace)', en: 'Tutoring (moderation)' },
  event_live: { cs: 'Živé akce (program, dotazy z publika, tombola, fotostěna)', en: 'Live events (schedule, audience Q&A, raffle, photo wall)' },
  ball: { cs: 'Ples – zasedací pořádek, rezervace stolů a hosté', en: 'Ball – seating, table bookings & guests' },
  mentoring: { cs: 'Patroni pro prváky', en: 'Freshman mentors' },
  editorial: { cs: 'Redakční kalendář a sociální sítě', en: 'Editorial calendar & social media' },
  integrations: { cs: 'Integrace (webhooky, API)', en: 'Integrations (webhooks, API)' },
  inventory: { cs: 'Evidence majetku a půjčovna', en: 'Inventory & equipment loans' },
  archive_docs: { cs: 'Archiv zápisů, směrnic a výročních zpráv', en: 'Archive of minutes, bylaws & reports' },
  reports: { cs: 'Přehledy & reporty (výroční zpráva)', en: 'Insights & reports (annual report)' },
  pr: { cs: 'PR: /ig a press kit', en: 'PR: /ig & press kit' },
  gdpr: { cs: 'GDPR žádosti a záznam souhlasů', en: 'GDPR requests & consent log' },
  trash: { cs: 'Koš (obnovení smazaných položek)', en: 'Trash (restore deleted items)' },
  pdf_branding: { cs: 'Razítko a podpis do PDF', en: 'PDF stamp & signature' },
  pi: { cs: 'Pupen Inteligence (znalostní báze)', en: 'Pupen Intelligence (knowledge base)' },
};

/**
 * Šablony dynamických rolí. Superadmin je v RolesTab načte do editoru, upraví a uloží
 * jako běžnou roli v app_roles (šablona sama nic neuděluje).
 */
export type RbacRoleTemplate = {
  id: string;
  name: string;
  colorHex: string;
  descriptionCs: string;
  descriptionEn: string;
  permissions: Record<string, boolean>;
};

export const RBAC_ROLE_TEMPLATES: readonly RbacRoleTemplate[] = [
  {
    id: 'kvv_fappz',
    name: 'KVV FAPPZ',
    colorHex: '#0e7490',
    descriptionCs: 'Komise pro vnější vztahy FAPPZ: statistiky webu a komunikace / schvalování článků vůči fakultě.',
    descriptionEn: 'FAPPZ external relations committee: site statistics and communication / approval of articles towards the faculty.',
    permissions: {
      is_admin: true,
      can_view_analytics: true,
      can_view_reports: true,
      can_view_news: true,
      can_edit_news: true,
      can_view_blog_mod: true,
      can_edit_blog_mod: true,
      can_view_messages: true,
      can_edit_messages: true,
      can_view_og_preview: true,
    },
  },
  {
    id: 'content_editor',
    name: 'Redaktor obsahu',
    colorHex: '#7c3aed',
    descriptionCs: 'Novinky, akce, galerie, FAQ a bannery.',
    descriptionEn: 'News, events, gallery, FAQ and banners.',
    permissions: {
      is_admin: true,
      can_view_news: true,
      can_edit_news: true,
      can_view_events: true,
      can_edit_events: true,
      can_view_gallery: true,
      can_edit_gallery: true,
      can_view_faq: true,
      can_edit_faq: true,
      can_view_banners: true,
      can_edit_banners: true,
    },
  },
];

/** Oprávnění, jejichž změna je kritická (vyžaduje dvoustupňové potvrzení a zvláštní audit). */
export const RBAC_CRITICAL_KEYS = new Set<string>(['can_manage_admins']);

/** Diff dvou map oprávnění: co se zapíná (added) a co vypíná (removed). */
export function diffPermissions(
  before: Record<string, unknown> | null | undefined,
  after: Record<string, unknown> | null | undefined,
) {
  const on = (m: Record<string, unknown> | null | undefined) =>
    new Set(Object.entries(m || {}).filter(([, v]) => v === true).map(([k]) => k));
  const b = on(before);
  const a = on(after);
  const added = Array.from(a).filter((k) => !b.has(k)).sort();
  const removed = Array.from(b).filter((k) => !a.has(k)).sort();
  const critical = [...added, ...removed].filter((k) => RBAC_CRITICAL_KEYS.has(k));
  return { added, removed, critical, changed: added.length + removed.length > 0 };
}
