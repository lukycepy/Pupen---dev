import { NextResponse } from 'next/server';
import { requireCronRequest } from '@/lib/cron-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { getMailerWithSettings, getSenderFromSettings } from '@/lib/email/mailer';
import { sendMailWithQueueFallback } from '@/lib/email/queue';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Upozorní správce na GDPR žádosti, jejichž 30denní lhůta končí do 5 dnů (jednou na žádost). */
export async function GET(req: Request) {
  if (!(await requireCronRequest(req))) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  try {
    const supabase = getServerSupabase();
    const horizon = new Date(Date.now() + 5 * 24 * 3600_000).toISOString();
    const res = await supabase.from('gdpr_requests').select('id, request_type, due_at, email').eq('status', 'open').is('reminder_sent_at', null).lt('due_at', horizon).limit(200);
    if (res.error) throw res.error;
    const rows = (res.data || []) as Array<{ id: string; request_type: string; due_at: string; email: string | null }>;
    if (!rows.length) return NextResponse.json({ ok: true, due: 0 });

    const ps = await supabase.from('payment_settings').select('notification_email').maybeSingle();
    const to = ps.data?.notification_email || process.env.INVOICE_EMAIL || process.env.SMTP_USER || 'info@pupen.org';
    const list = rows
      .map((r) => `<li>${r.request_type} – lhůta do ${new Date(r.due_at).toLocaleDateString('cs-CZ')}</li>`)
      .join('');
    const transporter = await getMailerWithSettings();
    const from = await getSenderFromSettings('security');
    await sendMailWithQueueFallback({
      transporter,
      supabase,
      meta: { kind: 'gdpr_deadline_alert' },
      message: { from, to, subject: `GDPR: ${rows.length} žádostí se blíží lhůta 30 dnů`, html: `<div style="font-family:sans-serif"><h2>GDPR lhůty</h2><ul>${list}</ul><p>Administrace → GDPR.</p></div>` },
    });
    await supabase.from('gdpr_requests').update({ reminder_sent_at: new Date().toISOString() }).in('id', rows.map((r) => r.id));
    return NextResponse.json({ ok: true, due: rows.length });
  } catch (e: unknown) {
    console.error('[cron:gdpr-deadlines]', e instanceof Error ? e.message : 'Error');
    return NextResponse.json({ error: 'Internal error' }, { status: 500 });
  }
}
