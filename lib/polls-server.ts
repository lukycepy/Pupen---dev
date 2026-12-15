import { createHmac, randomBytes } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getServerSupabase } from '@/lib/supabase-server';
import { POLL_COLUMNS, POLL_OPTION_COLUMNS, type Poll, type PollOption, type PollTally } from '@/lib/polls';

/** Tajemství pro HMAC klíče hlasujících (žádné ID účtu ani token zařízení se do DB neukládá v čitelné podobě). */
export function pollSecret(): string | null {
  const s = process.env.POLLS_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY;
  return s && s.length >= 16 ? s : null;
}

export function isPollsConfigured(): boolean {
  return pollSecret() !== null;
}

export function voterKey(pollId: string, kind: 'account' | 'device', subject: string): string {
  const secret = pollSecret();
  if (!secret) throw new Error('polls_not_configured');
  return createHmac('sha256', secret).update(`${kind}:${pollId}:${subject}`).digest('hex');
}

export function newDeviceToken(): string {
  return randomBytes(32).toString('hex');
}

/** Anketa podle slugu přes RLS (klient čtenáře), nebo null. */
export async function readPollBySlug(client: SupabaseClient, slug: string): Promise<(Poll & { options: PollOption[] }) | null> {
  const { data, error } = await client.from('polls').select(POLL_COLUMNS).eq('slug', slug).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const { data: options, error: oError } = await client.from('poll_options').select(POLL_OPTION_COLUMNS).eq('poll_id', data.id).order('position');
  if (oError) throw oError;
  return { ...(data as Poll), options: (options ?? []) as PollOption[] };
}

/** Součty hlasů (service role; volat až po rozhodnutí, že je volající smí vidět). */
export async function pollTally(pollId: string): Promise<PollTally> {
  const { data, error } = await getServerSupabase().rpc('poll_tally', { p_poll_id: pollId });
  if (error) throw error;
  const raw = (data ?? {}) as { voters?: number; options?: Record<string, number> };
  return { voters: Number(raw.voters ?? 0), options: raw.options ?? {} };
}

export async function hasVoted(pollId: string, key: string): Promise<boolean> {
  const { data, error } = await getServerSupabase().from('poll_voters').select('poll_id').eq('poll_id', pollId).eq('voter_key', key).maybeSingle();
  if (error) throw error;
  return !!data;
}
