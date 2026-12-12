import { getServerSupabase } from '@/lib/supabase-server';
import { buildCsv } from '@/lib/csv';
import { logSystemAudit } from '@/lib/audit/audit-log';
import { getSecuritySettings, updateSecuritySettings } from '@/lib/security/site-settings';

export const AUDIT_RETENTION_DAYS = 90;
const MAX_ROWS = 50_000;
const PAGE = 1000;

const COLUMNS = ['id', 'created_at', 'actor_type', 'actor_user_id', 'actor_email', 'action', 'entity_type', 'entity_id', 'old_value', 'new_value', 'details', 'ip', 'user_agent'] as const;

/**
 * 90denní retence audit logu: záznamy starší 90 dní se nejdřív odešlou jako JSON + CSV
 * na nastavené adresy a teprve po úspěšném odeslání se smažou. Bez adres nebo při chybě se nic nemaže.
 */
export async function runAuditRetention() {
  const sb = getServerSupabase();
  const settings = await getSecuritySettings(true);
  const cutoff = new Date(Date.now() - AUDIT_RETENTION_DAYS * 86_400_000).toISOString();

  const rows: Record<string, unknown>[] = [];
  for (let from = 0; from < MAX_ROWS; from += PAGE) {
    const res = await sb.from('audit_logs').select(COLUMNS.join(',')).lt('created_at', cutoff).order('created_at', { ascending: true }).range(from, from + PAGE - 1);
    if (res.error) throw res.error;
    const chunk = (res.data || []) as unknown as Record<string, unknown>[];
    rows.push(...chunk);
    if (chunk.length < PAGE) break;
  }
  const finish = async (error: string | null) => {
    await updateSecuritySettings({ audit_retention_last_run_at: new Date().toISOString(), audit_retention_last_error: error }, 'cron').catch(() => null);
  };
  if (!rows.length) {
    await finish(null);
    return { candidates: 0, deleted: 0, sent: false };
  }
  if (!settings.audit_backup_emails.length) {
    await finish('NO_BACKUP_EMAILS');
    await logSystemAudit({ actorType: 'cron', action: 'AUDIT_RETENTION_SKIPPED', entityType: 'audit_logs', details: { reason: 'NO_BACKUP_EMAILS', candidates: rows.length } });
    return { candidates: rows.length, deleted: 0, sent: false, skipped: 'NO_BACKUP_EMAILS' };
  }

  const day = new Date().toISOString().slice(0, 10);
  const json = JSON.stringify({ generated_at: new Date().toISOString(), cutoff, count: rows.length, rows }, null, 2);
  const csv = buildCsv([[...COLUMNS], ...rows.map((r) => COLUMNS.map((c) => r[c] as never))]);

  try {
    const { getMailerWithSettings, getSenderFromSettings } = await import('@/lib/email/mailer');
    const transporter = await getMailerWithSettings();
    const from = await getSenderFromSettings('security');
    await transporter.sendMail({
      from,
      to: settings.audit_backup_emails.join(', '),
      subject: `Pupen – záloha audit logu před smazáním (${rows.length} záznamů, ${day})`,
      text: `V příloze je záloha ${rows.length} záznamů audit logu starších než ${AUDIT_RETENTION_DAYS} dní (do ${cutoff}). Po odeslání byly záznamy z databáze odstraněny.`,
      attachments: [
        { filename: `audit-backup-${day}.json`, content: json, contentType: 'application/json' },
        { filename: `audit-backup-${day}.csv`, content: csv, contentType: 'text/csv; charset=utf-8' },
      ],
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message.slice(0, 300) : 'SEND_FAILED';
    await finish(`SEND_FAILED: ${msg}`);
    await logSystemAudit({ actorType: 'cron', action: 'AUDIT_RETENTION_SEND_FAILED', entityType: 'audit_logs', details: { candidates: rows.length, error: msg } });
    return { candidates: rows.length, deleted: 0, sent: false, error: 'SEND_FAILED' };
  }

  let deleted = 0;
  const ids = rows.map((r) => String(r.id));
  for (let i = 0; i < ids.length; i += 500) {
    const del = await sb.from('audit_logs').delete().in('id', ids.slice(i, i + 500)).select('id');
    if (del.error) {
      await finish(`DELETE_FAILED: ${del.error.message}`);
      throw del.error;
    }
    deleted += del.data?.length || 0;
  }
  await finish(null);
  await logSystemAudit({ actorType: 'cron', action: 'AUDIT_RETENTION_DONE', entityType: 'audit_logs', details: { deleted, recipients: settings.audit_backup_emails.length } });
  return { candidates: rows.length, deleted, sent: true };
}
