import { NextResponse } from 'next/server';
import { requireAdmin, hasModulePermission } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { LOGS_BACKUP_EMAIL, LogsPurgeBackupError, buildAdminPurgeActor, purgeLogsWithBackup } from '@/lib/logs/purge-backup';

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'Error';
}

export async function GET(req: Request) {
  try {
    const supabase = getServerSupabase();
    const { profile } = await requireAdmin(req);
    const canView = hasModulePermission(profile, 'logs', 'view');
    if (!canView) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    const { data, error } = await supabase
      .from('error_logs')
      .select('*, profiles(email)')
      .order('created_at', { ascending: false })
      .limit(100);

    if (error) throw error;
    return NextResponse.json({ logs: data });
  } catch (error: unknown) {
    const message = getErrorMessage(error);
    const status = message === 'Unauthorized' ? 401 : message === 'Forbidden' ? 403 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}

export async function DELETE(req: Request) {
  try {
    const { user, profile } = await requireAdmin(req);
    const canEdit = hasModulePermission(profile, 'logs', 'edit');
    if (!canEdit) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

    // Smazání všech error_logs – nejdřív záloha na tech@pupen.org; bez odeslané zálohy se nic nesmaže.
    const actor = await buildAdminPurgeActor(req, user);
    try {
      const result = await purgeLogsWithBackup(
        { table: 'error_logs', retentionDays: null, cutoffIso: new Date(Date.now() + 1000).toISOString() },
        actor,
      );
      return NextResponse.json({ success: true, deletedCount: result.deleted, backup: result.backup, backupTo: LOGS_BACKUP_EMAIL });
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
