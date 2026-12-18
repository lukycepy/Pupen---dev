import { logAdminAction, logSystemAction, type AuthContext } from '@/lib/auth';
import { erasePersonalDataFor } from '@/lib/gdpr-server';
import { sendMail } from '@/lib/mailer';
import { getPublicBaseUrl } from '@/lib/public-base-url';
import { getServerSupabase } from '@/lib/supabase-server';

/** Ochranná lhůta před smazáním účtu (dny) a práh neaktivity. */
export const DELETION_GRACE_DAYS = 30;
export const INACTIVITY_DAYS = 365;
const DAY = 86_400_000;

export type LifecycleAction = 'schedule_deletion' | 'cancel_deletion' | 'archive' | 'unarchive';

async function notifyScheduled(email: string | null, name: string | null, when: Date, lang: 'cs' | 'en' = 'cs') {
  if (!email) return;
  const url = `${getPublicBaseUrl()}/${lang}/prihlaseni`;
  const date = new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'cs-CZ', { dateStyle: 'long', timeZone: 'Europe/Prague' }).format(when);
  const hello = name ? name : '';
  await sendMail({
    to: [email],
    allowDirect: true,
    retry: true,
    subject: lang === 'en' ? 'Your Pupen account will be deleted in 30 days' : 'Tvůj účet Pupen bude za 30 dní smazán',
    text:
      lang === 'en'
        ? `Hello ${hello},\n\nyour account at Studentský spolek Pupen, z.s. is scheduled for deletion on ${date}. Sign in before then and the deletion is cancelled automatically:\n${url}\n\nPupen`
        : `Ahoj ${hello},\n\ntvůj účet ve Studentském spolku Pupen, z.s. je naplánovaný ke smazání na ${date}. Pokud se do té doby přihlásíš, smazání se automaticky zruší:\n${url}\n\nPupen`,
  });
}

/** Naplánuje smazání za 30 dní a pošle upozornění. `by` = null znamená automat po roce neaktivity. */
export async function scheduleDeletion(id: string, opts: { by: AuthContext | null; reason: string }): Promise<{ when: string } | null> {
  const db = getServerSupabase();
  const when = new Date(Date.now() + DELETION_GRACE_DAYS * DAY);
  const { data, error } = await db
    .from('profiles')
    .update({ scheduled_deletion_at: when.toISOString(), deletion_scheduled_by: opts.by?.user.id ?? null, deletion_reason: opts.reason })
    .eq('id', id)
    .neq('role', 'superadmin')
    .is('scheduled_deletion_at', null)
    .select('email, full_name')
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const details = { reason: opts.reason, scheduled_deletion_at: when.toISOString() };
  if (opts.by) await logAdminAction(opts.by, { action: 'member.deletion_scheduled', targetType: 'profile', targetId: id, newValue: details });
  else await logSystemAction({ action: 'member.deletion_scheduled', targetType: 'profile', targetId: id, details });
  await notifyScheduled(data.email as string | null, data.full_name as string | null, when).catch((e) => console.error('[lifecycle] e-mail:', e instanceof Error ? e.message : e));
  return { when: when.toISOString() };
}

export async function cancelDeletion(id: string, by: AuthContext): Promise<boolean> {
  const { data, error } = await getServerSupabase()
    .from('profiles')
    .update({ scheduled_deletion_at: null, deletion_scheduled_by: null, deletion_reason: null })
    .eq('id', id)
    .not('scheduled_deletion_at', 'is', null)
    .select('id')
    .maybeSingle();
  if (error) throw error;
  if (data) await logAdminAction(by, { action: 'member.deletion_cancelled', targetType: 'profile', targetId: id });
  return !!data;
}

/** Archivace = účet se zablokuje (is_active=false) a označí; data zůstávají. */
export async function setArchived(id: string, archived: boolean, by: AuthContext): Promise<boolean> {
  const patch = archived
    ? { archived_at: new Date().toISOString(), is_active: false, scheduled_deletion_at: null, deletion_scheduled_by: null, deletion_reason: null }
    : { archived_at: null, is_active: true };
  const { data, error } = await getServerSupabase().from('profiles').update(patch).eq('id', id).neq('role', 'superadmin').select('id').maybeSingle();
  if (error) throw error;
  if (data) await logAdminAction(by, { action: archived ? 'member.archived' : 'member.unarchived', targetType: 'profile', targetId: id });
  return !!data;
}

export type LifecycleRun = { dry_run: boolean; scheduled: number; deleted: number; candidates: string[]; due: string[] };

/**
 * Denní běh: (1) členy bez přihlášení déle než 365 dní zařadí do 30denní lhůty a upozorní je,
 * (2) účty s propadlou lhůtou anonymizuje a smaže. Superadmini, archivovaní, alumni a admini se nikdy nemažou.
 */
export async function runLifecycle(dryRun: boolean): Promise<LifecycleRun> {
  const db = getServerSupabase();
  const now = Date.now();
  const cutoff = new Date(now - INACTIVITY_DAYS * DAY).toISOString();
  const result: LifecycleRun = { dry_run: dryRun, scheduled: 0, deleted: 0, candidates: [], due: [] };

  const [{ data: signIns, error: signError }, { data: profiles, error: profError }] = await Promise.all([
    db.rpc('member_last_sign_ins'),
    db.from('profiles').select('id, created_at').eq('role', 'member').is('archived_at', null).is('scheduled_deletion_at', null).neq('membership_status', 'alumni').lt('created_at', cutoff),
  ]);
  if (signError) throw signError;
  if (profError) throw profError;
  const last = new Map((signIns ?? []).map((r: { id: string; last_sign_in_at: string | null }) => [r.id, r.last_sign_in_at]));
  // Jen evidovaní členové (funkce member_last_sign_ins vrací členy); ostatní účty tu nemažeme.
  for (const p of profiles ?? []) {
    if (!last.has(p.id as string)) continue;
    const seen = last.get(p.id as string) ?? (p.created_at as string);
    if (seen >= cutoff) continue;
    result.candidates.push(p.id as string);
  }
  if (!dryRun) for (const id of result.candidates) if (await scheduleDeletion(id, { by: null, reason: 'inactive_365d' })) result.scheduled += 1;

  const { data: due, error: dueError } = await db.from('profiles').select('id, email').lte('scheduled_deletion_at', new Date(now).toISOString()).neq('role', 'superadmin').neq('role', 'admin');
  if (dueError) throw dueError;
  result.due = (due ?? []).map((d) => d.id as string);
  if (!dryRun)
    for (const d of due ?? []) {
      try {
        const summary = await erasePersonalDataFor(d.id as string, (d.email as string) ?? '');
        await logSystemAction({ action: 'member.deleted_after_grace', targetType: 'profile', targetId: d.id as string, details: summary });
        result.deleted += 1;
      } catch (error) {
        console.error('[lifecycle] smazání selhalo:', error instanceof Error ? error.message : error);
      }
    }
  return result;
}
