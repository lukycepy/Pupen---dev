/**
 * Centrální matice viditelnosti modulů (feature flags). Bezpečné pro klienta.
 * Neznámý nebo nově přidaný modul je vždy „hidden“, dokud ho správce vědomě nezapne.
 */
export type ModuleVisibility = 'public' | 'members_only' | 'hidden';
export const MODULE_VISIBILITIES: ModuleVisibility[] = ['public', 'members_only', 'hidden'];

export type SiteModuleDef = {
  id: string;
  label: { cs: string; en: string };
  /** Veřejné stránky (slug pod /[lang]/) patřící modulu. */
  pages: string[];
  /** Záložky členské sekce patřící modulu. */
  memberTabs: string[];
  /** Výchozí stav, když v DB chybí záznam (DB seed drží stejné hodnoty). */
  fallback: ModuleVisibility;
};

export const SITE_MODULES: SiteModuleDef[] = [
  { id: 'eshop', label: { cs: 'E-shop (merch)', en: 'E-shop (merch)' }, pages: ['merch'], memberTabs: [], fallback: 'public' },
  { id: 'pujcovna', label: { cs: 'Půjčovna vybavení', en: 'Equipment rental' }, pages: [], memberTabs: ['inventory'], fallback: 'public' },
  { id: 'hlasovani', label: { cs: 'Hlasování a ankety', en: 'Voting & polls' }, pages: [], memberTabs: ['polls', 'voting'], fallback: 'public' },
  { id: 'harmonogram', label: { cs: 'Harmonogram', en: 'Schedule' }, pages: ['harmonogram'], memberTabs: [], fallback: 'public' },
  { id: 'menza', label: { cs: 'Menza', en: 'Canteen' }, pages: ['menza'], memberTabs: [], fallback: 'public' },
  { id: 'mhd', label: { cs: 'MHD odjezdy', en: 'Public transport' }, pages: ['doprava'], memberTabs: [], fallback: 'public' },
  { id: 'patroni', label: { cs: 'Patroni pro prváky', en: 'Freshman mentors' }, pages: ['patroni'], memberTabs: [], fallback: 'public' },
  { id: 'gamifikace', label: { cs: 'Gamifikace (odznaky, odměny)', en: 'Gamification (badges, rewards)' }, pages: [], memberTabs: ['badges', 'rewards'], fallback: 'public' },
  { id: 'ai', label: { cs: 'AI asistent pro psaní textů (admin)', en: 'AI writing assistant (admin)' }, pages: [], memberTabs: [], fallback: 'hidden' },
  { id: 'webhooks', label: { cs: 'Odchozí HTTPS webhooky', en: 'Outgoing HTTPS webhooks' }, pages: [], memberTabs: [], fallback: 'hidden' },
  { id: 'public_api', label: { cs: 'Veřejné API', en: 'Public API' }, pages: [], memberTabs: [], fallback: 'hidden' },
  { id: 'ticketing_pro', label: { cs: 'Pokročilý ticketing (storno, předání, týmy, připomínky)', en: 'Advanced ticketing (cancel, transfer, teams, reminders)' }, pages: ['vstupenka'], memberTabs: [], fallback: 'hidden' },
  { id: 'wallet', label: { cs: 'Apple / Google Wallet', en: 'Apple / Google Wallet' }, pages: [], memberTabs: [], fallback: 'hidden' },
  { id: 'partners_portal', label: { cs: 'Pro partnery a sponzory', en: 'Partners & sponsors' }, pages: ['partneri'], memberTabs: [], fallback: 'hidden' },
  { id: 'e2e_chat', label: { cs: 'E2E šifrovaný členský chat', en: 'E2E encrypted member chat' }, pages: [], memberTabs: ['e2e_chat'], fallback: 'hidden' },
  { id: 'ai_assistant', label: { cs: 'Pupen Inteligence (PI)', en: 'Pupen Intelligence (PI)' }, pages: [], memberTabs: [], fallback: 'hidden' },
  { id: 'schranka_anon', label: { cs: 'Anonymní schránka důvěry (*.czu.cz)', en: 'Anonymous trust box (*.czu.cz)' }, pages: ['anonymni-schranka'], memberTabs: [], fallback: 'hidden' },
];

export const SITE_MODULE_IDS = SITE_MODULES.map((m) => m.id);

/** Moduly, které kill switch AI (AI-053) vypíná najednou. */
export const AI_MODULE_IDS = ['ai', 'ai_assistant'] as const;

export function normalizeVisibility(v: unknown): ModuleVisibility | null {
  return v === 'public' || v === 'members_only' || v === 'hidden' ? v : null;
}

export function defaultModuleMap(): Record<string, ModuleVisibility> {
  return Object.fromEntries(SITE_MODULES.map((m) => [m.id, m.fallback]));
}

/** Viditelnost modulu z mapy; neznámé → hidden. */
export function visibilityOf(map: Record<string, ModuleVisibility> | null | undefined, id: string): ModuleVisibility {
  const v = map?.[id];
  if (v) return v;
  return SITE_MODULES.find((m) => m.id === id)?.fallback ?? 'hidden';
}

export function moduleForPage(slug: string) {
  return SITE_MODULES.find((m) => m.pages.includes(slug)) || null;
}

export function moduleForMemberTab(tab: string) {
  return SITE_MODULES.find((m) => m.memberTabs.includes(tab)) || null;
}

/**
 * Promítne feature flags do konfigurace stránek (navigace, patička, vyhledávání):
 * stránky skrytých modulů a changelog mimo sandbox dostanou `enabled: false`.
 */
export function applyModuleFlagsToPages<T extends Record<string, any>>(pages: T, modules: Record<string, ModuleVisibility> | null | undefined, sandbox: boolean): T {
  const out: Record<string, any> = { ...pages };
  for (const m of SITE_MODULES) {
    if (visibilityOf(modules, m.id) !== 'hidden') continue;
    for (const slug of m.pages) out[slug] = { ...(out[slug] || {}), enabled: false };
  }
  if (!sandbox) out.changelog = { ...(out.changelog || {}), enabled: false };
  return out as T;
}
