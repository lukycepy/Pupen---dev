import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, jsonError } from '@/lib/auth';
import { todayPrague } from '@/lib/calendar';
import { feeReminder } from '@/lib/community';
import { linkApplication } from '@/lib/community-server';
import { acquireCronLock, cronAuthorized, inBatches, recordCronRun } from '@/lib/cron';
import { fmt } from '@/lib/format';
import { getDictionary } from '@/lib/get-dictionary';
import { sendMail } from '@/lib/mailer';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Denně: upomínky příspěvků, propojení schválených přihlášek s novými účty, mazání starých přihlášek. */
export async function POST(req: Request) {
  if (!cronAuthorized(req)) return jsonError('unauthorized', 401);
  if (!(await acquireCronLock(req))) return new Response(JSON.stringify({ skipped: 'locked' }), { status: 202, headers: { 'Content-Type': 'application/json' } });
  const result = { reminded: 0, linked: 0 };
  try {
    const db = getServerSupabase();
    const visible = await db.from('module_settings').select('visibility').eq('module_key', 'community').maybeSingle();
    if (visible.data && visible.data.visibility !== 'hidden') {
      const today = todayPrague();
      const t = (await getDictionary('cs')).communityPage.mail;
      const fees = await db.from('member_fees').select('id, user_id, period, amount, due_on, reminded').eq('status', 'unpaid').not('due_on', 'is', null).limit(2000);
      if (fees.error) throw fees.error;
      const due = fees.data.flatMap((f) => {
        const stage = feeReminder(f.due_on as string, today, (f.reminded as string[]) ?? []);
        return stage ? [{ ...f, stage }] : [];
      });
      await inBatches(due, 10, 1000, async (f) => {
        const profile = await db.from('profiles').select('email').eq('id', f.user_id).maybeSingle();
        if (!profile.data?.email) return;
        await db.from('member_fees').update({ reminded: [...((f.reminded as string[]) ?? []), f.stage] }).eq('id', f.id);
        await sendMail({ to: [profile.data.email as string], retry: true, subject: t.feeSubject[f.stage], text: fmt(t.feeText, { period: f.period as string, amount: Number(f.amount), due: f.due_on as string }) }).catch(() => {});
        result.reminded++;
      });
      const waiting = await db.from('member_applications').select('id, email, study_program').eq('status', 'approved').is('linked_at', null).limit(100);
      for (const app of waiting.data ?? []) if (await linkApplication(app as { id: string; email: string; study_program: string })) result.linked++;
    }
    // Zamítnuté a propojené přihlášky po půl roce pryč.
    await db.from('member_applications').delete().in('status', ['rejected', 'approved']).lt('decided_at', new Date(Date.now() - 180 * 86_400_000).toISOString());
    await recordCronRun('community', true, result);
    return NextResponse.json({ ok: true, ...result }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    console.error('[cron/community]', error instanceof Error ? error.message : error);
    await recordCronRun('community', false, result);
    return jsonError('server_error', 500);
  }
}
