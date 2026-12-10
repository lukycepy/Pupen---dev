import crypto from 'node:crypto';
import { getPublicBaseUrl } from '@/lib/public-base-url';
import { buildSignedTicketValidateUrl } from '../signing';
import { ticketTypeLabel, type TicketBundle } from '../ticket-lookup';
import { GOOGLE_WALLET_ENV, getGoogleWalletStatus, loadGoogleServiceAccount } from './config';
import { WalletNotConfiguredError } from './apple';

/**
 * Google Wallet „Add to Google Wallet“: podepsaný JWT (RS256, service account) s třídou akce
 * (EventTicketClass) a objektem vstupenky (EventTicketObject). Odkaz `https://pay.google.com/gp/v/save/<jwt>`.
 * Třída i objekt se při uložení vytvoří z JWT – není potřeba volat Wallet REST API.
 */

const b64url = (input: Buffer | string) =>
  Buffer.from(input).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');

const idPart = (value: string) => value.replace(/[^A-Za-z0-9._-]/g, '_');

function localized(value: string, lang: 'cs' | 'en') {
  return { defaultValue: { language: lang === 'en' ? 'en' : 'cs', value: value || '—' } };
}

export function buildGoogleWalletPayload(bundle: TicketBundle, lang: 'cs' | 'en') {
  const issuerId = String(process.env[GOOGLE_WALLET_ENV.issuerId] || '').trim();
  const title = (lang === 'en' && bundle.event.titleEn) || bundle.event.title || 'Pupen';
  const location = (lang === 'en' && bundle.event.locationEn) || bundle.event.location || '—';
  const classId = `${issuerId}.pupen_event_${idPart(bundle.event.id)}`;
  const objectId = `${issuerId}.pupen_ticket_${idPart(bundle.rsvp.id)}`;
  const base = getPublicBaseUrl();
  const start = bundle.event.date ? new Date(bundle.event.date) : null;
  const end = bundle.event.endDate ? new Date(bundle.event.endDate) : null;

  const eventTicketClass = {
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
  };

  const eventTicketObject = {
    id: objectId,
    classId,
    state: bundle.rsvp.status === 'cancelled' ? 'INACTIVE' : 'ACTIVE',
    ticketHolderName: bundle.rsvp.name || bundle.rsvp.email,
    ticketNumber: bundle.token,
    ticketType: localized(ticketTypeLabel(bundle, lang), lang),
    barcode: { type: 'QR_CODE', value: buildSignedTicketValidateUrl(bundle.token, lang), alternateText: bundle.token },
    hexBackgroundColor: '#059669',
  };

  return { eventTicketClasses: [eventTicketClass], eventTicketObjects: [eventTicketObject] };
}

/** Vrátí URL „Add to Google Wallet“. Bez konfigurace vyhodí WalletNotConfiguredError. */
export function buildGoogleWalletSaveUrl(bundle: TicketBundle, lang: 'cs' | 'en') {
  const status = getGoogleWalletStatus();
  const account = loadGoogleServiceAccount();
  if (!status.configured || !account) throw new WalletNotConfiguredError('google', [...status.missing, ...status.problems]);

  const header = { alg: 'RS256', typ: 'JWT' };
  const claims = {
    iss: account.clientEmail,
    aud: 'google',
    typ: 'savetowallet',
    iat: Math.floor(Date.now() / 1000),
    origins: [getPublicBaseUrl()],
    payload: buildGoogleWalletPayload(bundle, lang),
  };
  const unsigned = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(claims))}`;
  const signature = crypto.createSign('RSA-SHA256').update(unsigned).sign(account.privateKey);
  return `https://pay.google.com/gp/v/save/${unsigned}.${b64url(signature)}`;
}
