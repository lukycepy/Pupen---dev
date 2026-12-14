import { getServerSupabase } from '@/lib/supabase-server';
import { ADMIN_MODULE_KEYS } from '@/lib/rbac';

/** Klíče, které lze udělit v module_permissions: Admin Shell + všechny moduly z module_settings. Až po guardu. */
export async function loadPermissionKeys(): Promise<string[]> {
  const { data, error } = await getServerSupabase().from('module_settings').select('module_key').order('module_key');
  if (error) throw error;
  const keys = new Set<string>(ADMIN_MODULE_KEYS);
  for (const row of data ?? []) if (typeof row.module_key === 'string') keys.add(row.module_key);
  return [...keys];
}
