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
] as const;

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
    modules: ['news', 'events', 'gallery', 'banners', 'faq', 'partners', 'reviews', 'documents', 'archive', 'og_preview', 'blog_mod'],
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
    modules: ['apps', 'messages', 'member_portal', 'polls', 'feedback', 'projects', 'moderation', 'meetings', 'governance'],
  },
  {
    id: 'operations',
    labelCs: 'Provoz',
    labelEn: 'Operations',
    modules: ['guide', 'schedule', 'hours', 'jobs', 'quizzes', 'discounts', 'books', 'map', 'hunts', 'qr', 'assets'],
  },
  {
    id: 'finance',
    labelCs: 'Finance & vstupenky',
    labelEn: 'Finance & tickets',
    modules: ['budget', 'refunds', 'ticket_security'],
  },
  {
    id: 'system',
    labelCs: 'Systém & komunikace',
    labelEn: 'System & communication',
    modules: ['analytics', 'logs', 'newsletter', 'email_settings'],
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
};
