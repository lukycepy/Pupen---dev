import { NextResponse } from 'next/server';
import { requireSuperadmin } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { readOnlyGuardResponse } from '@/lib/security/read-only';
import { writeAdminAudit } from '@/lib/admin-audit';
import { badRequest, isUuid, routeError } from '@/lib/http/route-error';
import { getMailerWithSettingsOrQueueTransporter, getSenderFromSettings } from '@/lib/email/mailer';
import { sendMailWithQueueFallback } from '@/lib/email/queue';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const COLUMNS = 'id, ip_address, requester_name, requester_email, reason, status, reviewed_by, reviewed_at, review_note, created_at';

/** GET – čekající žádosti a posledních 10 vyřízených. Jen superadmin. */
export async function GET(req: Request) {
  try {
    await requireSuperadmin(req);
    const sb = getServerSupabase();
    const [pending, history] = await Promise.all([
      sb.from('ip_whitelist_requests').select(COLUMNS, { count: 'exact' }).eq('status', 'pending').order('created_at', { ascending: false }).limit(100),
      sb.from('ip_whitelist_requests').select(COLUMNS).neq('status', 'pending').order('reviewed_at', { ascending: false }).limit(10),
    ]);
    if (pending.error) throw pending.error;
    if (history.error) throw history.error;
    return NextResponse.json({ ok: true, pending: pending.data || [], pendingCount: pending.count || 0, history: history.data || [] });
  } catch (e) {
    return routeError(e);
  }
}

async function sendApprovalMail(to: string, ip: string) {
  try {
    const transporter = await getMailerWithSettingsOrQueueTransporter();
    const from = await getSenderFromSettings();
    const r = await sendMailWithQueueFallback({
      transporter,
      supabase: getServerSupabase(),
      meta: { kind: 'notification' },
      message: {
        from,
        to,
        subject: 'Vaše IP adresa byla povolena / Your IP address has been allowed',
        html: `<p>Vaše IP adresa <strong>${ip}</strong> byla povolena. Přístup začne fungovat do půl minuty.</p><p>Your IP address <strong>${ip}</strong> has been allowed. Access will work within half a minute.</p>`,
      },
    });
    return r.ok ? 'sent' : r.queued ? 'queued' : 'failed';
  } catch {
    return 'failed';
  }
}

/** POST { id, action: 'approve' | 'reject', note? } */
export async function POST(req: Request) {
  const blocked = await readOnlyGuardResponse(req);
  if (blocked) return blocked;
  try {
    const { user } = await requireSuperadmin(req);
    const body = (await req.json().catch(() => ({}))) as { id?: unknown; action?: unknown; note?: unknown };
    if (!isUuid(body.id) || (body.action !== 'approve' && body.action !== 'reject')) return badRequest('INVALID_INPUT');
    const reviewer = user.email || user.id;
    const sb = getServerSupabase();

    if (body.action === 'approve') {
      const res = await sb.rpc('approve_ip_whitelist_request', { p_id: body.id, p_reviewer: reviewer });
      if (res.error) {
        if (res.error.message.includes('LIST_FULL')) return badRequest('LIST_FULL');
        throw res.error;
      }
      const row = (Array.isArray(res.data) ? res.data[0] : res.data) as { ip_address: string; requester_email: string | null } | null;
      if (!row) return badRequest('NOT_PENDING');
      (globalThis as any).__PUPEN_IP_WL_CACHE__ = null;
      await writeAdminAudit({ adminEmail: user.email, action: 'IP_WHITELIST_REQUEST_APPROVE', targetId: body.id, details: { ip: row.ip_address } });
      const mail = row.requester_email ? await sendApprovalMail(row.requester_email, row.ip_address) : 'none';
      return NextResponse.json({ ok: true, mail });
    }

    const note = String(body.note ?? '').trim().slice(0, 300) || null;
    const res = await sb
      .from('ip_whitelist_requests')
      .update({ status: 'rejected', reviewed_by: reviewer, reviewed_at: new Date().toISOString(), review_note: note })
      .eq('id', body.id)
      .eq('status', 'pending')
      .select('ip_address')
      .maybeSingle();
    if (res.error) throw res.error;
    if (!res.data) return badRequest('NOT_PENDING');
    await writeAdminAudit({ adminEmail: user.email, action: 'IP_WHITELIST_REQUEST_REJECT', targetId: body.id, details: { ip: (res.data as { ip_address: string }).ip_address, note } });
    return NextResponse.json({ ok: true, mail: 'none' });
  } catch (e) {
    return routeError(e);
  }
}
