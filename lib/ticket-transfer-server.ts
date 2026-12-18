import { createHash, randomBytes } from 'node:crypto';
import { getServerSupabase } from '@/lib/supabase-server';

export const TRANSFER_TTL_MS = 48 * 3_600_000;
export const TRANSFER_CODE_RE = /^[A-Za-z0-9_-]{32,64}$/;
export const hashCode = (code: string) => createHash('sha256').update(code).digest('hex');

/** Nový jednorázový kód; dosud nevyřízené převody stejné vstupenky se zruší. Vrací kód (v DB je jen otisk). */
export async function createTransfer(registrationId: string): Promise<{ code: string; expiresAt: string }> {
  const db = getServerSupabase();
  await db.from('ticket_transfers').update({ status: 'cancelled' }).eq('registration_id', registrationId).eq('status', 'pending');
  const code = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + TRANSFER_TTL_MS).toISOString();
  const { error } = await db.from('ticket_transfers').insert({ registration_id: registrationId, code_hash: hashCode(code), expires_at: expiresAt });
  if (error) throw error;
  return { code, expiresAt };
}

export async function cancelTransfers(registrationId: string): Promise<void> {
  await getServerSupabase().from('ticket_transfers').update({ status: 'cancelled' }).eq('registration_id', registrationId).eq('status', 'pending');
}

export async function pendingTransfer(registrationId: string): Promise<{ expiresAt: string } | null> {
  const { data } = await getServerSupabase().from('ticket_transfers').select('expires_at').eq('registration_id', registrationId).eq('status', 'pending').gt('expires_at', new Date().toISOString()).maybeSingle();
  return data ? { expiresAt: data.expires_at as string } : null;
}

/** Platný (nevyřízený, nevypršelý) převod podle kódu s údaji o akci. */
export async function findTransfer(code: string) {
  if (!TRANSFER_CODE_RE.test(code)) return null;
  const { data } = await getServerSupabase()
    .from('ticket_transfers')
    .select('id, registration_id, expires_at, registration:event_registrations(id, email, status, checked_in_at, ticket_token, event:events(id, title_cs, title_en, starts_at))')
    .eq('code_hash', hashCode(code))
    .eq('status', 'pending')
    .gt('expires_at', new Date().toISOString())
    .maybeSingle();
  return data as unknown as { id: string; registration_id: string; expires_at: string; registration: { id: string; email: string; status: string; checked_in_at: string | null; ticket_token: string; event: { id: string; title_cs: string; title_en: string; starts_at: string } } } | null;
}
