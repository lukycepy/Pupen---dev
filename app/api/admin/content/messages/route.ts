import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, requireModulePermission } from '@/lib/auth';
import { effectiveAccess } from '@/lib/rbac';
import { getServerSupabase } from '@/lib/supabase-server';
import { MESSAGE_COLUMNS } from './schema';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';


/** Doručené zprávy z kontaktního formuláře (WEB-026). Osobní údaje vidí jen správce modulu contact. */
export async function GET(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'contact', 'view');
    const { data, error } = await getServerSupabase()
      .from('contact_messages')
      .select(MESSAGE_COLUMNS)
      .gt('expires_at', new Date().toISOString())
      .order('created_at', { ascending: false })
      .limit(500);
    if (error) throw error;
    return NextResponse.json({ items: data ?? [], canEdit: effectiveAccess(ctx.profile, 'contact') === 'edit' }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/content/messages');
  }
}
