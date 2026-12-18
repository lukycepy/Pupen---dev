/* eslint-disable @next/next/no-img-element -- QR kódy jsou lokálně vygenerované data URI */
import { shopOrderToken } from '@/lib/shop-tickets';
import { cardEnabled } from '@/lib/payments-server';
import CardPayButton from '@/app/components/payments/CardPayButton';
import { appleWalletEnabled } from '@/lib/apple-wallet';
import { walletLink } from '@/lib/wallet';
import PhotoUpload from './PhotoUpload';
import { visibleShowcase } from '@/lib/showcase-server';
import KeepOffline from '@/app/components/pwa/KeepOffline';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import QRCode from 'qrcode';
import { CalendarDays, CheckCircle2, Clock, CreditCard, ExternalLink, MapPin, Video, Ticket as TicketIcon, XCircle } from 'lucide-react';
import { PageShell } from '@/app/components/content/PageIntro';
import Notice from '@/app/components/ui/Notice';
import { formatDate, isFuture, pick } from '@/lib/content';
import { fmt } from '@/lib/format';
import { getDictionary, normalizeLocale } from '@/lib/get-dictionary';
import { ensureModuleVisible } from '@/lib/module-page';
import { getPublicBaseUrl } from '@/lib/public-base-url';
import { TICKET_TOKEN_RE, formatCzk, ticketPath } from '@/lib/registrations';
import { getTicketByToken, hasEventFeedback, type Ticket } from '@/lib/registrations-server';
import { buildPaymentSpayd, formatIban, isValidIban } from '@/lib/spayd';
import CancelTicketButton from './CancelTicketButton';
import ConfirmSeatButton from './ConfirmSeatButton';
import FeedbackForm from './FeedbackForm';
import TransferForm from './TransferForm';
import TransferLink from './TransferLink';
import { pendingTransfer } from '@/lib/ticket-transfer-server';
import BlockSignups from './BlockSignups';
import { loadBlocksWithCounts } from '@/lib/event-program-server';
import { DEFAULT_EXTRAS, canCertificate, canTransfer } from '@/lib/event-extras';
import { loadEventExtrasAdmin } from '@/lib/event-extras-server';

export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ lang: string; token: string }> };

/** Vstupenka je tajná: nikdy do vyhledávačů a odkaz se neposílá dál v hlavičce Referer. */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang } = await params;
  const dict = await getDictionary(lang);
  return { title: dict.ticketPage.metaTitle, robots: { index: false, follow: false }, referrer: 'no-referrer' };
}

async function loadTicket(token: string): Promise<Ticket | null> {
  if (!TICKET_TOKEN_RE.test(token)) return null;
  try {
    return await getTicketByToken(token);
  } catch (error) {
    // Build ani render nesmí padat na chybějící tabulce nebo nedostupné DB (pravidlo 8).
    console.error('[vstupenka]', error instanceof Error ? error.message : error);
    return null;
  }
}

/**
 * Vstupenka (EVT-007/010/016, FIN-003). Přístup jen přes tajný token; data načítá server service rolí
 * (lib/registrations-server.ts) a ven jdou jen bezpečná pole dané vstupenky (bez e-mailu a telefonu).
 * QR vstupenky i SPAYD QR platby se generují lokálně (CUST-005).
 */
export default async function TicketPage({ params }: Props) {
  const { lang: rawLang, token } = await params;
  const lang = normalizeLocale(rawLang);
  await ensureModuleVisible('events', lang, ticketPath(lang, token));
  const ticket = await loadTicket(token);
  if (!ticket) notFound();

  const dict = await getDictionary(lang);
  const t = dict.ticketPage;
  const event = ticket.event;
  const title = pick(event as unknown as Record<string, unknown>, 'title', lang);
  const started = !isFuture(event.starts_at);
  const valid = ticket.status === 'confirmed';
  const walletUrl = valid ? walletLink({ kind: 'ticket', id: `ticket_${ticket.id}`, title: ticket.event.title_cs, subtitle: 'Vstupenka', barcode: ticket.ticket_token }, getPublicBaseUrl()) : null;
  const canUpload = valid && new Date(ticket.event.starts_at) < new Date() && !!(await visibleShowcase());
  const needsPayment = ticket.status === 'pending_payment' && ticket.amount_czk > 0;
  const shopOrder = needsPayment ? await shopOrderToken(ticket.id) : null;
  const card = needsPayment && !shopOrder && (await cardEnabled());
  const mustConfirm = !!ticket.confirm_by && !ticket.confirmed_at && ticket.status !== 'cancelled' && ticket.status !== 'waitlist' && ticket.payment_status !== 'paid' && isFuture(ticket.confirm_by);
  const askFeedback = valid && event.feedback_enabled && started && !(await hasEventFeedback(ticket.id).catch(() => true));
  const iban = event.payment_iban && isValidIban(event.payment_iban) ? event.payment_iban : null;
  // Potvrzení o účasti a předání vstupenky (EVT-046/047): jen se zapnutou volbou akce; chyba = vypnuto.
  const extras = await loadEventExtrasAdmin(event.id).catch(() => DEFAULT_EXTRAS);
  const blocks =
    ticket.status === 'confirmed' || ticket.status === 'pending_payment'
      ? (await loadBlocksWithCounts(event.id, ticket.id).catch(() => [])).filter((b) => b.signup).map((b) => ({ ...b, started: !isFuture(b.starts_at) }))
      : [];

  const qrOptions = { width: 640, margin: 2, errorCorrectionLevel: 'M' as const, color: { dark: '#000000', light: '#ffffff' } };
  const ticketQr = valid ? await QRCode.toDataURL(`${getPublicBaseUrl()}${ticketPath(lang, ticket.ticket_token)}`, qrOptions).catch(() => '') : '';
  const spayd = needsPayment && iban ? buildPaymentSpayd({ iban, amount: ticket.amount_czk, variableSymbol: ticket.variable_symbol, message: `${title} ${ticket.full_name}` }) : '';
  const paymentQr = spayd ? await QRCode.toDataURL(spayd, qrOptions).catch(() => '') : '';

  const row = 'flex items-start gap-3 text-sm font-bold text-black dark:text-white';
  const label = 'block text-[11px] font-black uppercase tracking-[0.12em] text-stone-600 dark:text-stone-400';

  return (
    <PageShell>
      <div className="mx-auto w-full max-w-2xl space-y-6">
        <header className="space-y-3">
          <p className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-green-700 dark:text-green-400">
            <TicketIcon size={16} aria-hidden="true" />
            {t.badge}
          </p>
          <h1 className="text-3xl font-extrabold tracking-tight text-black sm:text-4xl dark:text-white">{title}</h1>
        </header>

        <section className="space-y-4 rounded-[2rem] border-2 border-black p-6 dark:border-white">
          <p className={row}>
            <CalendarDays size={18} className="mt-0.5 shrink-0 text-green-600 dark:text-green-400" aria-hidden="true" />
            <span>
              <span className={label}>{t.when}</span>
              <time dateTime={event.starts_at}>{formatDate(event.starts_at, lang, { dateStyle: 'full', timeStyle: 'short' })}</time>
            </span>
          </p>
          {event.location_name || event.location_address ? (
            <p className={row}>
              <MapPin size={18} className="mt-0.5 shrink-0 text-green-600 dark:text-green-400" aria-hidden="true" />
              <span>
                <span className={label}>{t.where}</span>
                {[event.location_name, event.location_address].filter(Boolean).join(', ')}
              </span>
            </p>
          ) : null}
          <dl className="grid gap-4 sm:grid-cols-3">
            <div>
              <dt className={label}>{t.attendee}</dt>
              <dd className="font-bold text-black dark:text-white">{ticket.full_name}</dd>
            </div>
            <div>
              <dt className={label}>{t.status}</dt>
              <dd className="font-bold text-black dark:text-white">{dict.taxonomy.registrationStatuses[ticket.status]}</dd>
            </div>
            <div>
              <dt className={label}>{t.payment}</dt>
              <dd className="font-bold text-black dark:text-white">
                {dict.taxonomy.paymentStatuses[ticket.payment_status]}
                {ticket.amount_czk > 0 ? ` · ${formatCzk(ticket.amount_czk, lang)}` : ''}
              </dd>
            </div>
            {ticket.seats > 1 ? (
              <div>
                <dt className={label}>{t.seats}</dt>
                <dd className="font-bold text-black dark:text-white">
                  {ticket.seats}
                  {ticket.team_name ? ` · ${ticket.team_name}` : ''}
                  {ticket.guest_names ? ` · ${ticket.guest_names}` : ''}
                </dd>
              </div>
            ) : null}
          </dl>
          {event.visibility === 'public' && event.status !== 'draft' ? (
            <Link href={`/${lang}/akce/${event.slug}`} className="inline-block text-xs font-black uppercase tracking-[0.12em] text-green-700 hover:underline dark:text-green-400">
              {t.eventLink}
            </Link>
          ) : null}
        </section>

        {ticket.promoted_at && ticket.status !== 'cancelled' ? <Notice tone="success">{t.promoted}</Notice> : null}

        {mustConfirm && ticket.confirm_by ? (
          <section className="space-y-3 rounded-[2rem] border-2 border-amber-600 p-6 dark:border-amber-400">
            <h2 className="text-xl font-extrabold text-black dark:text-white">{t.confirmTitle}</h2>
            <p className="text-sm font-medium text-stone-700 dark:text-stone-300">{fmt(t.confirmHint, { date: formatDate(ticket.confirm_by, lang, { dateStyle: 'medium', timeStyle: 'short' }) })}</p>
            <ConfirmSeatButton token={ticket.ticket_token} />
          </section>
        ) : null}

        {valid && event.registration_rules.online && event.online_url ? (
          <section className="space-y-3 rounded-[2rem] border-2 border-black p-6 dark:border-white">
            <h2 className="flex items-center gap-2 text-xl font-extrabold text-black dark:text-white">
              <Video size={22} className="text-green-600 dark:text-green-400" aria-hidden="true" />
              {t.onlineTitle}
            </h2>
            <p className="text-sm font-medium text-stone-700 dark:text-stone-300">{t.onlineHint}</p>
            <a href={event.online_url} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-2 rounded-xl border-2 border-black bg-green-600 px-5 py-3 text-sm font-extrabold text-white hover:bg-green-700 dark:border-white dark:bg-green-500 dark:text-black dark:hover:bg-green-400">
              <ExternalLink size={16} aria-hidden="true" />
              {t.onlineOpen}
            </a>
          </section>
        ) : null}

        {valid ? (
          <section aria-labelledby="ticket-qr" className="space-y-4 rounded-[2rem] border-2 border-green-600 p-6 text-center dark:border-green-500">
            <h2 id="ticket-qr" className="flex items-center justify-center gap-2 text-xl font-extrabold text-black dark:text-white">
              <CheckCircle2 size={22} className="text-green-600 dark:text-green-400" aria-hidden="true" />
              {t.validTitle}
            </h2>
            <KeepOffline title={t.qrAlt} image={ticketQr} />
            {ticketQr ? <img src={ticketQr} alt={t.qrAlt} width={320} height={320} className="mx-auto w-full max-w-xs rounded-2xl border-2 border-black bg-white p-2 dark:border-white" /> : null}
            {ticket.checked_in_at ? (
              <p className="text-sm font-bold text-green-700 dark:text-green-400">{fmt(t.checkedIn, { date: formatDate(ticket.checked_in_at, lang) })}</p>
            ) : (
              <p className="text-sm font-medium text-stone-600 dark:text-stone-400">{t.validHint}</p>
            )}
            {ticket.variable_symbol ? <p className="font-mono text-xs text-stone-500 dark:text-stone-400">{ticket.variable_symbol}</p> : null}
          </section>
        ) : null}

        {askFeedback ? (
          <section className="space-y-3 rounded-[2rem] border-2 border-green-600 p-6 dark:border-green-500">
            <h2 className="text-xl font-extrabold text-black dark:text-white">{t.feedback.title}</h2>
            <p className="text-sm font-medium text-stone-700 dark:text-stone-300">{t.feedback.hint}</p>
            <FeedbackForm token={ticket.ticket_token} />
          </section>
        ) : null}

        {canUpload ? <PhotoUpload token={ticket.ticket_token} /> : null}

        {valid && appleWalletEnabled() ? (
          <a href={`/api/public/tickets/${ticket.ticket_token}/apple`} className="block rounded-xl border-2 border-black px-4 py-3 text-center text-sm font-bold text-black dark:border-white dark:text-white">{dict.perksPage.appleWallet}</a>
        ) : null}

        {walletUrl ? (
          <a href={walletUrl} target="_blank" rel="noopener noreferrer" className="block rounded-xl border-2 border-black px-4 py-3 text-center text-sm font-bold text-black dark:border-white dark:text-white">{dict.perksPage.wallet}</a>
        ) : null}

        {needsPayment ? (
          <section aria-labelledby="ticket-pay" className="space-y-4 rounded-[2rem] border-2 border-amber-600 p-6 dark:border-amber-400">
            <h2 id="ticket-pay" className="flex items-center gap-2 text-xl font-extrabold text-black dark:text-white">
              <CreditCard size={22} className="text-amber-600 dark:text-amber-400" aria-hidden="true" />
              {t.payTitle}
            </h2>
            {card ? <CardPayButton kind="registration" token={ticket.ticket_token} lang={lang} label={dict.paymentsPage.payCard} error={dict.paymentsPage.error} /> : null}
            {shopOrder ? (
              <Link href={`/${lang}/eshop/objednavka/${shopOrder}`} className="block font-bold text-black underline dark:text-white">{dict.paymentsPage.inOrder}</Link>
            ) : iban ? (
              <div className="grid gap-6 sm:grid-cols-[14rem_1fr] sm:items-center">
                {paymentQr ? <img src={paymentQr} alt={t.payQrAlt} width={224} height={224} className="mx-auto w-full max-w-[14rem] rounded-2xl border-2 border-black bg-white p-2 dark:border-white" /> : null}
                <dl className="space-y-3">
                  <div>
                    <dt className={label}>{t.amount}</dt>
                    <dd className="text-2xl font-extrabold text-black dark:text-white">{formatCzk(ticket.amount_czk, lang)}</dd>
                  </div>
                  <div>
                    <dt className={label}>{t.account}</dt>
                    <dd className="break-all font-mono text-sm font-bold text-black dark:text-white">{formatIban(iban)}</dd>
                  </div>
                  {ticket.variable_symbol ? (
                    <div>
                      <dt className={label}>{t.variableSymbol}</dt>
                      <dd className="font-mono text-lg font-bold text-black dark:text-white">{ticket.variable_symbol}</dd>
                    </div>
                  ) : null}
                </dl>
              </div>
            ) : (
              <Notice tone="info">{t.payMissing}</Notice>
            )}
            <p className="text-sm font-medium text-stone-700 dark:text-stone-300">{t.payHint}</p>
          </section>
        ) : null}

        {ticket.status === 'waitlist' ? (
          <section className="space-y-2 rounded-[2rem] border-2 border-black p-6 dark:border-white">
            <h2 className="flex items-center gap-2 text-xl font-extrabold text-black dark:text-white">
              <Clock size={22} className="text-green-600 dark:text-green-400" aria-hidden="true" />
              {t.waitlistTitle}
            </h2>
            <p className="text-sm font-medium text-stone-700 dark:text-stone-300">{t.waitlistHint}</p>
          </section>
        ) : null}

        {ticket.status === 'cancelled' ? (
          <section className="space-y-2 rounded-[2rem] border-2 border-red-600 p-6 dark:border-red-500">
            <h2 className="flex items-center gap-2 text-xl font-extrabold text-black dark:text-white">
              <XCircle size={22} className="text-red-600 dark:text-red-400" aria-hidden="true" />
              {t.cancelledTitle}
            </h2>
            <p className="text-sm font-medium text-stone-700 dark:text-stone-300">{t.cancelledHint}</p>
            {ticket.payment_status === 'paid' ? (
              <p className="text-sm font-medium text-stone-700 dark:text-stone-300">
                {ticket.refund_due_czk === null ? t.refundHint : ticket.refund_due_czk > 0 ? fmt(t.refundAmount, { amount: formatCzk(Number(ticket.refund_due_czk), lang) }) : t.refundNone}
              </p>
            ) : null}
          </section>
        ) : null}

        {ticket.status !== 'cancelled' && !ticket.checked_in_at ? (
          started ? (
            <Notice tone="info">{t.cancelTooLate}</Notice>
          ) : (
            <CancelTicketButton token={ticket.ticket_token} paid={ticket.payment_status === 'paid'} />
          )
        ) : null}

        {blocks.length ? <BlockSignups token={ticket.ticket_token} blocks={blocks} /> : null}

        {canCertificate(ticket, extras) ? (
          <Link href={`${ticketPath(lang, ticket.ticket_token)}/potvrzeni`} className="inline-block text-xs font-black uppercase tracking-[0.12em] text-green-700 hover:underline dark:text-green-400">
            {t.certificate.link}
          </Link>
        ) : null}

        {canTransfer(ticket, extras) ? <TransferLink token={ticket.ticket_token} pendingUntil={(await pendingTransfer(ticket.id).catch(() => null))?.expiresAt ?? null} /> : null}
        {canTransfer(ticket, extras) ? <TransferForm token={ticket.ticket_token} /> : null}

        <p className="text-center text-xs font-medium text-stone-500 dark:text-stone-400">{t.keepPrivate}</p>
      </div>
    </PageShell>
  );
}
