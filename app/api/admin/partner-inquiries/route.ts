import { NextResponse } from 'next/server';
import { requireModulePermission } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { writeAdminAudit } from '@/lib/admin-audit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const STATUSES = ['new', 'in_progress', 'done', 'spam'] as const;

function fail(error: unknown) {
  const m = error instanceof Error ? error.message : 'Error';
  return NextResponse.json({ ok: false, error: m }, { status: m === 'Unauthorized' ? 401 : m === 'Forbidden' ? 403 : 500 });
}

/** GET – poptávky spolupráce od partnerů (nejnovější první). */
export async function GET(req: Request) {
  try {
    await requireModulePermission(req, 'partners', 'view');
    const res = await getServerSupabase()
      .from('partner_inquiries')
      .select('id, created_at, name, email, organization, phone, message, lang, status, handled_by, handled_at')
      .order('created_at', { ascending: false })
      .limit(200);
    if (res.error) throw res.error;
    return NextResponse.json({ ok: true, items: res.data || [] });
  } catch (e) {
    return fail(e);
  }
}

/** PATCH { id, status } – změna stavu poptávky. */
export async function PATCH(req: Request) {
  try {
    const { user } = await requireModulePermission(req, 'partners', 'edit');
    const body = (await req.json().catch(() => ({}))) as { id?: string; status?: string };
    const status = STATUSES.find((s) => s === body.status);
    if (!body.id || !/^[0-9a-f-]{36}$/i.test(body.id) || !status) return NextResponse.json({ ok: false, error: 'BAD_INPUT' }, { status: 400 });
    const res = await getServerSupabase()
      .from('partner_inquiries')
      .update({ status, handled_by: user.email || null, handled_at: new Date().toISOString() })
      .eq('id', body.id);
    if (res.error) throw res.error;
    await writeAdminAudit({ adminEmail: user.email, action: 'PARTNER_INQUIRY_STATUS', targetId: body.id, details: { entity_type: 'partner_inquiry', status } }).catch(() => {});
    return NextResponse.json({ ok: true });
  } catch (e) {
    return fail(e);
  }
}
