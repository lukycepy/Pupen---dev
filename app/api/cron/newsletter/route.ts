import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, jsonError } from '@/lib/auth';
import { todayPrague } from '@/lib/calendar';
import { acquireCronLock, cronAuthorized, recordCronRun } from '@/lib/cron';
import { fmt } from '@/lib/format';
import { getDictionary } from '@/lib/get-dictionary';
import { sendMail } from '@/lib/mailer';
import { hardBounces, processQueue, readMailbox, sendWelcome } from '@/lib/newsletter-server';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Každých 5 minut: dávka newsletteru (COM-013/015), uvítací série, info@ schránka (COM-034), nedoručitelné
 * adresy (COM-014), neaktivní kontakty (COM-048) a pondělní přehled výboru (COM-045).
 */
export async function POST(req: Request) {
  if (!cronAuthorized(req)) return jsonError('unauthorized', 401);
  if (!(await acquireCronLock(req))) return new Response(JSON.stringify({ skipped: 'locked' }), { status: 202, headers: { 'Content-Type': 'application/json' } });
  const db = getServerSupabase();
  const result = { sent: 0, failed: 0, welcome: 0, inbox: 0, bounced: 0, inactive: 0, digest: 0 };
  try {
    Object.assign(result, await processQueue(Number(process.env.NEWSLETTER_BATCH) || 40));
    result.welcome = await sendWelcome(20);

    // Výpadek pošty nesmí zastavit zbytek.
    try {
      for (const mail of (await readMailbox('INBOX')) ?? []) {
        const { data, error } = await db.from('mail_inbox').upsert({ message_id: mail.messageId, from_email: mail.from, from_name: mail.fromName, subject: mail.subject, body: mail.text, received_at: mail.date.toISOString() }, { onConflict: 'message_id', ignoreDuplicates: true }).select('id');
        if (error) throw error;
        result.inbox += data.length;
      }
      const addresses = [...new Set(((await readMailbox('BOUNCE')) ?? []).flatMap((m) => hardBounces(m.raw)))];
      if (addresses.length) {
        const { data, error } = await db.from('nl_subscribers').update({ status: 'bounced' }).in('email', addresses).eq('status', 'active').select('id');
        if (error) throw error;
        result.bounced = data.length;
      }
    } catch (error) {
      console.error('[cron/newsletter] pošta:', error instanceof Error ? error.message : error);
    }

    // Rok bez otevření a zároveň aspoň tři doručené zprávy; bez nich by se vyřadil i ten, komu nic nechodilo.
    const year = new Date(Date.now() - 365 * 86_400_000).toISOString();
    const stale = await db.from('nl_subscribers').select('id').eq('status', 'active').lt('confirmed_at', year).or(`last_open_at.is.null,last_open_at.lt.${year}`).limit(100);
    if (stale.error) throw stale.error;
    for (const s of stale.data) {
      const delivered = await db.from('nl_sends').select('id', { count: 'exact', head: true }).eq('subscriber_id', s.id).eq('status', 'sent').gte('sent_at', year);
      if ((delivered.count ?? 0) < 3) continue;
      await db.from('nl_subscribers').update({ status: 'inactive' }).eq('id', s.id);
      result.inactive++;
    }

    const today = todayPrague();
    const last = await db.from('site_settings').select('value').eq('key', 'newsletter.digest_sent').maybeSingle();
    if (new Date(`${today}T12:00:00Z`).getUTCDay() === 1 && last.data?.value !== today) {
      const week = new Date(Date.now() - 7 * 86_400_000).toISOString();
      const [board, registrations, tasks, events, inbox] = await Promise.all([
        db.from('profiles').select('email').in('role', ['admin', 'superadmin']).eq('is_active', true).not('email', 'is', null).limit(30),
        db.from('event_registrations').select('id', { count: 'exact', head: true }).gte('created_at', week),
        db.from('tasks').select('title, due_date').neq('status', 'done').lte('due_date', new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10)).order('due_date').limit(20),
        db.from('events').select('title_cs, starts_at').gte('starts_at', new Date().toISOString()).lte('starts_at', new Date(Date.now() + 14 * 86_400_000).toISOString()).order('starts_at').limit(10),
        db.from('mail_inbox').select('id', { count: 'exact', head: true }).eq('status', 'new'),
      ]);
      if (board.error) throw board.error;
      const t = (await getDictionary('cs')).newsletterPage.mail;
      const text = [
        fmt(t.boardRegistrations, { n: registrations.count ?? 0 }),
        fmt(t.boardInbox, { n: inbox.count ?? 0 }),
        '', t.boardTasks, ...(tasks.data ?? []).map((x) => `• ${x.due_date} ${x.title}`),
        '', t.boardEvents, ...(events.data ?? []).map((x) => `• ${(x.starts_at as string).slice(0, 10)} ${x.title_cs}`),
      ].join('\n');
      const marked = await db.from('site_settings').upsert({ key: 'newsletter.digest_sent', value: today, is_public: false }, { onConflict: 'key' });
      if (marked.error) throw marked.error;
      for (const person of board.data) await sendMail({ to: [person.email as string], subject: t.boardSubject, text }).then(() => result.digest++).catch((e) => console.error('[cron/newsletter] přehled:', e instanceof Error ? e.message : e));
    }

    await recordCronRun('newsletter', true, result);
    return NextResponse.json({ ok: true, ...result }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    console.error('[cron/newsletter]', error instanceof Error ? error.message : error);
    await recordCronRun('newsletter', false, result);
    return jsonError('server_error', 500);
  }
}
