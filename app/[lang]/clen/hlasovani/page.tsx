import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getSessionUser, type AuthContext } from '@/lib/auth';
import { getDictionary, normalizeLocale } from '@/lib/get-dictionary';
import { canReadMemberDocuments, loadMemberProfile } from '@/lib/members-server';
import { getModuleAccess } from '@/lib/public-content';
import { ensureModuleVisible } from '@/lib/module-page';
import { isStaff } from '@/lib/rbac';
import MemberShell from '../MemberShell';
import VotingBooth from './VotingBooth';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang } = await params;
  const dict = await getDictionary(lang);
  return { title: dict.votingPage.metaTitle, robots: { index: false, follow: false } };
}

/**
 * Hlasovací kabina člena (VOT-001/002/003/040). Viditelnost hlídá modul voting (CUST-001), data i zápis
 * jdou přes /api/voting/* (requireUser + viditelnost modulu, hlas zapisuje jen SQL cast_vote()).
 */
export default async function VotingPage({ params }: { params: Promise<{ lang: string }> }) {
  const { lang: rawLang } = await params;
  const lang = normalizeLocale(rawLang);
  const path = `/${lang}/clen/hlasovani`;
  await ensureModuleVisible('voting', lang, path);
  let session: AuthContext | null = null;
  try {
    session = await getSessionUser();
  } catch (error) {
    console.error('[clen/hlasovani]', error instanceof Error ? error.message : error);
  }
  if (!session) redirect(`/${lang}/prihlaseni?next=${encodeURIComponent(path)}`);
  const dict = await getDictionary(lang);

  // Pro navigaci portálu stačí vědět, zda je uživatel člen; chyba DB = ne-člen (kabina si data dotáhne z API).
  let isMember = false;
  let showDocuments = false;
  try {
    const member = await loadMemberProfile(session.user.id);
    isMember = member.is_member && session.profile.is_active;
    showDocuments = canReadMemberDocuments(session.profile, member);
  } catch (error) {
    console.error('[clen/hlasovani]', error instanceof Error ? error.message : error);
  }
  const name = session.profile.full_name || session.profile.username || session.profile.email || '';
  const calendarVisible = (await getModuleAccess('calendar')) === 'ok';

  return (
    <MemberShell
      active="hlasovani"
      name={name}
      email={session.profile.email ?? ''}
      isMember={isMember}
      votingVisible
      showDocuments={showDocuments}
      calendarVisible={calendarVisible}
      isStaff={isStaff(session.profile)}
      title={dict.votingPage.title}
      subtitle={dict.votingPage.subtitle}
    >
      <VotingBooth />
      <p className="pt-4">
        <Link href={`/${lang}/clen/hlasovani/archiv`} className="text-xs font-black uppercase tracking-[0.12em] text-green-700 hover:underline dark:text-green-400">
          {dict.votingPage.archive.link}
        </Link>
      </p>
    </MemberShell>
  );
}
