import { getServerSupabase } from '@/lib/supabase-server';
import { withSchemaCacheRetry } from '@/lib/schema-cache-retry';
import { PROFILE_PERMISSION_KEYS_SET } from '@/lib/rbac/registry';

/**
 * Sloupce oprávnění v `profiles` slouží jako cache pro RLS politiky v DB.
 * Hodnota = (ruční grant) OR (grant z některé přiřazené role).
 * "Ruční grant" = sloupec je true, ale žádná z rolí, které měl uživatel PŘED změnou, ho neudělovala.
 * Tím se nepřepíše např. ručně nastavený can_manage_admins (ochrana proti zamčení superadmina).
 */

type Supabase = ReturnType<typeof getServerSupabase>;
type RoleJoinRow = { app_roles?: { permissions?: unknown } | Array<{ permissions?: unknown }> | null };

function toRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

export async function getRoleGrantedKeys(supabase: Supabase, userId: string) {
  const res = await withSchemaCacheRetry(supabase, () =>
    supabase.from('app_user_roles').select('role_id, app_roles:role_id (permissions)').eq('user_id', userId),
  );
  if (res.error) throw res.error;
  const keys = new Set<string>();
  let trustbox = false;
  for (const row of (res.data || []) as RoleJoinRow[]) {
    const role = Array.isArray(row.app_roles) ? row.app_roles[0] : row.app_roles;
    const perms = toRecord(role?.permissions);
    for (const [k, v] of Object.entries(perms)) {
      if (v !== true) continue;
      if (PROFILE_PERMISSION_KEYS_SET.has(k)) keys.add(k);
      if (k === 'trustbox_admin') trustbox = true;
    }
  }
  return { keys, trustbox };
}

export async function recomputeProfilePermissions(supabase: Supabase, userId: string, priorRoleKeys: Set<string>) {
  const profileRes = await withSchemaCacheRetry(supabase, () =>
    supabase.from('profiles').select('*').eq('id', userId).maybeSingle(),
  );
  if (profileRes.error) throw profileRes.error;
  const current = toRecord(profileRes.data);

  const { keys: roleKeys, trustbox } = await getRoleGrantedKeys(supabase, userId);

  const computed: Record<string, boolean> = {};
  for (const k of PROFILE_PERMISSION_KEYS_SET) {
    if (!(k in current)) continue; // sloupec v DB (zatím) neexistuje
    const manual = current[k] === true && !priorRoleKeys.has(k);
    computed[k] = manual || roleKeys.has(k);
  }

  if (Object.keys(computed).length) {
    await withSchemaCacheRetry(supabase, () => supabase.from('profiles').update(computed).eq('id', userId).throwOnError());
  }

  if (trustbox) {
    const existing = await withSchemaCacheRetry(supabase, () =>
      supabase.from('trust_box_admins').select('user_id').eq('user_id', userId).maybeSingle(),
    );
    if (!existing.error && !existing.data) {
      await withSchemaCacheRetry(supabase, () =>
        supabase.from('trust_box_admins').insert([{ user_id: userId, can_view_pii: false }]).throwOnError(),
      );
    }
  }

  const before = Object.keys(computed).filter((k) => current[k] === true);
  const after = Object.keys(computed).filter((k) => computed[k]);
  return {
    computed,
    enabledKeys: after,
    added: after.filter((k) => !before.includes(k)),
    removed: before.filter((k) => !after.includes(k)),
  };
}
