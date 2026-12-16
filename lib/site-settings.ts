import { parseBlockPage, type BlockPageSettings } from '@/lib/block-page';

/**
 * Klíče a tvary hodnot v `public.site_settings` pro Modul 1. Čisté funkce bez DB, sdílí je server i klient.
 * Výchozí hodnoty odpovídají migraci 002_auth_rbac.sql (CUST-001: vše volitelné je vypnuté).
 */

export const SITE_KEYS = {
  name: 'site.name',
  contactEmail: 'site.contact_email',
  banner: 'site.banner',
  authMethods: 'auth.methods',
  admin2fa: 'auth.admin_2fa_required',
  auditExport: 'audit.retention_export',
  sandboxIpWhitelist: 'sandbox.ip_whitelist',
  sandboxBlockPage: 'sandbox_ip_block_page',
  gdprSelfService: 'gdpr.self_service',
  maintenance: 'site.maintenance',
  sandboxBanner: 'sandbox.banner',
  readonly: 'site.readonly',
} as const;

/** Veřejně čitelné klíče (is_public = true). */
export const PUBLIC_SITE_KEYS = [SITE_KEYS.name, SITE_KEYS.contactEmail, SITE_KEYS.banner, SITE_KEYS.authMethods, SITE_KEYS.gdprSelfService, SITE_KEYS.maintenance, SITE_KEYS.sandboxBanner, SITE_KEYS.readonly] as const;

/** Samoobsluha GDPR (SEC-013 export, SEC-014 výmaz). CUST-001: výchozí vypnuto, žádost pak jde e-mailem správci. */
export type GdprSelfService = { export: boolean; erase: boolean };
export const DEFAULT_GDPR_SELF_SERVICE: GdprSelfService = { export: false, erase: false };

export const AUTH_METHOD_KEYS = ['email_password', 'username_password', 'magic_link', 'google', 'passkeys'] as const;
export type AuthMethodKey = (typeof AUTH_METHOD_KEYS)[number];
export type AuthMethods = Record<AuthMethodKey, boolean>;

/**
 * Metody, které umí UI i API už teď. Passkeys (WebAuthn) a povinné 2FA pro adminy jsou v DB připravené
 * jako vypnuté flagy, API je ale nedovolí zapnout, dokud nevznikne jejich modul.
 */
export const IMPLEMENTED_AUTH_METHODS: readonly AuthMethodKey[] = ['email_password', 'username_password', 'magic_link', 'google'];
/** Metody, které umí přihlásit samostatně (bez nich by se nikdo nepřihlásil). */
export const PRIMARY_AUTH_METHODS: readonly AuthMethodKey[] = ['email_password', 'username_password', 'magic_link', 'google'];

export const DEFAULT_AUTH_METHODS: AuthMethods = {
  email_password: true,
  username_password: false,
  magic_link: false,
  google: false,
  passkeys: false,
};

/** ADM-017: režim údržby s vlastní zprávou (CUST-001: výchozí vypnuto). Admin, přihlášení a cron zůstávají dostupné. */
export type MaintenanceSettings = { enabled: boolean; message_cs: string; message_en: string };
export const MAINTENANCE_MESSAGE_MAX = 600;
/** ADM-055: štítek „testovací prostředí“ na všech stránkách (CUST-001: výchozí vypnuto). */
export type SandboxBannerSettings = { enabled: boolean };

/** SEC-040: nouzový režim jen pro čtení (zápisy do API se odmítnou, čtení a administrace zůstávají). */
export type ReadonlySettings = { enabled: boolean };
export function parseReadonly(value: unknown): ReadonlySettings {
  return { enabled: asObject(value).enabled === true };
}

/** Zápisy, které nouzový režim propustí: administrace (správce musí umět režim vypnout), cron, health, `me`. */
export function readonlyExempt(pathname: string): boolean {
  return /^\/api\/(admin|health|cron|site|me|auth)(\/|$)/.test(pathname);
}

/** Cesty, které režim údržby nikdy neblokuje (správa, přihlášení, zdraví, cron). */
export function maintenanceExempt(pathname: string): boolean {
  return (
    /^\/(cs|en)\/(admin|prihlaseni|obnova-hesla)(\/|$)/.test(pathname) ||
    /^\/api\/(admin|health|cron|site|me|auth)(\/|$)/.test(pathname) ||
    pathname.startsWith('/auth/') ||
    pathname.startsWith('/_next') ||
    /\.[^/]+$/.test(pathname)
  );
}

export function parseMaintenance(value: unknown): MaintenanceSettings {
  const o = asObject(value);
  return {
    enabled: o.enabled === true,
    message_cs: typeof o.message_cs === 'string' ? o.message_cs : '',
    message_en: typeof o.message_en === 'string' ? o.message_en : '',
  };
}

export function parseSandboxBanner(value: unknown): SandboxBannerSettings {
  return { enabled: asObject(value).enabled === true };
}

export type SiteBanner = { enabled: boolean; text_cs: string; text_en: string };
export type AuditExportSettings = { enabled: boolean; recipients: string[] };
export type IpRule = { ip: string; label?: string; expires_at?: string | null };
export type IpWhitelistSettings = {
  enabled: boolean;
  /** Platné IP adresy (bez expirovaných); zpětná kompatibilita se starým tvarem. */
  ips: string[];
  starts_at: string | null;
  ends_at: string | null;
  ip_rules: IpRule[];
};

export const IP_LABEL_MAX = 80;

function asIsoOrNull(value: unknown): string | null {
  if (typeof value !== 'string' || !value) return null;
  const time = Date.parse(value);
  return Number.isNaN(time) ? null : new Date(time).toISOString();
}

/** Aktuálně platná pravidla (expirace vůči UTC času `now`). */
export function activeIpRules(rules: IpRule[], now = Date.now()): IpRule[] {
  return rules.filter((r) => !r.expires_at || Date.parse(r.expires_at) > now);
}

export type WhitelistState = 'off' | 'scheduled' | 'active' | 'active_until' | 'expired';

/** Stav whitelistu v čase `now` (stejná logika jako DB funkce check_sandbox_ip). */
export function whitelistState(cfg: Pick<IpWhitelistSettings, 'enabled' | 'starts_at' | 'ends_at'>, now = Date.now()): WhitelistState {
  if (!cfg.enabled) return 'off';
  if (cfg.starts_at && now < Date.parse(cfg.starts_at)) return 'scheduled';
  if (cfg.ends_at) return now >= Date.parse(cfg.ends_at) ? 'expired' : 'active_until';
  return 'active';
}

export function parseIpWhitelist(value: unknown): IpWhitelistSettings {
  const o = asObject(value);
  let rules: IpRule[] = [];
  if (Array.isArray(o.ip_rules)) {
    for (const raw of o.ip_rules) {
      const r = asObject(raw);
      if (typeof r.ip !== 'string' || !r.ip.trim()) continue;
      const rule: IpRule = { ip: r.ip.trim() };
      if (typeof r.label === 'string' && r.label.trim()) rule.label = r.label.trim().slice(0, IP_LABEL_MAX);
      rule.expires_at = asIsoOrNull(r.expires_at);
      rules.push(rule);
    }
  } else {
    rules = asStringList(o.ips).map((ip) => ({ ip, expires_at: null }));
  }
  return {
    enabled: o.enabled === true,
    ips: activeIpRules(rules).map((r) => r.ip),
    starts_at: asIsoOrNull(o.starts_at),
    ends_at: asIsoOrNull(o.ends_at),
    ip_rules: rules,
  };
}

export type PublicSiteSettings = {
  name: string | null;
  contact_email: string | null;
  banner: SiteBanner;
  auth_methods: AuthMethods;
  gdpr_self_service: GdprSelfService;
  maintenance: MaintenanceSettings;
  readonly: ReadonlySettings;
  sandbox_banner: SandboxBannerSettings;
};

export type AdminSiteSettings = PublicSiteSettings & {
  admin_2fa_required: boolean;
  audit_export: AuditExportSettings;
  sandbox_ip_whitelist: IpWhitelistSettings;
  sandbox_ip_block_page: BlockPageSettings;
};

export const AUDIT_RETENTION_DAYS = 90;
export const BANNER_MAX_LENGTH = 280;

type Row = { key: string; value: unknown };

function asObject(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function asStringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string' && !!v.trim()).map((v) => v.trim()) : [];
}

export function parseAuthMethods(value: unknown): AuthMethods {
  const obj = asObject(value);
  const out = { ...DEFAULT_AUTH_METHODS };
  for (const key of AUTH_METHOD_KEYS) {
    if (typeof obj[key] === 'boolean') out[key] = obj[key] as boolean;
  }
  // Neimplementované metody jsou vždy vypnuté, i kdyby je někdo zapnul přímo v DB.
  for (const key of AUTH_METHOD_KEYS) {
    if (!IMPLEMENTED_AUTH_METHODS.includes(key)) out[key] = false;
  }
  return out;
}

export function parseBanner(value: unknown): SiteBanner {
  const obj = asObject(value);
  return {
    enabled: obj.enabled === true,
    text_cs: typeof obj.text_cs === 'string' ? obj.text_cs : '',
    text_en: typeof obj.text_en === 'string' ? obj.text_en : '',
  };
}

export function parsePublicSettings(rows: Row[]): PublicSiteSettings {
  const map = new Map(rows.map((r) => [r.key, r.value]));
  return {
    name: asString(map.get(SITE_KEYS.name)),
    contact_email: asString(map.get(SITE_KEYS.contactEmail)),
    banner: parseBanner(map.get(SITE_KEYS.banner)),
    auth_methods: parseAuthMethods(map.get(SITE_KEYS.authMethods)),
    gdpr_self_service: parseGdprSelfService(map.get(SITE_KEYS.gdprSelfService)),
    maintenance: parseMaintenance(map.get(SITE_KEYS.maintenance)),
    readonly: parseReadonly(map.get(SITE_KEYS.readonly)),
    sandbox_banner: parseSandboxBanner(map.get(SITE_KEYS.sandboxBanner)),
  };
}

export function parseGdprSelfService(value: unknown): GdprSelfService {
  const o = asObject(value);
  return { export: o.export === true, erase: o.erase === true };
}

export function parseAdminSettings(rows: Row[]): AdminSiteSettings {
  const map = new Map(rows.map((r) => [r.key, r.value]));
  const audit = asObject(map.get(SITE_KEYS.auditExport));
  return {
    ...parsePublicSettings(rows),
    admin_2fa_required: map.get(SITE_KEYS.admin2fa) === true,
    audit_export: { enabled: audit.enabled === true, recipients: asStringList(audit.recipients) },
    sandbox_ip_whitelist: parseIpWhitelist(map.get(SITE_KEYS.sandboxIpWhitelist)),
    sandbox_ip_block_page: parseBlockPage(map.get(SITE_KEYS.sandboxBlockPage)),
  };
}

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const USERNAME_RE = /^[a-z0-9][a-z0-9._-]{2,31}$/;
