import { getServerSupabase } from '@/lib/supabase-server';

export const TRUSTBOX_SLA_HOURS = 48;

type ThreadRow = { id: string; status: string | null; created_at: string | null; last_activity_at: string | null; subject?: string | null };

/** Vlákno je „po SLA“, když je nové/nevyřízené, bez odpovědi správce a starší než 48 h. */
export function isPastSla(thread: { status?: string | null; created_at?: string | null; anonymized_at?: string | null }, hasAdminReply: boolean, now = Date.now()) {
  if (thread.anonymized_at) return false;
  const st = String(thread.status || 'new');
  if (st !== 'new' && st !== 'open') return false;
  if (hasAdminReply) return false;
  const created = thread.created_at ? Date.parse(thread.created_at) : NaN;
  if (!Number.isFinite(created)) return false;
  return now - created > TRUSTBOX_SLA_HOURS * 3600_000;
}

/** ID vláken po SLA (bez odpovědi správce). */
export async function findThreadsPastSla(supabase = getServerSupabase()) {
  const cutoff = new Date(Date.now() - TRUSTBOX_SLA_HOURS * 3600_000).toISOString();
  const thr = await supabase
    .from('trust_box_threads')
    .select('id, status, created_at, last_activity_at, subject')
    .in('status', ['new', 'open'])
    .is('anonymized_at', null)
    .lt('created_at', cutoff)
    .limit(500);
  if (thr.error) throw thr.error;
  const rows = (thr.data || []) as ThreadRow[];
  if (!rows.length) return [] as ThreadRow[];
  const msgs = await supabase.from('trust_box_messages').select('thread_id').neq('author_type', 'reporter').in('thread_id', rows.map((r) => r.id));
  if (msgs.error) throw msgs.error;
  const answered = new Set(((msgs.data || []) as Array<{ thread_id: string }>).map((m) => m.thread_id));
  return rows.filter((r) => !answered.has(r.id));
}

/** Upozorní správce Schránky důvěry e-mailem (jednou na vlákno). Vrací počet vláken po SLA. */
export async function runTrustBoxSlaCheck() {
  const supabase = getServerSupabase();
  const overdue = await findThreadsPastSla(supabase);
  if (!overdue.length) return { overdue: 0, notified: 0 };
  const fresh = await supabase.from('trust_box_threads').select('id').in('id', overdue.map((t) => t.id)).is('sla_alert_sent_at', null);
  if (fresh.error) throw fresh.error;
  const freshIds = ((fresh.data || []) as Array<{ id: string }>).map((r) => r.id);
  if (!freshIds.length) return { overdue: overdue.length, notified: 0 };

  const admins = await supabase.from('trust_box_admins').select('user_id');
  const adminIds = admins.error ? [] : ((admins.data || []) as Array<{ user_id: string }>).map((a) => a.user_id).filter(Boolean);
  const profs = adminIds.length ? await supabase.from('profiles').select('email').in('id', adminIds) : { data: [] as Array<{ email: string | null }>, error: null };
  const emails = Array.from(new Set(((profs.data || []) as Array<{ email: string | null }>).map((p) => String(p.email || '').trim()).filter(Boolean)));
  if (!emails.length) return { overdue: overdue.length, notified: 0 };

  const [{ getMailerWithSettings, getSenderFromSettings }, { sendMailWithQueueFallback }] = await Promise.all([import('@/lib/email/mailer'), import('@/lib/email/queue')]);
  const transporter = await getMailerWithSettings();
  const from = await getSenderFromSettings('security');
  const subject = `Schránka důvěry: ${freshIds.length} vláken po lhůtě ${TRUSTBOX_SLA_HOURS} h`;
  const html = `<div style="font-family:sans-serif;color:#1c1917"><h2>Schránka důvěry – po SLA ${TRUSTBOX_SLA_HOURS} h</h2><p>Počet vláken bez odpovědi starších než ${TRUSTBOX_SLA_HOURS} hodin: <strong>${freshIds.length}</strong>. Otevřete administraci → Schránka důvěry.</p></div>`;
  for (const to of emails) {
    await sendMailWithQueueFallback({ transporter, supabase, meta: { kind: 'trustbox_sla_alert' }, message: { from, to, subject, html } });
  }
  await supabase.from('trust_box_threads').update({ sla_alert_sent_at: new Date().toISOString() }).in('id', freshIds);
  return { overdue: overdue.length, notified: freshIds.length };
}
