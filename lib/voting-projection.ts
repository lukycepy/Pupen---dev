import { getModuleVisibility } from '@/lib/members-server';
import { getServerSupabase } from '@/lib/supabase-server';
import { PROJECTION_TOKEN_RE, SESSION_COLUMNS, projectionIsLive, type VotingSession } from '@/lib/voting';

/**
 * Schůze podle tajného tokenu projekce. null = neplatný token, skrytý modul voting (CUST-001),
 * archivovaná schůze nebo uzavřená déle než 24 h (dočasný odkaz). Chyby DB vyhazuje dál.
 */
export async function loadProjectionSession(token: string): Promise<VotingSession | null> {
  if (!PROJECTION_TOKEN_RE.test(token)) return null;
  if ((await getModuleVisibility('voting')) === 'hidden') return null;
  const { data, error } = await getServerSupabase().from('voting_sessions').select(SESSION_COLUMNS).eq('projection_token', token).maybeSingle();
  if (error) throw error;
  const session = (data as VotingSession | null) ?? null;
  return session && projectionIsLive(session) ? session : null;
}
