import { NextResponse } from 'next/server';
import { requireAdmin, hasModulePermission } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';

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
    const supabase = getServerSupabase();
    const { profile } = await requireAdmin(req);
    const canEdit = hasModulePermission(profile, 'logs', 'edit');
    if (!canEdit) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

    const { error } = await supabase
      .from('error_logs')
      .delete()
      .neq('id', '00000000-0000-0000-0000-000000000000');

    if (error) throw error;
    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    const message = getErrorMessage(error);
    const status = message === 'Unauthorized' ? 401 : message === 'Forbidden' ? 403 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
