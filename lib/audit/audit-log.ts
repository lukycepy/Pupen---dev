import { getClientIp } from '@/lib/rate-limit';
import { sanitizeLogMessage, sanitizeLogValue } from '@/lib/logs/sanitize';
import { getServerSupabase } from '@/lib/supabase-server';

function isSchemaCacheMissingTable(e: any) {
  const msg = String(e?.message || '');
  return msg.includes('Could not find the table') && msg.includes('in the schema cache');
}

export type AuditEntity = {
  type: string;
  id?: string | null;
};

export async function writeAuditLog(input: {
  req?: Request | null;
  actorUserId?: string | null;
  actorEmail?: string | null;
  action: string;
  entity?: AuditEntity | null;
  before?: any;
  after?: any;
  details?: any;
}) {
  const action = sanitizeLogMessage(input.action).slice(0, 300);
  if (!action) return;

  const actor_user_id = input.actorUserId ? sanitizeLogMessage(input.actorUserId).slice(0, 200) : null;
  const actor_email = input.actorEmail ? sanitizeLogMessage(input.actorEmail).slice(0, 200) : null;

  const entity_type = input.entity?.type ? sanitizeLogMessage(input.entity.type).slice(0, 120) : null;
  const entity_id = input.entity?.id ? sanitizeLogMessage(input.entity.id).slice(0, 200) : null;

  const ip = input.req ? getClientIp(input.req) : null;
  const user_agent = input.req ? String(input.req.headers.get('user-agent') || '').slice(0, 300) || null : null;

  const details = sanitizeLogValue({
    ...(input.details == null ? {} : input.details),
    before: input.before == null ? null : input.before,
    after: input.after == null ? null : input.after,
  });

  try {
    const supabase = getServerSupabase();
    const res = await supabase.from('audit_logs').insert([
      {
        actor_user_id,
        actor_email,
        action,
        entity_type,
        entity_id,
        details,
        ip,
        user_agent,
      },
    ]);
    if (res.error) throw res.error;
  } catch (e: any) {
    if (!isSchemaCacheMissingTable(e)) {
      return;
    }
  }
}

export type AuditActorType = 'admin' | 'member' | 'system' | 'cron';

/** Klíče, které se do audit logu nikdy nezapisují (hesla, tokeny, kódy, kontakty ze schránky důvěry). */
const AUDIT_DROP_KEY_RE = /(pass(word)?|pwd|secret|token|otp|totp|recovery|backup_code|code_hash|secret_hash|content_enc|body_enc|signature|email_verification|authorization|cookie)/i;

function stripSensitive(value: unknown, depth = 0): unknown {
  if (value == null || depth > 6) return value ?? null;
  if (Array.isArray(value)) return value.slice(0, 200).map((v) => stripSensitive(v, depth + 1));
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (AUDIT_DROP_KEY_RE.test(k)) continue;
      out[k] = stripSensitive(v, depth + 1);
    }
    return out;
  }
  if (typeof value === 'string') return value.slice(0, 2000);
  return value;
}

/**
 * Jednotný zápis do audit logu pro admin, člena, systém i cron.
 * IP/UA se zapisují jen u admin/member akcí s `req`; citlivé klíče se zahazují.
 * Nikdy nevolat z anonymní schránky důvěry s údaji nahlašujícího.
 */
export async function logSystemAudit(input: {
  actorType: AuditActorType;
  action: string;
  entityType?: string | null;
  entityId?: string | null;
  oldValue?: unknown;
  newValue?: unknown;
  details?: unknown;
  actorUserId?: string | null;
  actorEmail?: string | null;
  req?: Request | null;
}) {
  const action = sanitizeLogMessage(input.action).slice(0, 300);
  if (!action) return;
  const withReq = input.req && (input.actorType === 'admin' || input.actorType === 'member');
  const uuidRe = /^[0-9a-f-]{36}$/i;
  try {
    const res = await getServerSupabase().from('audit_logs').insert([
      {
        actor_type: input.actorType,
        actor_user_id: input.actorUserId && uuidRe.test(input.actorUserId) ? input.actorUserId : null,
        actor_email: input.actorEmail ? sanitizeLogMessage(input.actorEmail).slice(0, 200) : null,
        action,
        entity_type: input.entityType ? sanitizeLogMessage(input.entityType).slice(0, 120) : null,
        entity_id: input.entityId ? sanitizeLogMessage(input.entityId).slice(0, 200) : null,
        old_value: input.oldValue === undefined ? null : sanitizeLogValue(stripSensitive(input.oldValue)),
        new_value: input.newValue === undefined ? null : sanitizeLogValue(stripSensitive(input.newValue)),
        details: sanitizeLogValue(stripSensitive(input.details ?? {})) ?? {},
        ip: withReq ? getClientIp(input.req!) || null : null,
        user_agent: withReq ? String(input.req!.headers.get('user-agent') || '').slice(0, 300) || null : null,
      },
    ]);
    if (res.error) throw res.error;
  } catch {
    // Audit nesmí shodit volající akci.
  }
}
