import type { User } from '@supabase/supabase-js';
import { getServerSupabase } from '@/lib/supabase-server';

/**
 * Serverové guardy pro API routy. Klient posílá Supabase access token v `Authorization: Bearer <token>`.
 * Guardy vyhazují Error('Unauthorized') / Error('Forbidden'); route je mapuje na 401 / 403 (viz authErrorStatus).
 *
 * Pravidlo (CLAUDE.md): každý admin endpoint volá requireModulePermission(req, '<module>', 'view' | 'edit'),
 * nikdy jen obecnou kontrolu „je admin“.
 */

export type ModuleAccess = 'view' | 'edit';

export type Profile = {
  id: string;
  email: string | null;
  full_name: string | null;
  locale: 'cs' | 'en';
  is_member: boolean;
  is_admin: boolean;
  is_superadmin: boolean;
  module_permissions: Record<string, ModuleAccess>;
};

export type AuthContext = { user: User; profile: Profile };

function getBearerToken(req: Request): string | null {
  const header = req.headers.get('authorization') || '';
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim() || null;
}

export async function requireUser(req: Request): Promise<AuthContext> {
  const token = getBearerToken(req);
  if (!token) throw new Error('Unauthorized');

  const supabase = getServerSupabase();
  const { data: userData, error: userError } = await supabase.auth.getUser(token);
  if (userError || !userData?.user) throw new Error('Unauthorized');

  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('id, email, full_name, locale, is_member, is_admin, is_superadmin, module_permissions')
    .eq('id', userData.user.id)
    .maybeSingle();
  if (profileError) throw profileError;
  if (!profile) throw new Error('Forbidden');

  return { user: userData.user, profile: profile as Profile };
}

export function hasModulePermission(profile: Profile, moduleKey: string, access: ModuleAccess): boolean {
  if (profile.is_superadmin) return true;
  if (!profile.is_admin) return false;
  const granted = profile.module_permissions?.[moduleKey];
  if (access === 'view') return granted === 'view' || granted === 'edit';
  return granted === 'edit';
}

export async function requireModulePermission(req: Request, moduleKey: string, access: ModuleAccess): Promise<AuthContext> {
  const ctx = await requireUser(req);
  if (!hasModulePermission(ctx.profile, moduleKey, access)) throw new Error('Forbidden');
  return ctx;
}

/** 401 / 403 pro chyby z guardů, jinak null (nechte route vrátit 500). */
export function authErrorStatus(error: unknown): 401 | 403 | null {
  const message = error instanceof Error ? error.message : '';
  if (message === 'Unauthorized') return 401;
  if (message === 'Forbidden') return 403;
  return null;
}
