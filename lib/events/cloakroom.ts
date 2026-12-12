import { randomBytes } from 'node:crypto';
import { getServerSupabase } from '@/lib/supabase-server';

export const CLOAKROOM_STATUSES = ['issued', 'stored', 'returned', 'cancelled'] as const;
export type CloakroomStatus = (typeof CLOAKROOM_STATUSES)[number];
export type CloakroomTicket = {
  id: string;
  event_id: string;
  ticket_number: number;
  token: string;
  holder_name: string | null;
  status: CloakroomStatus;
  created_at: string;
  checked_in_at: string | null;
  returned_at: string | null;
};

/** Prefix obsahu QR kódu – šatnář ho naskenuje (čtečka/telefon) do pole v adminu. */
export const CLOAKROOM_QR_PREFIX = 'PUPEN-SATNA:';
const TOKEN_RE = /^[A-Za-z0-9_-]{20,64}$/;

export const isCloakroomToken = (v: unknown): v is string => typeof v === 'string' && TOKEN_RE.test(v);

/** Z naskenovaného textu (prefix, URL s ?token= nebo holý token) vytáhne token; jinak null. */
export function parseCloakroomScan(raw: unknown): string | null {
  const s = String(raw ?? '').trim();
  if (!s) return null;
  const noPrefix = s.startsWith(CLOAKROOM_QR_PREFIX) ? s.slice(CLOAKROOM_QR_PREFIX.length) : s;
  const fromUrl = noPrefix.match(/[?&]token=([A-Za-z0-9_-]{20,64})/);
  const t = fromUrl ? fromUrl[1] : noPrefix;
  return isCloakroomToken(t) ? t : null;
}

export async function isCloakroomEnabled(eventId: string) {
  const r = await getServerSupabase().from('events').select('cloakroom_enabled').eq('id', eventId).maybeSingle();
  return !r.error && !!(r.data as { cloakroom_enabled?: boolean } | null)?.cloakroom_enabled;
}

/** Vydá další volné číslo šatny pro akci (při souběhu zkusí znovu). */
export async function issueCloakroomTicket(eventId: string, holderName: string | null): Promise<CloakroomTicket> {
  const sb = getServerSupabase();
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const last = await sb
      .from('event_cloakroom_tickets')
      .select('ticket_number')
      .eq('event_id', eventId)
      .order('ticket_number', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (last.error) throw last.error;
    const next = Number((last.data as { ticket_number?: number } | null)?.ticket_number || 0) + 1;
    const ins = await sb
      .from('event_cloakroom_tickets')
      .insert({ event_id: eventId, ticket_number: next, token: randomBytes(18).toString('base64url'), holder_name: holderName })
      .select('*')
      .single();
    if (!ins.error) return ins.data as CloakroomTicket;
    if ((ins.error as { code?: string }).code !== '23505') throw ins.error;
  }
  throw new Error('CLOAKROOM_BUSY');
}

export async function getCloakroomTicketByToken(token: string) {
  if (!isCloakroomToken(token)) return null;
  const r = await getServerSupabase().from('event_cloakroom_tickets').select('*').eq('token', token).maybeSingle();
  if (r.error) throw r.error;
  return (r.data as CloakroomTicket | null) || null;
}

/** Přechod stavu z adminu: stored = věc přijata, returned = vydána, issued = vráceno do výchozího stavu. */
export function cloakroomStatusPatch(status: CloakroomStatus, adminEmail: string | null) {
  const now = new Date().toISOString();
  const patch: Record<string, unknown> = { status, handled_by_email: adminEmail };
  if (status === 'stored') Object.assign(patch, { checked_in_at: now, returned_at: null });
  if (status === 'returned') patch.returned_at = now;
  if (status === 'issued') Object.assign(patch, { checked_in_at: null, returned_at: null });
  return patch;
}
