import { readOnlyGuardResponse } from '@/lib/security/read-only';
import { NextResponse } from 'next/server';
import { getServerSupabase } from '@/lib/supabase-server';
import { requireAdmin } from '@/lib/server-auth';
import { getMailerWithSettings, getSenderFromSettings } from '@/lib/email/mailer';
import { renderEmailTemplateWithDbOverride } from '@/lib/email/render';
import { sendMailWithQueueFallback } from '@/lib/email/queue';

interface RefundUpdateBody {
  refundLogId?: unknown;
  status?: unknown;
  amount?: unknown;
  currency?: unknown;
  note?: unknown;
}

interface RefundRequesterDetails {
  requester?: {
    email?: string | null;
  } | null;
  eventTitle?: string | null;
  rsvpId?: string | null;
  eventId?: string | null;
}

interface RefundLogRow {
  id?: string | null;
  details?: RefundRequesterDetails | null;
  created_at?: string | null;
}

function toRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'Error';
}

export async function POST(req: Request) {
  // Krizový Read-Only režim (druhá vrstva za proxy.ts).
  const readOnlyBlocked = await readOnlyGuardResponse(req);
  if (readOnlyBlocked) return readOnlyBlocked;
  try {
    const { user } = await requireAdmin(req);
    const body = toRecord(await req.json().catch(() => ({}))) as RefundUpdateBody;
    const refundLogId = String(body.refundLogId || '').trim();
    const nextStatus = String(body.status || '').trim();
    const amount = body.amount ?? null;
    const currency = String(body.currency || 'CZK').trim() || 'CZK';
    const note = body.note ? String(body.note).trim() : '';

    if (!refundLogId) return NextResponse.json({ error: 'Missing refundLogId' }, { status: 400 });
    if (!['open', 'approved', 'denied', 'paid'].includes(nextStatus)) return NextResponse.json({ error: 'Invalid status' }, { status: 400 });

    const supabase = getServerSupabase();
    const reqRow = await supabase.from('admin_logs').select('id, action, details, created_at').eq('id', refundLogId).maybeSingle();
    if (reqRow.error) throw reqRow.error;
    // Jen skutečné žádosti o refundaci (ne libovolný záznam admin_logs).
    if (!reqRow.data || (reqRow.data as { action?: string }).action !== 'REFUND_REQUEST') {
      return NextResponse.json({ error: 'Not found' }, { status: 404 });
    }

    // Bezpečné přechody stavů: open → approved/denied, approved → paid/denied, denied → open; paid je konečný.
    const lastWorkflow = await supabase
      .from('admin_logs')
      .select('details, created_at')
      .eq('action', 'REFUND_WORKFLOW')
      .eq('target_id', refundLogId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (lastWorkflow.error) throw lastWorkflow.error;
    const currentStatus = String((lastWorkflow.data?.details as { status?: string } | null)?.status || 'open');
    const ALLOWED_TRANSITIONS: Record<string, string[]> = {
      open: ['approved', 'denied'],
      approved: ['paid', 'denied', 'open'],
      denied: ['open'],
      paid: [],
    };
    if (currentStatus === nextStatus) {
      return NextResponse.json({ error: 'Status unchanged', status: currentStatus }, { status: 409 });
    }
    if (!(ALLOWED_TRANSITIONS[currentStatus] || []).includes(nextStatus)) {
      return NextResponse.json({ error: 'Invalid transition', from: currentStatus, to: nextStatus }, { status: 409 });
    }

    // Částka: nezáporné číslo, nejvýš cena vstupenky (pokud je známá).
    let amountValue: number | null = null;
    if (amount != null && amount !== '') {
      amountValue = Number(String(amount).replace(',', '.'));
      if (!Number.isFinite(amountValue) || amountValue < 0) return NextResponse.json({ error: 'Invalid amount' }, { status: 400 });
      amountValue = Math.round(amountValue * 100) / 100;
    }
    if (nextStatus === 'paid' && amountValue == null) {
      return NextResponse.json({ error: 'Amount required for paid' }, { status: 400 });
    }

    const row = reqRow.data as RefundLogRow;
    const details = row.details || {};
    const requesterEmail = details.requester?.email ? String(details.requester.email).toLowerCase() : '';
    const eventTitle = details.eventTitle ? String(details.eventTitle) : '';
    const rsvpId = details.rsvpId ? String(details.rsvpId) : '';
    const eventId = details.eventId ? String(details.eventId) : '';

    if (amountValue != null && rsvpId) {
      const priceRes = await supabase.from('rsvp').select('price_total').eq('id', rsvpId).maybeSingle();
      const priceTotal = Number(priceRes.data?.price_total);
      if (!priceRes.error && Number.isFinite(priceTotal) && priceTotal > 0 && amountValue > priceTotal) {
        return NextResponse.json({ error: 'Amount exceeds ticket price', max: priceTotal }, { status: 400 });
      }
    }

    const ins = await supabase.from('admin_logs').insert([
      {
        admin_email: user.email || 'admin',
        admin_name: 'Refunds',
        action: 'REFUND_WORKFLOW',
        target_id: refundLogId,
        details: {
          refundLogId,
          status: nextStatus,
          previousStatus: currentStatus,
          amount: amountValue,
          currency,
          note: note || null,
          rsvpId: rsvpId || null,
          eventId: eventId || null,
          email: requesterEmail || null,
          updatedAt: new Date().toISOString(),
          updatedBy: user.email || null,
        },
      },
    ]);
    if (ins.error) throw ins.error;

    if (requesterEmail && ['approved', 'denied', 'paid'].includes(nextStatus)) {
      try {
        const transporter = await getMailerWithSettings();
        const from = await getSenderFromSettings('finance');

        const { subject, html } = await renderEmailTemplateWithDbOverride('refund_status', {
          toEmail: requesterEmail,
          refundLogId,
          rsvpId,
          eventId,
          eventTitle,
          status: nextStatus,
          amount: amountValue,
          currency,
          note,
        });

        await sendMailWithQueueFallback({
          transporter,
          supabase,
          meta: { kind: 'refund_status' },
          message: { from, to: requesterEmail, subject, html },
        });

        try {
          await supabase.from('admin_logs').insert([
            {
              admin_email: user.email || 'admin',
              admin_name: 'Refunds',
              action: 'REFUND_EMAIL_SENT',
              target_id: refundLogId,
              details: { refundLogId, to: requesterEmail, status: nextStatus, createdAt: new Date().toISOString() },
            },
          ]);
        } catch {}
      } catch {}
    }

    return NextResponse.json({ ok: true });
  } catch (error: unknown) {
    const message = getErrorMessage(error);
    const status = message === 'Unauthorized' ? 401 : message === 'Forbidden' ? 403 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
