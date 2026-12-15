import { inBatches } from '@/lib/cron';
import { formatDate } from '@/lib/content';
import { fmt } from '@/lib/format';
import { getDictionary } from '@/lib/get-dictionary';
import { mailMode, sendMail } from '@/lib/mailer';
import { getPublicBaseUrl } from '@/lib/public-base-url';
import { getServerSupabase } from '@/lib/supabase-server';
import type { VotingQuestion } from '@/lib/voting';

/**
 * VOT-008 / AUT-031: upozornění členům, kteří u bodu ještě nehlasovali. Volá jen cron po ověření CRON_SECRET.
 * Každý člen dostane vlastní e-mail (adresy se navzájem nevidí). Text je dvojjazyčný (CZ + EN), protože profil
 * jazyk nenese. V e-mailu není nic o tom, jak kdo hlasoval, jen odkaz do hlasovací kabiny.
 */
export async function sendNonVoterReminders(question: Pick<VotingQuestion, 'id' | 'title_cs' | 'title_en' | 'closes_at'>): Promise<number> {
  if (mailMode() === 'none') return 0;
  const supabase = getServerSupabase();
  const [{ data: members, error }, { data: voted, error: votedError }] = await Promise.all([
    supabase.from('profiles').select('id, email').eq('is_member', true).eq('is_active', true).not('email', 'is', null).limit(5000),
    supabase.from('voting_participation').select('user_id').eq('question_id', question.id).limit(100000),
  ]);
  if (error) throw error;
  if (votedError) throw votedError;
  const done = new Set((voted ?? []).map((r) => r.user_id as string));
  const recipients = (members ?? []).filter((m) => !done.has(m.id as string) && typeof m.email === 'string') as { id: string; email: string }[];
  if (!recipients.length) return 0;

  const [cs, en] = await Promise.all([getDictionary('cs'), getDictionary('en')]);
  const base = getPublicBaseUrl();
  const block = (t: typeof cs.votingEmails, lang: 'cs' | 'en', title: string) =>
    [
      t.greeting,
      '',
      fmt(t.reminder, { title }),
      question.closes_at ? fmt(t.deadline, { when: formatDate(question.closes_at, lang, { dateStyle: 'full', timeStyle: 'short' }) }) : '',
      '',
      t.link,
      `${base}/${lang}/clen/hlasovani`,
      '',
      t.why,
      t.signature,
    ]
      .filter((line, i, all) => line !== '' || all[i - 1] !== '')
      .join('\n');
  const text = [block(cs.votingEmails, 'cs', question.title_cs), '', '— — —', '', block(en.votingEmails, 'en', question.title_en || question.title_cs)].join('\n');
  const subject = `${fmt(cs.votingEmails.subject, { title: question.title_cs })} / ${fmt(en.votingEmails.subject, { title: question.title_en || question.title_cs })}`;

  let sent = 0;
  await inBatches(recipients, 10, 1000, async (r) => {
    try {
      await sendMail({ to: [r.email], allowDirect: true, subject, text });
      sent += 1;
    } catch (err) {
      console.error('[voting-reminders] E-mail se nepodařilo odeslat:', err instanceof Error ? err.message : err);
    }
  });
  return sent;
}
