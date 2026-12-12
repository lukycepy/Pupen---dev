import crypto from 'node:crypto';
import { getPublicBaseUrl } from '@/lib/public-base-url';
import { buildSignedTicketValidateUrl } from '@/lib/tickets/signing';
import { ticketTypeLabel, type TicketBundle } from '@/lib/tickets/ticket-lookup';
import { GOOGLE_WALLET_ENV, getGoogleWalletStatus, loadGoogleServiceAccount } from './config';
import { WalletNotConfiguredError } from './apple';
import type { MemberCardData } from './member-card';

/**
 * Google Wallet „Save to Google Wallet“: podepsaný JWT (RS256 přes vestavěné Node `crypto`,
 * service account) → `https://pay.google.com/gp/v/save/<jwt>`. Třída i objekt se vytvoří
 * přímo z JWT – není potřeba volat placené ani jiné Wallet REST API.
 * Typy: `eventTicketObject` (vstupenka) a `genericObject` (členská karta).
 */

const b64url = (input: Buffer | string) => Buffer.from(input).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
const idPart = (value: string) => value.replace(/[^A-Za-z0-9._-]/g, '_');
const issuer = () => String(process.env[GOOGLE_WALLET_ENV.issuerId] || '').trim();

function localized(value: string, lang: 'cs' | 'en') {
  return { defaultValue: { language: lang === 'en' ? 'en' : 'cs', value: value || '—' } };
}

export function buildGoogleWalletPayload(bundle: TicketBundle, lang: 'cs' | 'en') {
  const issuerId = issuer();
  const title = (lang === 'en' && bundle.event.titleEn) || bundle.event.title || 'Pupen';
  const location = (lang === 'en' && bundle.event.locationEn) || bundle.event.location || '—';
  const classId = `${issuerId}.pupen_event_${idPart(bundle.event.id)}`;
  const base = getPublicBaseUrl();
  const start = bundle.event.date ? new Date(bundle.event.date) : null;
  const end = bundle.event.endDate ? new Date(bundle.event.endDate) : null;

  return {
    eventTicketClasses: [
      {
        id: classId,
        issuerName: 'Studentský spolek Pupen, z.s.',
        reviewStatus: 'UNDER_REVIEW',
        eventName: localized(title, lang),
        venue: { name: localized(location, lang), address: localized(location, lang) },
        ...(start && !Number.isNaN(start.getTime())
          ? { dateTime: { start: start.toISOString(), ...(end && !Number.isNaN(end.getTime()) ? { end: end.toISOString() } : {}) } }
          : {}),
        logo: { sourceUri: { uri: `${base}/logo.png` }, contentDescription: localized('Pupen', lang) },
        hexBackgroundColor: '#059669',
        homepageUri: { uri: `${base}/${lang}/akce/${bundle.event.id}`, description: lang === 'en' ? 'Event detail' : 'Detail akce' },
      },
    ],
    eventTicketObjects: [
      {
        id: `${issuerId}.pupen_ticket_${idPart(bundle.rsvp.id)}`,
        classId,
        state: bundle.rsvp.status === 'cancelled' ? 'INACTIVE' : 'ACTIVE',
        ticketHolderName: bundle.rsvp.name || bundle.rsvp.email,
        ticketNumber: bundle.token,
        ticketType: localized(ticketTypeLabel(bundle, lang), lang),
        barcode: { type: 'QR_CODE', value: buildSignedTicketValidateUrl(bundle.token, lang), alternateText: bundle.token },
        hexBackgroundColor: '#059669',
      },
    ],
  };
}

export function buildGoogleMemberCardPayload(card: MemberCardData, lang: 'cs' | 'en') {
  const issuerId = issuer();
  const base = getPublicBaseUrl();
  const cs = lang !== 'en';
  return {
    genericClasses: [{ id: `${issuerId}.pupen_member_card` }],
    genericObjects: [
      {
        id: `${issuerId}.pupen_member_${idPart(card.userId)}`,
        classId: `${issuerId}.pupen_member_card`,
        state: card.active ? 'ACTIVE' : 'INACTIVE',
        cardTitle: localized(cs ? 'Členská karta Pupen' : 'Pupen membership card', lang),
        header: localized(card.name, lang),
        subheader: localized(cs ? 'Člen' : 'Member', lang),
        logo: { sourceUri: { uri: `${base}/logo.png` }, contentDescription: localized('Pupen', lang) },
        hexBackgroundColor: '#059669',
        textModulesData: [
          { id: 'status', header: cs ? 'Stav' : 'Status', body: card.statusLabel[lang] },
          { id: 'role', header: 'Role', body: card.role || (cs ? 'Člen' : 'Member') },
          { id: 'no', header: cs ? 'Číslo člena' : 'Member no.', body: card.memberNo || '—' },
          { id: 'valid', header: cs ? 'Platnost do' : 'Valid until', body: card.validUntil ? new Date(card.validUntil).toLocaleDateString(cs ? 'cs-CZ' : 'en-GB') : '—' },
        ],
        barcode: { type: 'QR_CODE', value: card.verifyUrl, alternateText: card.memberNo || card.userId.slice(0, 8) },
        ...(card.validUntil ? { validTimeInterval: { end: { date: new Date(card.validUntil).toISOString() } } } : {}),
      },
    ],
  };
}

/** Podepíše payload a vrátí Save URL. Bez konfigurace vyhodí WalletNotConfiguredError. */
export function signGoogleSaveUrl(payload: Record<string, unknown>) {
  const status = getGoogleWalletStatus();
  const account = loadGoogleServiceAccount();
  if (!status.configured || !account) throw new WalletNotConfiguredError('google', [...status.missing, ...status.problems]);
  const header = { alg: 'RS256', typ: 'JWT' };
  const claims = { iss: account.clientEmail, aud: 'google', typ: 'savetowallet', iat: Math.floor(Date.now() / 1000), origins: [getPublicBaseUrl()], payload };
  const unsigned = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(claims))}`;
  const signature = crypto.createSign('RSA-SHA256').update(unsigned).sign(account.privateKey);
  return `https://pay.google.com/gp/v/save/${unsigned}.${b64url(signature)}`;
}

export function buildGoogleWalletSaveUrl(bundle: TicketBundle, lang: 'cs' | 'en') {
  return signGoogleSaveUrl(buildGoogleWalletPayload(bundle, lang));
}

export function buildGoogleMemberCardSaveUrl(card: MemberCardData, lang: 'cs' | 'en') {
  return signGoogleSaveUrl(buildGoogleMemberCardPayload(card, lang));
}
