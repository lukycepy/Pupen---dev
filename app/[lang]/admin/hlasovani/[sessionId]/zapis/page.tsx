import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getSessionUser, logAdminAction, type AuthContext } from '@/lib/auth';
import { formatDate, pick } from '@/lib/content';
import { fmt } from '@/lib/format';
import { getDictionary, normalizeLocale } from '@/lib/get-dictionary';
import { effectiveAccess } from '@/lib/rbac';
import { choiceIds, choiceLabel } from '@/lib/voting';
import { buildMinutes, type Minutes } from '@/lib/voting-minutes';
import AdminState from '../../../AdminState';
import PrintButton from './PrintButton';

export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ lang: string; sessionId: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang } = await params;
  const dict = await getDictionary(lang);
  return { title: dict.admin.minutes.metaTitle, robots: { index: false, follow: false } };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Tisknutelný zápis z hlasování pro archiv spolku (VOT-005). Přístup jen s oprávněním 'view' k modulu voting,
 * data se načtou service rolí až po ověření (pravidlo 7) a zobrazení se zapíše do audit logu.
 * PDF vznikne tiskem z prohlížeče („Uložit jako PDF“), bez externí služby (CUST-005).
 */
export default async function MinutesPage({ params }: Props) {
  const { lang: rawLang, sessionId } = await params;
  const lang = normalizeLocale(rawLang);
  if (!UUID_RE.test(sessionId)) notFound();

  let session: AuthContext | null;
  try {
    session = await getSessionUser();
  } catch (error) {
    console.error('[admin/hlasovani/zapis]', error instanceof Error ? error.message : error);
    return <AdminState kind="error" />;
  }
  if (!session) redirect(`/${lang}/prihlaseni?next=${encodeURIComponent(`/${lang}/admin/hlasovani/${sessionId}/zapis`)}`);
  if (!session.profile.is_active) return <AdminState kind="inactive" />;
  if (!effectiveAccess(session.profile, 'voting')) return <AdminState kind="forbidden" />;

  let minutes: Minutes | null;
  try {
    minutes = await buildMinutes(sessionId);
  } catch (error) {
    console.error('[admin/hlasovani/zapis]', error instanceof Error ? error.message : error);
    return <AdminState kind="error" />;
  }
  if (!minutes) notFound();
  await logAdminAction(session, { action: 'voting_session.minutes_viewed', targetType: 'voting_session', targetId: sessionId });

  const dict = await getDictionary(lang);
  const t = dict.admin.minutes;
  const fixed = { yes: dict.voting.yes, no: dict.voting.no, abstain: dict.voting.abstain };
  const s = minutes.session;
  const cell = 'border-2 border-black px-3 py-2 text-left align-top dark:border-white print:border-black';

  return (
    <div className="min-h-screen bg-white px-4 py-10 text-black sm:px-8 dark:bg-black dark:text-white print:bg-white print:p-0 print:text-black">
      <article className="mx-auto max-w-4xl space-y-8">
        <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
          <Link href={`/${lang}/admin?tab=members`} className="text-xs font-black uppercase tracking-[0.12em] text-green-700 hover:underline dark:text-green-400">
            {t.back}
          </Link>
          <PrintButton label={t.print} />
        </div>

        <header className="space-y-2 border-b-2 border-black pb-6 dark:border-white print:border-black">
          <p className="text-xs font-black uppercase tracking-[0.2em] text-green-700 dark:text-green-400 print:text-black">{dict.memberPortal.card.association}</p>
          <h1 className="text-3xl font-extrabold tracking-tight">{t.title}</h1>
          <p className="text-xl font-bold">{pick(s as unknown as Record<string, unknown>, 'title', lang)}</p>
          <dl className="grid gap-2 pt-2 text-sm sm:grid-cols-2">
            <div>
              <dt className="inline font-black">{t.date}: </dt>
              <dd className="inline">{s.starts_at ? formatDate(s.starts_at, lang, { dateStyle: 'long', timeStyle: 'short' }) : '—'}</dd>
            </div>
            <div>
              <dt className="inline font-black">{t.status}: </dt>
              <dd className="inline">{dict.taxonomy.votingSessionStatuses[s.status]}</dd>
            </div>
            <div>
              <dt className="inline font-black">{t.eligible}: </dt>
              <dd className="inline">{minutes.eligibleCount}</dd>
            </div>
            <div>
              <dt className="inline font-black">{t.quorum}: </dt>
              <dd className="inline">{s.quorum_required || dict.voting.noQuorum}</dd>
            </div>
          </dl>
          {pick(s as unknown as Record<string, unknown>, 'description', lang) ? <p className="whitespace-pre-line pt-2 text-sm">{pick(s as unknown as Record<string, unknown>, 'description', lang)}</p> : null}
        </header>

        {!minutes.questions.length ? <p className="font-bold">{t.empty}</p> : null}
        {minutes.questions.map((q, i) => (
          <section key={q.id} className="break-inside-avoid space-y-3">
            <h2 className="text-lg font-extrabold">
              {fmt(t.item, { n: i + 1 })}: {pick(q as unknown as Record<string, unknown>, 'title', lang)}
            </h2>
            {q.round_number > 1 ? <p className="text-sm font-bold">{fmt(dict.voting.roundLabel, { n: q.round_number })}</p> : null}
            {q.proposer_name ? <p className="text-sm font-bold">{fmt(dict.voting.proposedBy, { name: q.proposer_name })}</p> : null}
            <p className="text-sm">
              <strong>{t.type}:</strong> {dict.taxonomy.questionTypes[q.question_type]} · <strong>{t.mode}:</strong> {q.is_secret ? dict.voting.secret : dict.voting.public} ·{' '}
              <strong>{t.participants}:</strong> {q.participants} / {minutes.eligibleCount}
            </p>
            {q.status === 'annulled' ? (
              <p className="border-2 border-red-700 p-3 text-sm font-black text-red-800 dark:border-red-400 dark:text-red-300 print:border-black print:text-black">
                {dict.voting.annulledStamp}
                {q.annulled_reason ? <span className="font-bold">: {q.annulled_reason}</span> : null}
              </p>
            ) : q.result ? (
              <>
                <table className="w-full border-collapse text-sm">
                  <thead>
                    <tr>
                      <th scope="col" className={cell}>{t.choice}</th>
                      <th scope="col" className={`${cell} w-24`}>{t.votes}</th>
                      {q.named_votes ? <th scope="col" className={cell}>{dict.voting.namedVotes}</th> : null}
                    </tr>
                  </thead>
                  <tbody>
                    {choiceIds(q).map((c) => (
                      <tr key={c}>
                        <td className={cell}>{choiceLabel(c, q, lang, fixed)}</td>
                        <td className={`${cell} tabular-nums`}>{q.result?.tally.counts[c] ?? 0}</td>
                        {q.named_votes ? (
                          <td className={cell}>
                            {q.named_votes
                              .filter((v) => v.selected.includes(c))
                              .map((v) => v.name)
                              .join(', ')}
                          </td>
                        ) : null}
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="text-sm">
                  <strong>{t.verdict}:</strong> <span className="font-black uppercase">{dict.voting.verdicts[q.result.verdict]}</span>{q.result.chairDecided ? <span> ({dict.voting.chairDecided})</span> : null}
                </p>
              </>
            ) : (
              <p className="text-sm italic">{t.notClosed}</p>
            )}
          </section>
        ))}

        <footer className="grid gap-10 border-t-2 border-black pt-8 text-sm sm:grid-cols-2 dark:border-white print:border-black">
          <p>
            {t.recorder}: ______________________
          </p>
          <p>
            {t.verifier}: ______________________
          </p>
          <p className="text-xs text-stone-500 sm:col-span-2 dark:text-stone-400 print:text-black">{fmt(t.generated, { date: formatDate(minutes.generatedAt, lang) })}</p>
        </footer>
      </article>
    </div>
  );
}
