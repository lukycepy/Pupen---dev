/* eslint-disable @next/next/no-img-element -- QR kód je lokálně vygenerované data URI */
import PerksCard from './PerksCard';
import RecommendCard from './RecommendCard';
import CalendarCard from './CalendarCard';
import KeepOffline from '@/app/components/pwa/KeepOffline';
import type { SiteModule } from '@/lib/content';
import type React from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import QRCode from 'qrcode';
import { CalendarDays, Clock, FileText, IdCard, Ticket, Users, Vote } from 'lucide-react';
import PageIntro, { EmptyBox, PageShell } from '@/app/components/content/PageIntro';
import { isStaff } from '@/lib/rbac';
import Notice from '@/app/components/ui/Notice';
import { getSessionUser, type AuthContext } from '@/lib/auth';
import { formatDate, pick } from '@/lib/content';
import { fmt } from '@/lib/format';
import { getDictionary, normalizeLocale } from '@/lib/get-dictionary';
import { memberCardPath, type DirectoryEntry, type MemberDocument, type MemberProfile } from '@/lib/members';
import {
  canReadMemberDocuments,
  getModuleVisibility,
  listMemberDocuments,
  listMyRegistrations,
  loadMemberCardToken,
  loadMemberExtras,
  loadMemberProfile,
  moduleVisibleFor,
  type MyRegistration,
} from '@/lib/members-server';
import { ensureModuleVisible } from '@/lib/module-page';
import { getPublicBaseUrl } from '@/lib/public-base-url';
import { getModuleAccess, getReaderSupabase } from '@/lib/public-content';
import { ticketPath } from '@/lib/registrations';
import MemberDocuments from './MemberDocuments';
import { parseMemberSection, type MemberSection } from '@/lib/member-sections';
import MemberShell from './MemberShell';
import ConsentCard from './ConsentCard';
import { countMeetingsAttended } from '@/lib/voting-server';
import EndMembershipCard from './EndMembershipCard';
import BirthdayCard from './BirthdayCard';
import CzuCard from './CzuCard';
import ShiftsCard from './ShiftsCard';
import NotificationBell from '@/app/components/admin-tools/NotificationBell';
import PreferencesCard from './PreferencesCard';
import SignInMethodsCard from './SignInMethodsCard';
import FeeCard from './FeeCard';
import MinutesList from './MinutesList';
import { loadMemberMinutes } from '@/lib/minutes-server';
import ProfileForm from './ProfileForm';
import OverviewExtras from './OverviewExtras';
import { listArticles } from '@/lib/public-content';
import AccountExtras from './AccountExtras';
import { loadBioAndAvatar, signAvatars } from '@/lib/avatars-server';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang } = await params;
  const dict = await getDictionary(lang);
  return { title: dict.memberPortal.metaTitle, robots: { index: false, follow: false } };
}

const sectionClass = 'space-y-5 rounded-2xl border-2 border-black bg-white p-5 sm:p-6 dark:border-white dark:bg-black';
const h2Class = 'flex items-center gap-3 text-lg font-extrabold tracking-tight text-black sm:text-xl dark:text-white';
const labelClass = 'block text-[11px] font-black uppercase tracking-[0.12em] text-stone-600 dark:text-stone-400';

/** Adresář přes RPC member_directory() s JWT uživatele (RLS, jen opt-in členové a sdílená pole). */
async function loadDirectory(): Promise<DirectoryEntry[]> {
  const supabase = await getReaderSupabase();
  if (!supabase) return [];
  try {
    const { data, error } = await supabase.rpc('member_directory').abortSignal(AbortSignal.timeout(4000));
    if (error) throw error;
    return Array.isArray(data) ? (data as DirectoryEntry[]) : [];
  } catch (error) {
    console.error('[clen] member_directory:', error instanceof Error ? error.message : error);
    return [];
  }
}

/**
 * Členský portál (MEM-001/008/010/011/012/020). Přístup: modul members není skrytý + přihlášený aktivní účet.
 * Data načítá server service rolí až po ověření session (pravidlo 7); adresář jde přes RLS funkci.
 * Ne-člen s účtem vidí stav „čeká na potvrzení“, své registrace a profil.
 */
export default async function MemberPortalPage({ params, searchParams }: { params: Promise<{ lang: string }>; searchParams: Promise<{ sekce?: string | string[] }> }) {
  const { lang: rawLang } = await params;
  const { sekce } = await searchParams;
  const lang = normalizeLocale(rawLang);
  const path = `/${lang}/clen`;
  await ensureModuleVisible('members', lang, path);
  const dict = await getDictionary(lang);
  const t = dict.memberPortal;

  let session: AuthContext | null = null;
  try {
    session = await getSessionUser();
  } catch (error) {
    console.error('[clen] Ověření session selhalo:', error instanceof Error ? error.message : error);
  }
  if (!session) redirect(`/${lang}/prihlaseni?next=${encodeURIComponent(path)}`);
  if (!session.profile.is_active) {
    return (
      <PageShell narrow>
        <PageIntro icon={IdCard} badge={t.badge} title={t.inactiveTitle} subtitle={t.inactiveText} />
      </PageShell>
    );
  }

  let member: MemberProfile | null = null;
  let registrations: MyRegistration[] = [];
  let documents: MemberDocument[] = [];
  let cardToken: string | null = null;
  let votingVisible = false;
  let extras: Awaited<ReturnType<typeof loadMemberExtras>> = { history: [], bylawsAccepted: false, endRequestedAt: null };
  let loadFailed = false;
  let meetingsAttended = 0;
  try {
    member = await loadMemberProfile(session.user.id);
    extras = await loadMemberExtras(session.user.id);
    meetingsAttended = await countMeetingsAttended(session.user.id);
    const isMember = member.is_member;
    const [regs, docs, token, votingVisibility] = await Promise.all([
      listMyRegistrations(session.user.id).catch((error) => {
        console.error('[clen] registrace:', error instanceof Error ? error.message : error);
        return [] as MyRegistration[];
      }),
      canReadMemberDocuments(session.profile, member) ? listMemberDocuments() : Promise.resolve([] as MemberDocument[]),
      isMember ? loadMemberCardToken(session.user.id) : Promise.resolve(null),
      getModuleVisibility('voting'),
    ]);
    registrations = regs;
    documents = docs;
    cardToken = token;
    votingVisible = moduleVisibleFor(session.profile, 'voting', votingVisibility);
  } catch (error) {
    console.error('[clen]', error instanceof Error ? error.message : error);
    loadFailed = true;
  }

  const isMember = member?.is_member === true;
  const directory = isMember ? await loadDirectory() : [];
  const avatars = await signAvatars(directory.map((m) => m.avatar_path));
  const name = session.profile.full_name || session.profile.username || session.profile.email || '';
  const qr = cardToken
    ? await QRCode.toDataURL(`${getPublicBaseUrl()}${memberCardPath(lang, cardToken)}`, { width: 480, margin: 2, errorCorrectionLevel: 'M', color: { dark: '#000000', light: '#ffffff' } }).catch(() => '')
    : '';

  const cardNumber = cardToken ? `P-${cardToken.replace(/[^a-z0-9]/gi, '').slice(0, 8).toUpperCase()}` : '';
  const canDocs = isMember || documents.length > 0;
  const calendarVisible = (await getModuleAccess('calendar')) === 'ok';
  const noticesVisible = (await getModuleAccess('newsletter' as SiteModule)) === 'ok';
  const officeVisible = (await getModuleAccess('office' as SiteModule)) === 'ok';
  const communityVisible = (await getModuleAccess('community' as SiteModule)) === 'ok';
  const shopVisible = (await getModuleAccess('shop' as SiteModule)) === 'ok';
  const financeVisible = (await getModuleAccess('finance' as SiteModule)) === 'ok';
  const newsVisible = (await getModuleAccess('news' as SiteModule)) === 'ok';
  const boardVisible = (await getModuleAccess('board' as SiteModule)) === 'ok';
  const suggestionsVisible = (await getModuleAccess('showcase' as SiteModule)) === 'ok';
  const minutesVisible = isMember && (await getModuleAccess('admintools' as SiteModule)) === 'ok';
  const requested = parseMemberSection(sekce);
  // Sekce, na kterou uživatel nemá nárok, spadne na přehled (žádné prázdné ani polofunkční obrazovky).
  const active: MemberSection =
    (requested === 'dokumenty' && !canDocs) || (requested === 'adresar' && !isMember) || (requested === 'zapisy' && !minutesVisible) || requested === 'hlasovani' ? 'prehled' : requested;
  const account = active === 'profil' ? await loadBioAndAvatar(session.user.id) : { bio: '', avatarUrl: null };

  return (
    <MemberShell
      active={active}
      name={name}
      email={session.profile.email ?? ''}
      isMember={isMember}
      votingVisible={votingVisible}
      showDocuments={canDocs}
      calendarVisible={calendarVisible}
      financeVisible={financeVisible}
      shopVisible={shopVisible}
      officeVisible={officeVisible}
      communityVisible={communityVisible}
      minutesVisible={minutesVisible}
      boardVisible={boardVisible}
      suggestionsVisible={suggestionsVisible}
      noticesVisible={noticesVisible}
      isStaff={isStaff(session.profile)}
      title={active === 'prehled' ? fmt(t.title, { name }) : t.sections[active]}
      subtitle={active === 'prehled' ? t.subtitle : undefined}
    >
      {loadFailed ? <Notice tone="error">{dict.admin.states.loadError}</Notice> : null}

      {active === 'prehled' ? (
        <>
          <OverviewExtras
            lang={lang}
            news={newsVisible ? await listArticles({ limit: 3 }) : []}
            member={isMember ? member : null}
            hasEvent={registrations.length > 0}
            attended={registrations.filter((r) => r.attended).length}
            t={t.overview}
          />
          {!isMember && !loadFailed ? (
            <section className="rounded-2xl border-2 border-amber-600 bg-amber-50 p-5 sm:p-6 dark:border-amber-400 dark:bg-amber-950">
              <h2 className="flex items-center gap-3 text-lg font-extrabold tracking-tight text-amber-950 dark:text-amber-50">
                <Clock size={20} aria-hidden="true" />
                {t.pendingTitle}
              </h2>
              <p className="mt-2 max-w-3xl text-sm font-medium text-amber-900 dark:text-amber-100">{t.pendingText}</p>
            </section>
          ) : null}

          {isMember && member ? (
            <section aria-labelledby="prukaz-title" className={sectionClass}>
              <h2 id="prukaz-title" className={h2Class}>
                <IdCard size={20} className="text-green-600 dark:text-green-400" aria-hidden="true" />
                {t.card.title}
              </h2>
              <div className="grid gap-6 md:grid-cols-[1fr_auto] md:items-center">
                <div className="rounded-2xl border-2 border-green-600 bg-green-600 p-6 text-white dark:border-green-500 dark:bg-green-500 dark:text-black">
                  <p className="text-[11px] font-black uppercase tracking-[0.2em]">{t.card.association}</p>
                  <p className="mt-5 text-2xl font-extrabold tracking-tight sm:text-3xl">{name}</p>
                  <dl className="mt-5 grid gap-4 sm:grid-cols-2">
                    <div>
                      <dt className="text-[11px] font-black uppercase tracking-[0.12em] opacity-80">{t.card.role}</dt>
                      <dd className="font-bold">{member.member_position || t.card.roleMember}</dd>
                    </div>
                    <div>
                      <dt className="text-[11px] font-black uppercase tracking-[0.12em] opacity-80">{t.card.since}</dt>
                      <dd className="font-bold">{member.member_since ? formatDate(member.member_since, lang, { dateStyle: 'long' }) : t.card.noSince}</dd>
                    </div>
                  </dl>
                  <p className="mt-5 inline-flex rounded-full border-2 border-white px-3 py-1 text-[11px] font-black uppercase tracking-[0.12em] dark:border-black">{t.card.valid}</p>
                </div>
                {qr ? <KeepOffline title={t.card.qrAlt} image={qr} /> : null}
                {qr ? (
                  <figure className="mx-auto w-full max-w-[20rem] space-y-3">
                    <img src={qr} alt={t.card.qrAlt} width={480} height={480} className="w-full rounded-xl border-2 border-black bg-white dark:border-white" />
                    <figcaption className="text-xs font-medium text-stone-600 dark:text-stone-300"><span className="block text-center font-mono text-base font-black tracking-widest text-black dark:text-white">{cardNumber}</span>{t.card.qrHint}</figcaption>
                  </figure>
                ) : null}
              </div>
            </section>
          ) : null}

          <div className="grid gap-4 md:grid-cols-2">
            {votingVisible ? (
              <QuickLink href={`/${lang}/clen/hlasovani`} icon={<Vote size={20} aria-hidden="true" />} title={t.votingCta.title} text={t.votingCta.text} />
            ) : null}
            <QuickLink
              href={`/${lang}/clen?sekce=vstupenky`}
              icon={<Ticket size={20} aria-hidden="true" />}
              title={t.events.title}
              text={registrations.length ? `${fmt(t.counts.tickets, { count: registrations.length })}${registrations.some((r) => r.attended) ? ` · ${fmt(t.counts.attended, { count: registrations.filter((r) => r.attended).length })}` : ''}` : t.events.empty}
            />
            {canDocs ? (
              <QuickLink
                href={`/${lang}/clen?sekce=dokumenty`}
                icon={<FileText size={20} aria-hidden="true" />}
                title={t.documents.title}
                text={documents.length ? fmt(t.counts.documents, { count: documents.length }) : t.documents.empty}
              />
            ) : null}
            {isMember ? (
              <QuickLink href={`/${lang}/clen?sekce=adresar`} icon={<Users size={20} aria-hidden="true" />} title={t.directory.title} text={t.directory.hint} />
            ) : null}
          </div>
        </>
      ) : null}

      {active === 'vstupenky' ? (
        <section aria-label={t.events.title} className="space-y-4">
          {registrations.length === 0 ? (
            <EmptyBox icon={CalendarDays} text={t.events.empty} />
          ) : (
            <div className="overflow-x-auto rounded-2xl border-2 border-black dark:border-white">
              <table className="w-full min-w-[36rem] text-left text-sm">
                <thead>
                  <tr className="border-b-2 border-black text-[11px] font-black uppercase tracking-[0.12em] text-stone-600 dark:border-white dark:text-stone-300">
                    <th scope="col" className="px-5 py-3">{t.events.colEvent}</th>
                    <th scope="col" className="px-4 py-3">{t.events.colDate}</th>
                    <th scope="col" className="px-4 py-3">{t.events.colStatus}</th>
                    <th scope="col" className="px-5 py-3 text-right">{t.events.ticket}</th>
                  </tr>
                </thead>
                <tbody>
                  {registrations.map((r) => {
                    const title = r.event ? pick(r.event as unknown as Record<string, unknown>, 'title', lang) : '';
                    return (
                      <tr key={r.id} className="border-b border-stone-200 last:border-0 dark:border-stone-800">
                        <td className="px-5 py-3 font-bold text-black dark:text-white">{title}</td>
                        <td className="px-4 py-3 font-medium text-stone-700 dark:text-stone-300">
                          {r.event ? <time dateTime={r.event.starts_at}>{formatDate(r.event.starts_at, lang, { dateStyle: 'medium', timeStyle: 'short' })}</time> : null}
                        </td>
                        <td className="px-4 py-3 text-xs font-black uppercase tracking-[0.08em] text-green-700 dark:text-green-400">
                          {(dict.taxonomy.registrationStatuses as Record<string, string>)[r.status] ?? r.status} · {(dict.taxonomy.paymentStatuses as Record<string, string>)[r.payment_status] ?? r.payment_status}
                        </td>
                        <td className="px-5 py-3 text-right">
                          <Link
                            href={ticketPath(lang, r.ticket_token)}
                            aria-label={fmt(t.events.ticketLabel, { title })}
                            className="inline-flex items-center gap-2 rounded-xl border-2 border-black bg-white px-3 py-1.5 text-[11px] font-black uppercase tracking-[0.1em] text-black transition hover:border-green-600 hover:bg-green-600 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500 dark:border-white dark:bg-black dark:text-white dark:hover:border-green-500 dark:hover:bg-green-500 dark:hover:text-black"
                          >
                            <Ticket size={14} aria-hidden="true" />
                            {t.events.ticket}
                          </Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}

      {active === 'zapisy' ? <MinutesList items={await loadMemberMinutes(isStaff(session.profile))} t={t.minutes} lang={lang} /> : null}

      {active === 'dokumenty' ? (
        <section aria-label={t.documents.title} className="space-y-4">
          <Notice tone="info">{t.documents.hint}</Notice>
          <MemberDocuments documents={documents} />
        </section>
      ) : null}

      {active === 'profil' ? (
        <section aria-label={t.profile.title} className={sectionClass}>
          <p className="text-sm font-medium text-stone-600 dark:text-stone-300">{t.profile.hint}</p>
          {member ? <ProfileForm initial={member} isMember={isMember} bio={account.bio} /> : null}
          <FeeCard />
          <PreferencesCard />
          <SignInMethodsCard />
          <AccountExtras email={session.profile.email ?? ''} avatarUrl={account.avatarUrl} />
          {member && member.membership_status !== 'applicant' ? (
            <p className="text-sm font-bold text-black dark:text-white">
              {t.profile.statusLabel}: {t.profile.statuses[member.membership_status]}
              {member.membership_status === 'paused' && member.paused_until ? ` · ${fmt(t.profile.pausedUntil, { date: formatDate(member.paused_until, lang) })}` : ''}
            </p>
          ) : null}
          {isMember && meetingsAttended > 0 ? <p className="text-sm font-bold text-black dark:text-white">{fmt(t.profile.meetingsAttended, { count: meetingsAttended })}</p> : null}
          {isMember ? <ConsentCard accepted={extras.bylawsAccepted} /> : null}
          {isMember ? <BirthdayCard /> : null}
          <NotificationBell />
          <ShiftsCard />
          <CalendarCard />
          <RecommendCard />
          <PerksCard />
          <CzuCard />
          {isMember ? <EndMembershipCard requestedAt={extras.endRequestedAt} /> : null}
          {extras.history.length ? (
            <div className="space-y-2 rounded-2xl border-2 border-black p-5 dark:border-white">
              <h3 className="text-sm font-black uppercase tracking-[0.12em] text-black dark:text-white">{t.profile.historyTitle}</h3>
              <ul className="space-y-1 text-sm font-medium text-stone-700 dark:text-stone-300">
                {extras.history.map((h) => (
                  <li key={h.id}>
                    <span className="font-bold text-black dark:text-white">{h.position}</span> · {formatDate(h.start_date, lang)} – {h.end_date ? formatDate(h.end_date, lang) : t.profile.historyNow}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </section>
      ) : null}

      {active === 'adresar' ? (
        <section aria-label={t.directory.title} className="space-y-4">
          <p className="text-sm font-medium text-stone-600 dark:text-stone-300">{t.directory.hint}</p>
          {directory.some((m) => m.member_position) ? (
            <a href="/api/members/committee" download className="inline-flex items-center gap-2 rounded-xl border-2 border-black px-4 py-2 text-[11px] font-black uppercase tracking-[0.1em] text-black hover:border-green-600 hover:text-green-700 dark:border-white dark:text-white dark:hover:border-green-500 dark:hover:text-green-400">
              {t.directory.committeeVcf}
            </a>
          ) : null}
          {!member?.directory_visible ? (
            <Notice tone="info">
              {t.directory.selfHidden}{' '}
              <Link href={`/${lang}/clen?sekce=profil`} className="font-black underline underline-offset-4">
                {t.sections.profil}
              </Link>
            </Notice>
          ) : null}
          {directory.length === 0 ? (
            <EmptyBox icon={Users} text={t.directory.empty} />
          ) : (
            <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {directory.map((m) => (
                <li key={m.id} className="space-y-2 rounded-2xl border-2 border-black p-4 dark:border-white">
                  {m.avatar_path && avatars.get(m.avatar_path) ? (
                    <img src={avatars.get(m.avatar_path)} alt="" width={64} height={64} className="rounded-xl border-2 border-black dark:border-white" />
                  ) : null}
                  <p className="font-extrabold text-black dark:text-white">{m.full_name}</p>
                  {m.bio ? <p className="whitespace-pre-line text-sm font-medium text-stone-700 dark:text-stone-300">{m.bio}</p> : null}
                  {m.member_position ? <p className="text-xs font-black uppercase tracking-[0.12em] text-green-700 dark:text-green-400">{m.member_position}</p> : null}
                  {m.study_program || m.study_year ? (
                    <p className="text-sm font-medium text-stone-700 dark:text-stone-300">
                      {[m.study_program, m.study_year ? fmt(t.directory.year, { year: m.study_year }) : null].filter(Boolean).join(' · ')}
                    </p>
                  ) : null}
                  {m.email ? (
                    <p className="text-sm">
                      <span className={labelClass}>{t.directory.email}</span>
                      <a href={`mailto:${m.email}`} className="break-all font-bold text-green-700 underline-offset-4 hover:underline dark:text-green-400">
                        {m.email}
                      </a>
                    </p>
                  ) : null}
                  {m.phone ? (
                    <p className="text-sm">
                      <span className={labelClass}>{t.directory.phone}</span>
                      <a href={`tel:${m.phone.replace(/[^+0-9]/g, '')}`} className="font-bold text-green-700 underline-offset-4 hover:underline dark:text-green-400">
                        {m.phone}
                      </a>
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}
    </MemberShell>
  );
}

function QuickLink({ href, icon, title, text }: { href: string; icon: React.ReactNode; title: string; text: string }) {
  return (
    <Link
      href={href}
      className="group flex items-start gap-4 rounded-2xl border-2 border-black bg-white p-5 transition hover:border-green-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500 dark:border-white dark:bg-black dark:hover:border-green-500"
    >
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-green-600 text-white dark:bg-green-500 dark:text-black">{icon}</span>
      <span className="min-w-0">
        <span className="block font-extrabold text-black group-hover:text-green-700 dark:text-white dark:group-hover:text-green-400">{title}</span>
        <span className="mt-1 block text-sm font-medium text-stone-600 dark:text-stone-300">{text}</span>
      </span>
    </Link>
  );
}
