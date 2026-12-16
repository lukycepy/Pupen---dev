import { automationActive } from '@/lib/automation-config';
import { sendMail } from '@/lib/mailer';
import { getServerSupabase } from '@/lib/supabase-server';

type Mail = Parameters<typeof sendMail>[0];

/** Uloží neodeslaný e-mail k opakování. false = automatizace je vypnutá nebo uložení selhalo. */
export async function queueMail(mail: Mail, error: unknown): Promise<boolean> {
  try {
    if (!(await automationActive('retry'))) return false;
    const payload = { ...mail, retry: false, attachments: mail.attachments?.map((a) => ({ ...a, content: Buffer.from(a.content).toString('base64') })) };
    const res = await getServerSupabase().from('mail_outbox').insert({ payload, next_at: new Date(Date.now() + 5 * 60_000).toISOString(), last_error: String(error instanceof Error ? error.message : error).slice(0, 300) });
    return !res.error;
  } catch {
    return false;
  }
}

/** Opakování s exponenciálním odstupem (5, 10, 20, 40 minut), po 5. pokusu se zpráva zahodí. */
export async function flushOutbox(limit = 25): Promise<{ sent: number; failed: number }> {
  const db = getServerSupabase();
  const { data, error } = await db.from('mail_outbox').select('id, payload, attempts').lte('next_at', new Date().toISOString()).order('next_at').limit(limit);
  if (error) throw error;
  const result = { sent: 0, failed: 0 };
  for (const row of data ?? []) {
    const attempts = (row.attempts as number) + 1;
    // Nejdřív posunout termín, aby souběžný běh neposlal totéž dvakrát.
    const claim = await db.from('mail_outbox').update({ attempts, next_at: new Date(Date.now() + 5 * 60_000 * 2 ** attempts).toISOString() }).eq('id', row.id).eq('attempts', row.attempts).select('id');
    if (!claim.data?.length) continue;
    const mail = row.payload as Mail;
    try {
      await sendMail({ ...mail, attachments: mail.attachments?.map((a) => ({ ...a, content: Buffer.from(a.content as string, 'base64') })) });
      await db.from('mail_outbox').delete().eq('id', row.id);
      result.sent++;
    } catch {
      result.failed++;
      if (attempts >= 5) await db.from('mail_outbox').delete().eq('id', row.id);
    }
  }
  return result;
}
