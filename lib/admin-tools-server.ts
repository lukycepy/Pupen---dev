import { isQuiet, maskEmail, type TemplateKey } from '@/lib/admin-tools';
import { sendMail } from '@/lib/mailer';
import { getServerSupabase } from '@/lib/supabase-server';

const db = () => getServerSupabase();
let active: { value: boolean; at: number } | null = null;

/** Je modul zveřejněný? Výsledek se minutu pamatuje; chyba nebo chybějící DB = ne. */
export async function adminToolsOn(): Promise<boolean> {
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return false;
  if (active && Date.now() - active.at < 60_000) return active.value;
  let value = false;
  try {
    const { data } = await db().from('module_settings').select('visibility').eq('module_key', 'admintools').abortSignal(AbortSignal.timeout(2000)).maybeSingle();
    value = typeof data?.visibility === 'string' && data.visibility !== 'hidden';
  } catch {
    value = false;
  }
  active = { value, at: Date.now() };
  return value;
}

/** Záznam o odeslaném e-mailu (ADM-025): příjemce se maskuje, obsah se neukládá. */
export async function logMail(to: string[], subject: string, error?: unknown): Promise<void> {
  try {
    if (!(await adminToolsOn())) return;
    await db().from('email_log').insert({ recipient: to.map(maskEmail).join(', ').slice(0, 200), subject: subject.slice(0, 200), ok: !error, error: error ? (error instanceof Error ? error.message : String(error)).slice(0, 300) : '' });
  } catch {
    /* deník nesmí shodit odeslání */
  }
}

/** Úprava šablony z adminu (ADM-023); prázdné pole = výchozí text ze slovníku. */
export async function mailTemplate(key: TemplateKey, lang: 'cs' | 'en'): Promise<{ subject?: string; body?: string }> {
  try {
    if (!(await adminToolsOn())) return {};
    const { data } = await db().from('email_templates').select('subject, body').eq('key', key).eq('lang', lang).maybeSingle();
    return { subject: data?.subject || undefined, body: data?.body || undefined };
  } catch {
    return {};
  }
}

const pragueHour = () => Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Prague', hour: '2-digit', hourCycle: 'h23' }).format(new Date()));

/** Upozornění do zvonečku; e-mail jen když si ho člověk zapnul a neběží tiché hodiny. */
export async function notify(userIds: string[], title: string, url = ''): Promise<void> {
  if (!userIds.length || !(await adminToolsOn())) return;
  await db().from('notifications').insert(userIds.map((user_id) => ({ user_id, title: title.slice(0, 200), url })));
  const prefs = await db().from('notification_prefs').select('user_id, quiet_from, quiet_to').eq('email', true).in('user_id', userIds);
  const hour = pragueHour();
  const loud = (prefs.data ?? []).filter((p) => !isQuiet(hour, p.quiet_from as number, p.quiet_to as number)).map((p) => p.user_id as string);
  if (!loud.length) return;
  const people = await db().from('profiles').select('email').in('id', loud);
  for (const p of people.data ?? []) await sendMail({ to: [p.email as string], subject: `Pupen: ${title}`.slice(0, 200), text: `${title}\n${url}`.trim(), retry: true }).catch(() => {});
}
