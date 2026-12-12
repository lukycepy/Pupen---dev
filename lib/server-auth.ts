import { getClientIp } from '@/lib/rate-limit';
import { PROFILE_PERMISSION_KEYS_SET, type RbacModuleId } from '@/lib/rbac/registry';
import { isRequestBanned } from '@/lib/security/bans';
import { withSchemaCacheRetry } from '@/lib/schema-cache-retry';
import { getServerSupabase } from '@/lib/supabase-server';
import { getRlsSupabase } from '@/lib/supabase-rls';

interface AdminProfileRow {
  is_admin?: boolean | null;
  can_manage_admins?: boolean | null;
}

interface MemberProfileRow extends AdminProfileRow {
  is_member?: boolean | null;
  can_view_member_portal?: boolean | null;
  can_edit_member_portal?: boolean | null;
}

interface TrustBoxAdminRow {
  can_view_pii?: boolean | null;
}

interface AppRoleJoinRow {
  role_id?: string | null;
  app_roles?:
    | {
        id?: string | null;
        name?: string | null;
        permissions?: Record<string, unknown> | null;
      }
    | Array<{
        id?: string | null;
        name?: string | null;
        permissions?: Record<string, unknown> | null;
      }>
    | null;
}

interface LoginAliasRow {
  email?: string | null;
}

type EffectiveProfile = Record<string, unknown> & {
  is_admin?: boolean | null;
  is_member?: boolean | null;
  can_manage_admins?: boolean | null;
  can_view_member_portal?: boolean | null;
  can_edit_member_portal?: boolean | null;
  assigned_roles?: Array<{ id: string; name: string }>;
  login_aliases?: string[];
  has_admin_access?: boolean;
  has_member_access?: boolean;
};

type GetMyProfileRpcRow = Record<string, unknown>;

function getErrorMessage(error: unknown) {
  if (error instanceof Error) return error.message;
  if (error && typeof error === 'object' && 'message' in error) {
    return String((error as { message?: unknown }).message || 'Error');
  }
  return String(error || 'Error');
}

function toRecord(value: unknown) {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

function isMissingRelation(error: unknown, relation: string) {
  const message = getErrorMessage(error);
  return new RegExp(relation, 'i').test(message) && /(schema cache|does not exist|relation|table)/i.test(message);
}

function mergeRolePermissions(profile: EffectiveProfile, permissions: Record<string, unknown>) {
  for (const [key, value] of Object.entries(permissions)) {
    if (!PROFILE_PERMISSION_KEYS_SET.has(key)) continue;
    if (value === true) {
      profile[key] = true;
    }
  }
}

/**
 * Normalizace efektivního profilu:
 *  - SUPERADMIN (can_manage_admins) dostane všechna oprávnění z registry (bez ručního zaškrtávání),
 *  - can_edit_X implikuje can_view_X.
 */
function normalizeEffectivePermissions(profile: EffectiveProfile) {
  if (profile.can_manage_admins === true) {
    for (const key of PROFILE_PERMISSION_KEYS_SET) profile[key] = true;
    profile.is_admin = true;
    profile.is_superadmin = true;
    return;
  }
  for (const key of PROFILE_PERMISSION_KEYS_SET) {
    if (key.startsWith('can_edit_') && profile[key] === true) {
      profile[`can_view_${key.slice('can_edit_'.length)}`] = true;
    }
  }
}

/** Jednotná kontrola oprávnění modulu nad efektivním profilem (superadmin = vždy true). */
export function hasModulePermission(
  profile: Record<string, unknown> | null | undefined,
  moduleId: RbacModuleId,
  level: 'view' | 'edit' = 'view',
) {
  if (!profile) return false;
  if (profile.can_manage_admins === true) return true;
  if (profile[`can_edit_${moduleId}`] === true) return true;
  return level === 'view' && profile[`can_view_${moduleId}`] === true;
}

/** Guard: admin s oprávněním k modulu (z profilu nebo z dynamických rolí). */
export async function requireModulePermission(req: Request, moduleId: RbacModuleId, level: 'view' | 'edit' = 'view') {
  const { user, profile } = await requireAdmin(req);
  if (!hasModulePermission(profile, moduleId, level)) throw new Error('Forbidden');
  return { user, profile };
}

async function getOwnProfile(supabase: ReturnType<typeof getRlsSupabase>, token?: string) {
  const userRes = token ? await supabase.auth.getUser(token) : await supabase.auth.getUser();
  const userId = String(userRes.data?.user?.id || '').trim();
  if (!userId) throw new Error(`[GET_OWN_PROFILE_SELHAL] ${userRes.error?.message || "auth.getUser() nevrátil user.id"} | hasToken=${Boolean(token)}`);

  try {
    const res = await withSchemaCacheRetry(supabase, () => supabase.rpc('get_my_profile'));
    if (res.error) throw res.error;
    const data = (res as { data?: unknown }).data;
    if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
    return data as GetMyProfileRpcRow as EffectiveProfile;
  } catch (error: unknown) {
    const message = getErrorMessage(error);
    const canFallback =
      /get_my_profile/i.test(message) &&
      /(schema cache|could not find the function|does not exist|relation|table)/i.test(message);
    if (!canFallback) throw error;

    const serviceSupabase = getServerSupabase();
    try {
      await serviceSupabase.rpc('admin_reload_schema_cache');
    } catch {}

    const profileRes = await serviceSupabase.from('profiles').select('*').eq('id', userId).maybeSingle();
    if (profileRes.error) throw profileRes.error;
    return (profileRes.data || null) as EffectiveProfile | null;
  }
}

export function getBearerToken(req: Request) {
  const auth = req.headers.get('authorization') || req.headers.get('Authorization') || '';
  const m = String(auth).match(/^Bearer\s+(.+)$/i);
  if (m?.[1]) return m[1];

  const alt = req.headers.get('x-supabase-token') || '';
  const mm = String(alt).match(/^Bearer\s+(.+)$/i);
  if (mm?.[1]) return mm[1];
  if (alt && !alt.toLowerCase().startsWith('bearer ')) return alt;
  return null;
}

export async function requireUser(req: Request) {
  const token = getBearerToken(req);
  if (!token) throw new Error('Unauthorized');
  const supabase = getRlsSupabase(token);
  const res = await supabase.auth.getUser(token);
  const user = res.data?.user;
  if (!user) throw new Error('Unauthorized');
  const ip = getClientIp(req) || 'unknown';
  if (await isRequestBanned({ ip, identityId: user.id })) {
    // Routy mapují 'Forbidden' na 403; 'Banned' by ve většině z nich spadlo do 500.
    throw Object.assign(new Error('Forbidden'), { code: 'Banned', banned: true });
  }
  return user;
}

export async function getEffectiveProfileByToken(token: string) {
  const supabase = getRlsSupabase(token);
  const res = await supabase.auth.getUser(token);
  const user = res.data?.user;
  if (!user) {
    const authErr = res.error;
    const errMsg = authErr?.message || "auth.getUser() vrátil prázdného uživatele (user=null)";
    const errCode = (authErr as any)?.code || "";
    const errStatus = (authErr as any)?.status || "";
    const envUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "chybí";
    throw new Error(`[GET_USER_SELHAL] ${errMsg} | status=${errStatus} | code=${errCode} | supabaseUrl=${envUrl} | tokenLen=${token?.length || 0}`);
  }

  const profile = await getOwnProfile(supabase, token);

  const effectiveProfile: EffectiveProfile = {
    ...(profile || {}),
    email: (profile?.email as string | null | undefined) || user.email || null,
    assigned_roles: [],
    login_aliases: [],
  };

  const serviceSupabase = getServerSupabase();

  try {
    const rolesRes = await serviceSupabase
      .from('app_user_roles')
      .select('role_id, app_roles:role_id(id,name,permissions)')
      .eq('user_id', user.id);
    if (rolesRes.error) throw rolesRes.error;

    const assignedRoles: Array<{ id: string; name: string }> = [];
    for (const row of (rolesRes.data || []) as AppRoleJoinRow[]) {
      const roleData = Array.isArray(row.app_roles) ? row.app_roles[0] : row.app_roles;
      const roleId = String(roleData?.id || row.role_id || '').trim();
      const roleName = String(roleData?.name || '').trim();
      if (roleId && roleName) {
        assignedRoles.push({ id: roleId, name: roleName });
      }
      mergeRolePermissions(effectiveProfile, toRecord(roleData?.permissions));
    }
    effectiveProfile.assigned_roles = assignedRoles;
  } catch (error: unknown) {
    if (!isMissingRelation(error, 'app_user_roles')) throw error;
  }

  try {
    const aliasesRes = await serviceSupabase
      .from('user_login_aliases')
      .select('email')
      .eq('user_id', user.id)
      .order('email', { ascending: true });
    if (aliasesRes.error) throw aliasesRes.error;
    effectiveProfile.login_aliases = (aliasesRes.data || [])
      .map((row: LoginAliasRow) => String(row.email || '').trim().toLowerCase())
      .filter(Boolean);
  } catch (error: unknown) {
    if (!isMissingRelation(error, 'user_login_aliases')) throw error;
  }

  normalizeEffectivePermissions(effectiveProfile);

  effectiveProfile.has_admin_access = !!(effectiveProfile.is_admin || effectiveProfile.can_manage_admins);
  effectiveProfile.has_member_access = !!(
    effectiveProfile.is_member ||
    effectiveProfile.is_admin ||
    effectiveProfile.can_manage_admins ||
    effectiveProfile.can_view_member_portal ||
    effectiveProfile.can_edit_member_portal
  );

  return { user, profile: effectiveProfile, supabase };
}

/** Je-li v nastavení zapnuto „Vyžadovat 2FA pro všechny admin role“, admin API přijme jen session s AAL2. */
async function enforceAdminMfaPolicy(token: string) {
  const [{ getSecuritySettings }, { tokenAal }] = await Promise.all([import('@/lib/security/site-settings'), import('@/lib/security/admin-mfa')]);
  const settings = await getSecuritySettings();
  if (settings.require_admin_2fa && tokenAal(token) !== 'aal2') throw new Error('Forbidden');
}

export async function requireAdmin(req: Request) {
  const token = getBearerToken(req);
  if (!token) throw new Error('Unauthorized');
  const user = await requireUser(req);
  const { profile } = await getEffectiveProfileByToken(token);
  if (!profile?.has_admin_access) throw new Error('Forbidden');
  await enforceAdminMfaPolicy(token);
  return { user, profile: profile as AdminProfileRow & EffectiveProfile };
}

export async function requireSuperadmin(req: Request) {
  const { user, profile } = await requireAdmin(req);
  if (!profile?.can_manage_admins) throw new Error('Forbidden');
  return { user, profile };
}

export async function requireMember(req: Request) {
  const token = getBearerToken(req);
  if (!token) throw new Error('Unauthorized');
  const user = await requireUser(req);
  const { profile } = await getEffectiveProfileByToken(token);
  if (!profile?.has_member_access) throw new Error('Forbidden');
  return { user, profile: profile as MemberProfileRow & EffectiveProfile };
}

export async function requireTrustBoxAdmin(req: Request) {
  const token = getBearerToken(req);
  if (!token) throw new Error('Unauthorized');
  const supabase = getRlsSupabase(token);
  const user = await requireUser(req);
  const profile = await getOwnProfile(supabase, token);
  const isSuperadmin = !!(profile as AdminProfileRow | null)?.can_manage_admins;
  if (isSuperadmin) return { user, isSuperadmin: true, canViewPii: true };

  const row = await supabase.from('trust_box_admins').select('can_view_pii').eq('user_id', user.id).maybeSingle<TrustBoxAdminRow>();
  if (row.error) throw row.error;
  if (!row.data) throw new Error('Forbidden');
  return { user, isSuperadmin: false, canViewPii: !!row.data.can_view_pii };
}
