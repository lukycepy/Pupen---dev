import { NextResponse } from 'next/server';
import { requireAdmin, hasModulePermission } from '@/lib/server-auth';
import {
  LOGS_BACKUP_EMAIL,
  LogsPurgeBackupError,
  buildAdminPurgeActor,
  countLogsForPurge,
  purgeLogsWithBackup,
  type LogsPurgeSpec,
} from '@/lib/logs/purge-backup';

const EXCLUDED_ACTIONS = [
  'PROMO_RULES',
  'TICKET_EMAIL_BLACKLIST',
  'TICKET_SECURITY_CONFIG',
  'DIGEST_CONFIG',
  'DIGEST_SCHEDULED',
  'REFUND_POLICY',
  'BOARD_DIRECTORY',
  'PROJECT',
  'DM',
  'POLL_VOTE',
  'USER_EMAIL_PREFS',
];

interface PurgeLogsBody {
  source?: unknown;
  olderThanDays?: unknown;
  dryRun?: unknown;
  level?: unknown;
  category?: unknown;
}

function toRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'Error';
}

function buildSpec(source: string, olderThanDays: number, cutoffIso: string, body: PurgeLogsBody): LogsPurgeSpec | null {
  if (source === 'admin') {
    return { table: 'admin_logs', retentionDays: olderThanDays, cutoffIso, notIn: { column: 'action', values: EXCLUDED_ACTIONS } };
  }
  if (source === 'error') {
    return { table: 'error_logs', retentionDays: olderThanDays, cutoffIso };
  }
  if (source === 'server') {
    const level = String(body.level || '').trim();
    const category = String(body.category || '').trim();
    return { table: 'server_logs', retentionDays: olderThanDays, cutoffIso, eq: { level, category } };
  }
  return null;
}

export async function POST(req: Request) {
  try {
    const { user, profile } = await requireAdmin(req);

    const body = toRecord(await req.json().catch(() => ({}))) as PurgeLogsBody;
    const source = String(body.source || 'admin');
    const dryRun = body.dryRun !== false;

    const olderThanDays = Math.max(7, Math.min(3650, Number(body.olderThanDays || 90) || 90));
    const cutoffIso = new Date(Date.now() - olderThanDays * 24 * 60 * 60 * 1000).toISOString();

    const canEdit = hasModulePermission(profile, 'logs', 'edit');
    if (!canEdit) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

    const spec = buildSpec(source, olderThanDays, cutoffIso, body);
    if (!spec) return NextResponse.json({ error: 'Invalid source' }, { status: 400 });

    if (dryRun) {
      const wouldDelete = await countLogsForPurge(spec);
      return NextResponse.json({ ok: true, dryRun: true, source, olderThanDays, cutoff: cutoffIso, wouldDelete, backupTo: LOGS_BACKUP_EMAIL });
    }

    // Záloha na tech@pupen.org → teprve po úspěšném odeslání smazání → audit v admin_logs.
    const actor = await buildAdminPurgeActor(req, user);
    try {
      const result = await purgeLogsWithBackup(spec, actor);
      return NextResponse.json({
        ok: true,
        dryRun: false,
        source,
        olderThanDays,
        cutoff: cutoffIso,
        deletedCount: result.deleted,
        backup: result.backup,
        backupTo: LOGS_BACKUP_EMAIL,
        purgedBy: result.actorLabel,
      });
    } catch (error: unknown) {
      if (error instanceof LogsPurgeBackupError) {
        return NextResponse.json({ error: error.message, code: error.code, deletedCount: 0 }, { status: error.code === 'BACKUP_SEND_FAILED' ? 502 : 422 });
      }
      throw error;
    }
  } catch (error: unknown) {
    const message = getErrorMessage(error);
    const status = message === 'Unauthorized' ? 401 : message === 'Forbidden' ? 403 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
