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
} as const;

/** Veřejně čitelné klíče (is_public = true). */
export const PUBLIC_SITE_KEYS = [SITE_KEYS.name, SITE_KEYS.contactEmail, SITE_KEYS.banner, SITE_KEYS.authMethods] as const;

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

export type SiteBanner = { enabled: boolean; text_cs: string; text_en: string };
export type AuditExportSettings = { enabled: boolean; recipients: string[] };
export type IpWhitelistSettings = { enabled: boolean; ips: string[] };

export type PublicSiteSettings = {
  name: string | null;
  contact_email: string | null;
  banner: SiteBanner;
  auth_methods: AuthMethods;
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
  };
}

export function parseAdminSettings(rows: Row[]): AdminSiteSettings {
  const map = new Map(rows.map((r) => [r.key, r.value]));
  const audit = asObject(map.get(SITE_KEYS.auditExport));
  const sandbox = asObject(map.get(SITE_KEYS.sandboxIpWhitelist));
  return {
    ...parsePublicSettings(rows),
    admin_2fa_required: map.get(SITE_KEYS.admin2fa) === true,
    audit_export: { enabled: audit.enabled === true, recipients: asStringList(audit.recipients) },
    sandbox_ip_whitelist: { enabled: sandbox.enabled === true, ips: asStringList(sandbox.ips) },
    sandbox_ip_block_page: parseBlockPage(map.get(SITE_KEYS.sandboxBlockPage)),
  };
}

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const USERNAME_RE = /^[a-z0-9][a-z0-9._-]{2,31}$/;
