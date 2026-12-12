import crypto from 'node:crypto';

type SupabaseLike = { from: (table: string) => any };

export type ScanResult =
  | 'checked_in'
  | 'already_checked_in'
  | 'unchecked'
  | 'invalid'
  | 'invalid_signature'
  | 'wrong_event'
  | 'cancelled'
  | 'expired'
  | 'awaiting_payment'
  | 'waitlist'
  | 'rate_limited'
  | 'transferred'
  | 'offline_checked_in';

export function hashTicketToken(token: string) {
  return token ? crypto.createHash('sha256').update(`pupen-scan:${token}`).digest('hex').slice(0, 32) : null;
}

/** Kolikrát už byla stejná vstupenka v posledních N minutách naskenována (pro detekci opakovaného použití). */
export async function countRecentScans(supabase: SupabaseLike, tokenHash: string | null, minutes = 10) {
  if (!tokenHash) return 0;
  try {
    const since = new Date(Date.now() - minutes * 60_000).toISOString();
    const res = await supabase
      .from('ticket_scan_attempts')
      .select('id', { count: 'exact', head: true })
      .eq('token_hash', tokenHash)
      .gte('created_at', since);
    return res.error ? 0 : Number(res.count || 0);
  } catch {
    return 0;
  }
}

/** Zápis pokusu o odbavení (best-effort: chybějící tabulka nesmí zablokovat vstup na akci). */
export async function recordScanAttempt(
  supabase: SupabaseLike,
  row: {
    eventId?: string | null;
    rsvpId?: string | null;
    tokenHash?: string | null;
    result: ScanResult;
    signature?: string | null;
    scannedBy?: string | null;
    source?: string | null;
    ip?: string | null;
    userAgent?: string | null;
    suspicious?: boolean;
    details?: Record<string, unknown>;
  },
) {
  try {
    const uuid = (v?: string | null) => (v && /^[0-9a-f-]{36}$/i.test(v) ? v : null);
    await supabase.from('ticket_scan_attempts').insert([
      {
        event_id: uuid(row.eventId),
        rsvp_id: uuid(row.rsvpId),
        token_hash: row.tokenHash || null,
        result: row.result,
        signature: row.signature || null,
        scanned_by_email: row.scannedBy || null,
        source: row.source ? String(row.source).slice(0, 40) : null,
        ip: row.ip || null,
        user_agent: row.userAgent ? String(row.userAgent).slice(0, 300) : null,
        suspicious: row.suspicious === true,
        details: row.details || {},
      },
    ]);
  } catch {}
}
