import { revalidatePublicContent } from '@/lib/public-cache';
import { debugLog } from '@/lib/debug-log';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';
import { getServerSupabase } from '@/lib/supabase-server';
import { ACCESS_TOKEN_COOKIE } from '@/lib/auth-cookie';
import { redactSensitive } from '@/lib/redact';
import { PROFILE_COLUMNS, hasModulePermission, toProfile, type ModuleAccess, type Profile, normalizePermissions } from '@/lib/rbac';

/**
 * Serverová autentizace a guardy (jen pro server: route handlery a serverové komponenty).
 *
 * - API: klient posílá access token v `Authorization: Bearer <token>`. U GET/HEAD se jako záloha
 *   přijme i cookie `pupen-at`. Zapisující metody cookie nepřijímají (ochrana proti CSRF).
 * - Serverové stránky: getSessionUser() čte cookie `pupen-at`.
 * - Guardy vyhazují Error('Unauthorized') / Error('Forbidden'), route je převede přes authErrorStatus()
 *   nebo authErrorResponse() na 401 / 403.
 *
 * Pravidlo (CLAUDE.md): každý admin endpoint volá requireModulePermission(req, '<module>', 'view' | 'edit').
 */

export type AuthContext = { user: User; profile: Profile; aal?: 'aal1' | 'aal2' };

class AuthFailure extends Error {
  constructor(message: 'Unauthorized' | 'Forbidden') {
    super(message);
    this.name = 'AuthFailure';
  }
}

function getBearerToken(req: Request): string | null {
  const header = req.headers.get('authorization') || '';
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim() || null;
}

function getCookieToken(req: Request): string | null {
  const raw = req.headers.get('cookie') || '';
  for (const part of raw.split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name === ACCESS_TOKEN_COOKIE) {
      const value = rest.join('=');
      try {
        return decodeURIComponent(value) || null;
      } catch {
        return null;
      }
    }
  }
  return null;
}

function isAuthApiRejection(error: unknown): boolean {
  const status = (error as { status?: number } | null)?.status;
  return status === 400 || status === 401 || status === 403 || status === 404;
}

/**
 * Ověří token u Supabase Auth a načte profil. Vrací null pro neplatný nebo vypršelý token.
 * Infrastrukturní chyby (chybějící env, nedostupná DB) vyhazuje dál.
 */
/** Úroveň ověření z JWT; token už ověřil auth.getUser(). */
function tokenAal(token: string): 'aal1' | 'aal2' {
  try {
    return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8')).aal === 'aal2' ? 'aal2' : 'aal1';
  } catch {
    return 'aal1';
  }
}

async function resolveToken(token: string): Promise<AuthContext | null> {
  const supabase = getServerSupabase();
  const { data, error } = await supabase.auth.getUser(token);
  if (error) {
    if (isAuthApiRejection(error)) return null;
    throw error;
  }
  if (!data?.user) return null;

  const { data: row, error: profileError } = await supabase
    .from('profiles')
    .select(PROFILE_COLUMNS)
    .eq('id', data.user.id)
    .maybeSingle();
  if (profileError) throw profileError;
  if (!row) return null;

  const profile = toProfile(row as Record<string, unknown>);
  // ADM-009/010: k přímým oprávněním se přičítají vlastní role a platné delegace (stejný výpočet jako v DB).
  // Trvalá oprávnění zůstávají zvlášť, aby se dočasná práva nedala natrvalo rozdávat dál.
  if (profile.role === 'admin' || profile.role === 'moderator') {
    const [own, effective] = await Promise.all([
      supabase.rpc('own_module_permissions', { p_user: profile.id }),
      supabase.rpc('effective_module_permissions', { p_user: profile.id }),
    ]);
    if (own.error || effective.error) console.error('[auth] rozšířená oprávnění:', (own.error ?? effective.error)?.message);
    else {
      profile.own_permissions = normalizePermissions(own.data);
      profile.module_permissions = normalizePermissions(effective.data);
    }
  }
  const aal = tokenAal(token);
  if (profile.role !== 'member' && aal !== 'aal2') {
    const { data: flag, error: flagError } = await supabase.from('site_settings').select('value').eq('key', 'auth.admin_2fa_required').maybeSingle();
    if (flagError) throw flagError;
    if (flag?.value === true) profile.mfa_pending = true;
  }
  return { user: data.user, profile, aal };
}

/**
 * Aktuální uživatel podle cookie (serverové komponenty). null = nepřihlášený nebo neplatný token.
 * Profil se vrací i pro deaktivovaný účet (`profile.is_active === false`), aby stránka mohla zobrazit vhodnou hlášku.
 */
export async function getSessionUser(): Promise<AuthContext | null> {
  const store = await cookies();
  const token = store.get(ACCESS_TOKEN_COOKIE)?.value;
  if (!token) return null;
  return resolveToken(token);
}

/** Přihlášený a aktivní uživatel, jinak Unauthorized (401) / Forbidden (403). */
export async function requireUser(req: Request): Promise<AuthContext> {
  const method = req.method.toUpperCase();
  const token = getBearerToken(req) || (method === 'GET' || method === 'HEAD' ? getCookieToken(req) : null);
  if (!token) throw new AuthFailure('Unauthorized');

  const ctx = await resolveToken(token);
  if (!ctx) throw new AuthFailure('Unauthorized');
  if (!ctx.profile.is_active) throw new AuthFailure('Forbidden');
  return ctx;
}

/**
 * Supabase klient s anon klíčem a JWT uživatele z požadavku: platí RLS a v SQL funkcích je auth.uid().
 * Volat až po requireUser() (stejný token už je ověřený). Používá ho např. odevzdání hlasu přes cast_vote().
 */
export function getUserScopedSupabase(req: Request): SupabaseClient {
  const method = req.method.toUpperCase();
  const token = getBearerToken(req) || (method === 'GET' || method === 'HEAD' ? getCookieToken(req) : null);
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!token || !url || !anon) throw new AuthFailure('Unauthorized');
  return createClient(url, anon, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
}

/**
 * superadmin projde vždy; admin a moderator jen s `module_permissions[moduleKey]` na požadované úrovni;
 * ostatní dostanou Forbidden.
 */
export async function requireModulePermission(req: Request, moduleKey: string, level: ModuleAccess = 'view'): Promise<AuthContext> {
  const ctx = await requireUser(req);
  void debugLog(req, moduleKey);
  if (!hasModulePermission(ctx.profile, moduleKey, level)) throw new AuthFailure('Forbidden');
  return ctx;
}

/** 401 / 403 pro chyby z guardů, jinak null (route vrátí 500). */
export function authErrorStatus(error: unknown): 401 | 403 | null {
  const message = error instanceof Error ? error.message : '';
  if (message === 'Unauthorized') return 401;
  if (message === 'Forbidden') return 403;
  return null;
}

export const NO_STORE_HEADERS = { 'Cache-Control': 'private, no-store, max-age=0' };

/** Jednotná JSON odpověď s kódem chyby (`{ error: '<code>' }`), který UI překládá přes slovník. */
export function jsonError(code: string, status: number) {
  return NextResponse.json({ error: code }, { status, headers: NO_STORE_HEADERS });
}

/** Převede chybu z guardu na 401/403, ostatní zaloguje a vrátí 500. */
export function authErrorResponse(error: unknown, context: string) {
  const status = authErrorStatus(error);
  if (status === 401) return jsonError('unauthorized', 401);
  if (status === 403) return jsonError('forbidden', 403);
  console.error(`[${context}]`, error instanceof Error ? error.message : error);
  return jsonError('server_error', 500);
}

type AuditEntry = {
  action: string;
  targetType?: string | null;
  targetId?: string | null;
  oldValue?: unknown;
  newValue?: unknown;
  details?: Record<string, unknown>;
};

async function insertAudit(row: Record<string, unknown>): Promise<boolean> {
  try {
    const { error } = await getServerSupabase().from('admin_audit_logs').insert(row);
    if (error) throw error;
    return true;
  } catch (error) {
    console.error('[audit] Zápis do admin_audit_logs selhal:', error instanceof Error ? error.message : error);
    return false;
  }
}

function auditPayload(entry: AuditEntry) {
  return {
    action: entry.action,
    target_type: entry.targetType ?? null,
    target_id: entry.targetId ?? null,
    old_value: entry.oldValue === undefined ? null : redactSensitive(entry.oldValue),
    new_value: entry.newValue === undefined ? null : redactSensitive(entry.newValue),
    details: redactSensitive(entry.details ?? {}),
  };
}

/** Zápis akce administrátora (změny rolí, oprávnění, nastavení). Hesla a tokeny se maskují. */
export async function logAdminAction(actor: AuthContext, entry: AuditEntry): Promise<boolean> {
  // Každý admin zápis se audituje, proto se tady zneplatní i cache veřejného obsahu (DEV-010).
  revalidatePublicContent();
  return insertAudit({
    actor_type: 'user',
    actor_id: actor.user.id,
    actor_email: actor.profile.email ?? actor.user.email ?? null,
    ...auditPayload(entry),
  });
}

/** Zápis systémové akce (cron, automatické promazání apod.). */
export async function logSystemAction(entry: AuditEntry): Promise<boolean> {
  return insertAudit({ actor_type: 'system', actor_id: null, actor_email: null, ...auditPayload(entry) });
}
