import { getModuleVisibility } from '@/lib/members-server';
import { hasModulePermission } from '@/lib/rbac';
import type { AuthContext } from '@/lib/auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { PROJECTION_TOKEN_RE, SESSION_COLUMNS, projectionIsLive, type VotingSession } from '@/lib/voting';

/** Výsledek ověření tokenu projekce. `hidden` = token platí, ale modul voting je skrytý (CUST-001). */
export type ProjectionLookup = { state: 'ok'; session: VotingSession } | { state: 'hidden' } | { state: 'not_found' };

/**
 * Schůze podle tajného tokenu projekce. Projekce nemá přihlášeného uživatele (sdílená karta, projektor), proto platí
 * u každé viditelnosti modulu kromě `hidden` (tj. i `members` a `admin_only`); rozhoduje jen tajný token.
 *
 * - `not_found`: neplatný token, archivovaná schůze nebo uzavřená déle než 24 h.
 * - `hidden`: modul voting je skrytý. Přihlášený správce s oprávněním `voting`/`view` (parametr `viewer`) ale
 *   projekci vidí jako náhled.
 *
 * Skrytý modul se prozradí až po nalezení platného tokenu, takže hádáním tokenů se nic nezjistí.
 * Chyby DB vyhazuje dál (volající je převede na prázdný/chybový stav).
 */
export async function lookupProjection(token: string, viewer?: AuthContext | null): Promise<ProjectionLookup> {
  if (!PROJECTION_TOKEN_RE.test(token)) return { state: 'not_found' };
  const { data, error } = await getServerSupabase().from('voting_sessions').select(SESSION_COLUMNS).eq('projection_token', token).maybeSingle();
  if (error) throw error;
  const session = (data as VotingSession | null) ?? null;
  if (!session || !projectionIsLive(session)) return { state: 'not_found' };
  if ((await getModuleVisibility('voting')) === 'hidden' && !(viewer && viewer.profile.is_active && hasModulePermission(viewer.profile, 'voting', 'view'))) {
    return { state: 'hidden' };
  }
  return { state: 'ok', session };
}
