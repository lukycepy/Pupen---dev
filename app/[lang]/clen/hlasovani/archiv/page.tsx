import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Search } from 'lucide-react';
import { EmptyBox } from '@/app/components/content/PageIntro';
import ResultBars from '@/app/[lang]/components/voting/ResultBars';
import { verdictTone } from '@/lib/voting-ui';
import { getSessionUser, type AuthContext } from '@/lib/auth';
import { formatDate, pick } from '@/lib/content';
import { getDictionary, normalizeLocale } from '@/lib/get-dictionary';
import { canReadMemberDocuments, loadMemberProfile } from '@/lib/members-server';
import { ensureModuleVisible } from '@/lib/module-page';
import { getModuleAccess } from '@/lib/public-content';
import { isStaff, hasModulePermission } from '@/lib/rbac';
import { loadVotingArchive, type ArchiveItem } from '@/lib/voting-server';
import MemberShell from '../../MemberShell';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang } = await params;
  const dict = await getDictionary(lang);
  return { title: dict.votingPage.archive.metaTitle, robots: { index: false, follow: false } };
}

/**
 * Archiv uzavřených hlasování a usnesení (VOT-036). Vidí ho aktivní člen nebo správce hlasování, viditelnost
 * modulu hlídá ensureModuleVisible (CUST-001). Hledání je v názvu a popisu bodu, stav je v URL (?q=).
 */
export default async function VotingArchivePage({ params, searchParams }: { params: Promise<{ lang: string }>; searchParams: Promise<{ q?: string | string[] }> }) {
  const { lang: rawLang } = await params;
  const lang = normalizeLocale(rawLang);
  const path = `/${lang}/clen/hlasovani/archiv`;
  await ensureModuleVisible('voting', lang, path);
  let session: AuthContext | null = null;
  try {
    session = await getSessionUser();
  } catch (error) {
    console.error('[clen/hlasovani/archiv]', error instanceof Error ? error.message : error);
  }
  if (!session) redirect(`/${lang}/prihlaseni?next=${encodeURIComponent(path)}`);
  const dict = await getDictionary(lang);
  const t = dict.votingPage.archive;
  const sp = await searchParams;
  const q = (typeof sp.q === 'string' ? sp.q : '').trim().slice(0, 100);

  let isMember = false;
  let showDocuments = false;
  let items: ArchiveItem[] = [];
  let failed = false;
  try {
    const member = await loadMemberProfile(session.user.id);
    isMember = member.is_member && session.profile.is_active;
    showDocuments = canReadMemberDocuments(session.profile, member);
    if (isMember || hasModulePermission(session.profile, 'voting', 'view')) items = await loadVotingArchive(q);
  } catch (error) {
    console.error('[clen/hlasovani/archiv]', error instanceof Error ? error.message : error);
    failed = true;
  }
  const allowed = isMember || hasModulePermission(session.profile, 'voting', 'view');
  const name = session.profile.full_name || session.profile.username || session.profile.email || '';
  const calendarVisible = (await getModuleAccess('calendar')) === 'ok';
  const fixed = { yes: dict.voting.yes, no: dict.voting.no, abstain: dict.voting.abstain };
  void fixed;

  return (
    <MemberShell active="hlasovani" name={name} email={session.profile.email ?? ''} isMember={isMember} votingVisible showDocuments={showDocuments} calendarVisible={calendarVisible} isStaff={isStaff(session.profile)} title={t.title} subtitle={t.subtitle}>
      <div className="space-y-6">
        <Link href={`/${lang}/clen/hlasovani`} className="text-xs font-black uppercase tracking-[0.12em] text-green-700 hover:underline dark:text-green-400">
          {t.back}
        </Link>
        <form method="get" className="flex flex-wrap items-end gap-3" role="search" aria-label={t.searchLabel}>
          <label className="min-w-[14rem] flex-1 text-[11px] font-black uppercase tracking-[0.12em] text-stone-700 dark:text-stone-300">
            {t.searchLabel}
            <input type="search" name="q" defaultValue={q} maxLength={100} className="mt-1 block w-full rounded-xl border-2 border-black bg-white px-3 py-2 text-sm font-bold text-black dark:border-white dark:bg-stone-950 dark:text-white" />
          </label>
          <button type="submit" className="inline-flex items-center gap-2 rounded-xl border-2 border-black px-4 py-2 text-[11px] font-black uppercase tracking-[0.1em] text-black hover:border-green-600 hover:text-green-700 dark:border-white dark:text-white dark:hover:border-green-500 dark:hover:text-green-400">
            <Search size={14} aria-hidden="true" />
            {t.search}
          </button>
        </form>

        {!allowed ? (
          <EmptyBox icon={Search} text={t.membersOnly} />
        ) : failed ? (
          <EmptyBox icon={Search} text={t.error} />
        ) : items.length === 0 ? (
          <EmptyBox icon={Search} text={q ? t.emptySearch : t.empty} />
        ) : (
          <ul className="space-y-5">
            {items.map((it) => (
              <li key={it.question.id} className="space-y-3 rounded-2xl border-2 border-black p-5 dark:border-white">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-[11px] font-black uppercase tracking-[0.12em] text-stone-600 dark:text-stone-400">
                      {pick(it.session as unknown as Record<string, unknown>, 'title', lang)}
                      {it.session.closed_at ? ` · ${formatDate(it.session.closed_at, lang)}` : ''}
                    </p>
                    <h2 className="text-lg font-extrabold text-black dark:text-white">{pick(it.question as unknown as Record<string, unknown>, 'title', lang)}</h2>
                  </div>
                  <span className={`inline-flex rounded-full border-2 px-3 py-1 text-[11px] font-black uppercase tracking-[0.12em] ${verdictTone[it.result.verdict]}`}>{dict.voting.verdicts[it.result.verdict]}</span>
                </div>
                {pick(it.question as unknown as Record<string, unknown>, 'description', lang) ? (
                  <p className="whitespace-pre-line text-sm font-medium text-stone-700 dark:text-stone-300">{pick(it.question as unknown as Record<string, unknown>, 'description', lang)}</p>
                ) : null}
                <ResultBars question={it.question} result={it.result} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </MemberShell>
  );
}
