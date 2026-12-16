import { timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, jsonError, logSystemAction } from '@/lib/auth';
import { isMailerConfigured, sendMail } from '@/lib/mailer';
import { SECURITY_RETENTION_DAYS } from '@/lib/security-events';
import { AUDIT_RETENTION_DAYS } from '@/lib/site-settings';
import { loadAdminSiteSettings } from '@/lib/site-settings-server';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const BATCH = 5000;
const COLUMNS = ['id', 'created_at', 'actor_type', 'actor_id', 'actor_email', 'action', 'target_type', 'target_id', 'old_value', 'new_value', 'details'] as const;

function authorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const header = req.headers.get('authorization') || '';
  const token = header.match(/^Bearer\s+(.+)$/i)?.[1]?.trim() || '';
  const a = Buffer.from(token);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  const text = typeof value === 'object' ? JSON.stringify(value) : String(value);
  // Ochrana proti CSV/formula injection v tabulkových editorech.
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

function toCsv(rows: Record<string, unknown>[]): string {
  const lines = [COLUMNS.join(',')];
  for (const row of rows) lines.push(COLUMNS.map((c) => csvCell(row[c])).join(','));
  return lines.join('\r\n');
}

/**
 * Retence audit logu (ADM-008): záznamy starší než 90 dní se smažou. Když je v adminu zapnutý export,
 * odejdou před smazáním jako JSON a CSV na nastavené adresy; pokud odeslání selže, nic se nemaže.
 * Spouští plánovač (cron) s hlavičkou `Authorization: Bearer $CRON_SECRET`, např. jednou denně.
 */
export async function POST(req: Request) {
  if (!authorized(req)) return jsonError('unauthorized', 401);

  try {
    const supabase = getServerSupabase();
    const cutoff = new Date(Date.now() - AUDIT_RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString();
    // SEC-028: bezpečnostní události (jen HMAC otisky) se drží SECURITY_RETENTION_DAYS.
    await supabase.from('security_events').delete().lt('created_at', new Date(Date.now() - SECURITY_RETENTION_DAYS * 86_400_000).toISOString());

    const { data, error } = await supabase
      .from('admin_audit_logs')
      .select(COLUMNS.join(', '))
      .lt('created_at', cutoff)
      .order('created_at', { ascending: true })
      .limit(BATCH);
    if (error) throw error;
    const rows = (data ?? []) as unknown as Record<string, unknown>[];
    if (!rows.length) return NextResponse.json({ purged: 0, exported: false }, { headers: NO_STORE_HEADERS });

    const settings = await loadAdminSiteSettings();
    const exportCfg = settings.audit_export;
    let exported = false;

    if (exportCfg.enabled && exportCfg.recipients.length) {
      if (!isMailerConfigured()) {
        console.error('[audit-retention] Export je zapnutý, ale SMTP není nakonfigurované. Mazání se odkládá.');
        return jsonError('mailer_not_configured', 503);
      }
      const stamp = new Date().toISOString().slice(0, 10);
      const from = String(rows[0].created_at).slice(0, 10);
      const to = String(rows[rows.length - 1].created_at).slice(0, 10);
      await sendMail({
        to: exportCfg.recipients,
        subject: `Pupen: export audit logu ${from} až ${to}`,
        text:
          `Dobrý den,\n\nv příloze je export ${rows.length} záznamů audit logu administrace (${from} až ${to}) ` +
          `ve formátech JSON a CSV. Záznamy jsou starší než ${AUDIT_RETENTION_DAYS} dní a po odeslání tohoto e-mailu ` +
          `se z databáze smažou.\n\nAutomatická zpráva webu pupen.org`,
        attachments: [
          { filename: `audit-log-${stamp}.json`, content: JSON.stringify(rows, null, 2), contentType: 'application/json' },
          { filename: `audit-log-${stamp}.csv`, content: `﻿${toCsv(rows)}`, contentType: 'text/csv; charset=utf-8' },
        ],
      });
      exported = true;
      await logSystemAction({
        action: 'audit.retention_exported',
        targetType: 'admin_audit_logs',
        details: { count: rows.length, from, to, recipients: exportCfg.recipients.length },
      });
    }

    const ids = rows.map((r) => String(r.id));
    for (let i = 0; i < ids.length; i += 500) {
      const { error: deleteError } = await supabase.from('admin_audit_logs').delete().in('id', ids.slice(i, i + 500));
      if (deleteError) throw deleteError;
    }

    await logSystemAction({
      action: 'audit.retention_purged',
      targetType: 'admin_audit_logs',
      details: { count: ids.length, cutoff, exported },
    });

    return NextResponse.json({ purged: ids.length, exported, more: rows.length === BATCH }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    console.error('[audit-retention]', error instanceof Error ? error.message : error);
    return jsonError('server_error', 500);
  }
}
