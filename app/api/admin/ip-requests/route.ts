import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, requireModulePermission } from '@/lib/auth';
import { IP_REQUEST_COLUMNS, type IpAccessRequest } from '@/lib/ip-requests-server';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Čekající žádosti o přístup a posledních 10 vyřízených (oprávnění settings/view). */
export async function GET(req: Request) {
  try {
    await requireModulePermission(req, 'settings', 'view');
    const supabase = getServerSupabase();
    const [pending, history] = await Promise.all([
      supabase.from('ip_access_requests').select(IP_REQUEST_COLUMNS).eq('status', 'pending').order('created_at', { ascending: false }).limit(100),
      supabase.from('ip_access_requests').select(IP_REQUEST_COLUMNS).neq('status', 'pending').order('resolved_at', { ascending: false, nullsFirst: false }).limit(10),
    ]);
    if (pending.error) throw pending.error;
    if (history.error) throw history.error;
    return NextResponse.json(
      { pending: (pending.data ?? []) as IpAccessRequest[], history: (history.data ?? []) as IpAccessRequest[] },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    return authErrorResponse(error, 'admin/ip-requests');
  }
}
