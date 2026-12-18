import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, jsonError, logSystemAction } from '@/lib/auth';
import { addDays, todayPrague } from '@/lib/calendar';
import { acquireCronLock, cronAuthorized, inBatches, recordCronRun } from '@/lib/cron';
import { fmt } from '@/lib/format';
import { getDictionary } from '@/lib/get-dictionary';
import { sendMail } from '@/lib/mailer';
import { getPublicBaseUrl } from '@/lib/public-base-url';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Upomínky úkolů (ADM-013), spouštět jednou denně ráno s `Authorization: Bearer $CRON_SECRET`.
 * Každý zodpovědný dostane jeden souhrnný e-mail s úkoly, které mají termín zítra nebo už jsou po termínu.
 * Jeden úkol se připomene nejvýš jednou denně (reminder_sent_on).
 */
export async function POST(req: Request) {
  if (!cronAuthorized(req)) return jsonError('unauthorized', 401);
  if (!(await acquireCronLock(req))) return new Response(JSON.stringify({ skipped: 'locked' }), { status: 202, headers: { 'Content-Type': 'application/json' } });
  const supabase = getServerSupabase();
  const today = todayPrague();
  const result = { tasks: 0, emails: 0 };
  try {
    const { data: tasks, error } = await supabase
      .from('tasks')
      .select('id, title, due_date')
      .neq('status', 'done')
      .lte('due_date', addDays(today, 1))
      .or(`reminder_sent_on.is.null,reminder_sent_on.lt.${today}`)
      .limit(500);
    if (error) throw error;
    if (!tasks?.length) {
      await recordCronRun('tasks', true, result);
      return NextResponse.json({ ok: true, ...result }, { headers: NO_STORE_HEADERS });
    }
    const ids = tasks.map((t) => t.id as string);
    const { data: links, error: linkError } = await supabase.from('task_assignees').select('task_id, user_id').in('task_id', ids);
    if (linkError) throw linkError;
    const userIds = [...new Set((links ?? []).map((l) => l.user_id as string))];
    const { data: profiles, error: profileError } = userIds.length ? await supabase.from('profiles').select('id, email').in('id', userIds).eq('is_active', true) : { data: [], error: null };
    if (profileError) throw profileError;
    const emails = new Map((profiles ?? []).map((p) => [p.id as string, p.email as string | null]));
    const byUser = new Map<string, typeof tasks>();
    for (const l of links ?? []) {
      const task = tasks.find((t) => t.id === l.task_id);
      if (task) byUser.set(l.user_id as string, [...(byUser.get(l.user_id as string) ?? []), task]);
    }
    const t = (await getDictionary('cs')).admin.tasks.emails;
    const link = `${getPublicBaseUrl()}/cs/admin?tab=tasks`;
    await inBatches([...byUser.entries()], 5, 1000, async ([userId, list]) => {
      const email = emails.get(userId);
      if (!email) return;
      const lines = list.map((task) => `• ${task.title} (${task.due_date && task.due_date < today ? t.overdue : t.dueTomorrow}: ${task.due_date})`).join('\n');
      try {
        await sendMail({ to: [email], subject: fmt(t.subject, { count: list.length }), text: fmt(t.text, { list: lines, link }), allowDirect: true });
        result.emails += 1;
      } catch (mailError) {
        console.error('[cron/tasks] e-mail:', mailError instanceof Error ? mailError.message : mailError);
      }
    });
    const { error: markError } = await supabase.from('tasks').update({ reminder_sent_on: today }).in('id', ids);
    if (markError) throw markError;
    result.tasks = ids.length;
    await logSystemAction({ action: 'task.reminders_sent', targetType: 'task', details: result });
    await recordCronRun('tasks', true, result);
    return NextResponse.json({ ok: true, ...result }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    console.error('[cron/tasks]', error instanceof Error ? error.message : error);
    await recordCronRun('tasks', false, result);
    return jsonError('server_error', 500);
  }
}
