/**
 * RBAC: role, modulová oprávnění a jejich vyhodnocení.
 * Čisté funkce bez přístupu k DB, sdílí je server (lib/auth.ts, API) i klient (Navbar, Admin UI).
 * SQL protějšek je public.has_module_permission() v supabase/migrations/002_auth_rbac.sql: logika musí zůstat stejná.
 */

export const ROLES = ['member', 'moderator', 'admin', 'superadmin'] as const;
export type Role = (typeof ROLES)[number];

/** Role, které vidí odkaz na administraci (přístup k záložkám ale určují modulová oprávnění). */
export const STAFF_ROLES: readonly Role[] = ['moderator', 'admin', 'superadmin'];

export type ModuleAccess = 'view' | 'edit';
export const MODULE_ACCESS_LEVELS: readonly ModuleAccess[] = ['view', 'edit'];

/** Klíče oprávnění samotného Admin Shellu. Další klíče přibývají s moduly v `module_settings`. */
export const ADMIN_MODULE_KEYS = ['dashboard', 'users', 'settings'] as const;
export type AdminModuleKey = (typeof ADMIN_MODULE_KEYS)[number];

export const MODULE_VISIBILITIES = ['hidden', 'admin_only', 'members', 'public'] as const;
export type ModuleVisibility = (typeof MODULE_VISIBILITIES)[number];

export type ModulePermissions = Record<string, ModuleAccess>;

export type Profile = {
  id: string;
  email: string | null;
  username: string | null;
  full_name: string | null;
  role: Role;
  module_permissions: ModulePermissions;
  /** Trvalá oprávnění (přímá + vlastní role) bez delegací; vyplňuje jen server. */
  own_permissions?: ModulePermissions;
  /** SEC-008: povinné 2FA a relace ještě není ověřená; do ověření žádná oprávnění. */
  mfa_pending?: boolean;
  is_active: boolean;
  created_at?: string;
  updated_at?: string;
};

export const PROFILE_COLUMNS = 'id, email, username, full_name, role, module_permissions, is_active, created_at, updated_at';

export function isRole(value: unknown): value is Role {
  return typeof value === 'string' && (ROLES as readonly string[]).includes(value);
}

export function roleRank(role: Role): number {
  return ROLES.indexOf(role);
}

export function isStaff(profile: Pick<Profile, 'role' | 'is_active'> | null | undefined): boolean {
  return !!profile && profile.is_active && STAFF_ROLES.includes(profile.role);
}

export function accessRank(access: ModuleAccess | null | undefined): number {
  if (access === 'edit') return 2;
  if (access === 'view') return 1;
  return 0;
}

export function isModuleKey(value: unknown): value is string {
  return typeof value === 'string' && /^[a-z][a-z0-9_]*$/.test(value) && value.length <= 64;
}

/** Očistí jsonb z DB: ponechá jen platné klíče s hodnotou 'view' | 'edit'. */
export function normalizePermissions(raw: unknown): ModulePermissions {
  const out: ModulePermissions = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (isModuleKey(key) && (value === 'view' || value === 'edit')) out[key] = value;
  }
  return out;
}

export function toProfile(row: Record<string, unknown>): Profile {
  return {
    id: String(row.id),
    email: typeof row.email === 'string' ? row.email : null,
    username: typeof row.username === 'string' ? row.username : null,
    full_name: typeof row.full_name === 'string' ? row.full_name : null,
    role: isRole(row.role) ? row.role : 'member',
    module_permissions: normalizePermissions(row.module_permissions),
    is_active: row.is_active !== false,
    created_at: typeof row.created_at === 'string' ? row.created_at : undefined,
    updated_at: typeof row.updated_at === 'string' ? row.updated_at : undefined,
  };
}

/**
 * superadmin smí vše; admin a moderator jen s povoleným klíčem v module_permissions
 * ('edit' zahrnuje 'view'); member a neaktivní účty nesmí nic.
 */
export function hasModulePermission(
  profile: Pick<Profile, 'role' | 'is_active' | 'module_permissions'> | null | undefined,
  moduleKey: string,
  level: ModuleAccess = 'view',
): boolean {
  if (!profile || !profile.is_active || (profile as Partial<Profile>).mfa_pending) return false;
  if (profile.role === 'superadmin') return true;
  if (profile.role !== 'admin' && profile.role !== 'moderator') return false;
  return accessRank(profile.module_permissions?.[moduleKey]) >= accessRank(level);
}

/** Úroveň přístupu aktuálního profilu k modulu (superadmin = 'edit'). */
export function effectiveAccess(
  profile: Pick<Profile, 'role' | 'is_active' | 'module_permissions'>,
  moduleKey: string,
): ModuleAccess | null {
  if (hasModulePermission(profile, moduleKey, 'edit')) return 'edit';
  if (hasModulePermission(profile, moduleKey, 'view')) return 'view';
  return null;
}
