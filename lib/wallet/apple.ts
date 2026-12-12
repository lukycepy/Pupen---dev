import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import JSZip from 'jszip';
import { getPublicBaseUrl } from '@/lib/public-base-url';
import { buildSignedTicketValidateUrl } from '@/lib/tickets/signing';
import { ticketTypeLabel, type TicketBundle } from '@/lib/tickets/ticket-lookup';
import { APPLE_WALLET_ENV, appleWwdrPath, getAppleWalletStatus } from './config';
import type { MemberCardData } from './member-card';

const execFileAsync = promisify(execFile);
const env = (name: string) => String(process.env[name] || '').trim();

/**
 * Apple Wallet `.pkpass` = ZIP s pass.json, obrázky (icon/logo z brandu Pupenu), manifest.json
 * (SHA-1 všech souborů) a `signature` (odpojený PKCS#7 podpis manifestu certifikátem Pass Type ID
 * + Apple WWDR). Podpis dělá systémový `openssl smime -sign -binary -outform DER` (Node nemá PKCS#7).
 * Heslo ke klíči jde přes proměnnou prostředí potomka (`-passin env:`), nikdy jako argument.
 *
 * Šablony: vstupenka (`eventTicket`) a členská karta (`generic`).
 */

let imageCache: Record<string, Buffer> | null = null;

async function loadPassImages(): Promise<Record<string, Buffer>> {
  if (imageCache) return imageCache;
  const source = await fs.readFile(path.join(process.cwd(), 'public', 'logo.png'));
  const out: Record<string, Buffer> = {};
  try {
    const sharp = (await import('sharp')).default;
    const square = (size: number) => sharp(source).resize(size, size, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
    out['icon.png'] = await square(29);
    out['icon@2x.png'] = await square(58);
    out['icon@3x.png'] = await square(87);
    out['logo.png'] = await sharp(source).resize({ height: 50, fit: 'inside' }).png().toBuffer();
    out['logo@2x.png'] = await sharp(source).resize({ height: 100, fit: 'inside' }).png().toBuffer();
  } catch {
    out['icon.png'] = source;
    out['icon@2x.png'] = source;
    out['logo.png'] = source;
  }
  imageCache = out;
  return out;
}

function formatDate(value: string | null, lang: 'cs' | 'en', withTime = true) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(lang === 'en' ? 'en-GB' : 'cs-CZ', {
    timeZone: 'Europe/Prague',
    day: 'numeric',
    month: 'numeric',
    year: 'numeric',
    ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
  });
}

function basePass(serialNumber: string, description: string) {
  return {
    formatVersion: 1,
    passTypeIdentifier: env(APPLE_WALLET_ENV.passTypeId),
    teamIdentifier: env(APPLE_WALLET_ENV.teamId),
    serialNumber,
    organizationName: 'Studentský spolek Pupen, z.s.',
    description,
    logoText: 'Pupen',
    foregroundColor: 'rgb(255, 255, 255)',
    labelColor: 'rgb(209, 250, 229)',
    backgroundColor: 'rgb(5, 150, 105)',
  };
}

function qr(message: string, altText: string) {
  const b = { format: 'PKBarcodeFormatQR', message, messageEncoding: 'iso-8859-1', altText };
  return { barcodes: [b], barcode: b };
}

/** Vstupenka: QR nese stejný podepsaný ověřovací odkaz, jaký čte check-in čtečka. */
export function buildPassJson(bundle: TicketBundle, lang: 'cs' | 'en') {
  const title = (lang === 'en' && bundle.event.titleEn) || bundle.event.title || 'Pupen';
  const location = (lang === 'en' && bundle.event.locationEn) || bundle.event.location || '—';
  const start = bundle.event.date ? new Date(bundle.event.date) : null;
  const end = bundle.event.endDate ? new Date(bundle.event.endDate) : start ? new Date(start.getTime() + 12 * 3600_000) : null;
  const count = Math.max(1, bundle.rsvp.attendees.length || 1);
  const cs = lang !== 'en';

  return {
    ...basePass(bundle.rsvp.id, cs ? `Vstupenka – ${title}` : `Ticket – ${title}`),
    sharingProhibited: true,
    ...(start && !Number.isNaN(start.getTime()) ? { relevantDate: start.toISOString() } : {}),
    ...(end && !Number.isNaN(end.getTime()) ? { expirationDate: end.toISOString() } : {}),
    voided: bundle.rsvp.status === 'cancelled',
    ...qr(buildSignedTicketValidateUrl(bundle.token, lang), bundle.token),
    eventTicket: {
      primaryFields: [{ key: 'event', label: cs ? 'AKCE' : 'EVENT', value: title }],
      secondaryFields: [
        { key: 'date', label: cs ? 'DATUM A ČAS' : 'DATE & TIME', value: formatDate(bundle.event.date, lang) },
        { key: 'location', label: cs ? 'MÍSTO' : 'VENUE', value: location },
      ],
      auxiliaryFields: [
        { key: 'type', label: cs ? 'VSTUPENKA' : 'TICKET', value: ticketTypeLabel(bundle, lang) },
        { key: 'holder', label: cs ? 'JMÉNO' : 'NAME', value: bundle.rsvp.name || bundle.rsvp.email },
        { key: 'count', label: cs ? 'OSOB' : 'PEOPLE', value: String(count) },
      ],
      backFields: [
        ...(bundle.rsvp.attendees.length ? [{ key: 'attendees', label: cs ? 'Účastníci' : 'Attendees', value: bundle.rsvp.attendees.join('\n') }] : []),
        { key: 'token', label: cs ? 'Kód vstupenky' : 'Ticket code', value: bundle.token },
        { key: 'web', label: 'Web', value: `${getPublicBaseUrl()}/${lang}/akce/${bundle.event.id}` },
        { key: 'org', label: cs ? 'Pořadatel' : 'Organizer', value: 'Studentský spolek Pupen, z.s. · FAPPZ ČZU v Praze' },
      ],
    },
  };
}

/** Členská karta (`generic`): jméno, stav/role, číslo člena, QR s podepsaným ověřením členství. */
export function buildMemberCardPassJson(card: MemberCardData, lang: 'cs' | 'en') {
  const cs = lang !== 'en';
  return {
    ...basePass(`member-${card.userId}`, cs ? 'Členská karta Pupen' : 'Pupen membership card'),
    ...(card.validUntil ? { expirationDate: new Date(card.validUntil).toISOString() } : {}),
    voided: !card.active,
    ...qr(card.verifyUrl, card.memberNo || card.userId.slice(0, 8)),
    generic: {
      primaryFields: [{ key: 'name', label: cs ? 'ČLEN' : 'MEMBER', value: card.name }],
      secondaryFields: [
        { key: 'status', label: cs ? 'STAV' : 'STATUS', value: card.statusLabel[lang] },
        { key: 'role', label: cs ? 'ROLE' : 'ROLE', value: card.role || (cs ? 'Člen' : 'Member') },
      ],
      auxiliaryFields: [
        { key: 'no', label: cs ? 'ČÍSLO ČLENA' : 'MEMBER NO.', value: card.memberNo || '—' },
        { key: 'valid', label: cs ? 'PLATNOST DO' : 'VALID UNTIL', value: formatDate(card.validUntil, lang, false) },
      ],
      backFields: [
        { key: 'verify', label: cs ? 'Ověření členství' : 'Membership verification', value: card.verifyUrl },
        { key: 'org', label: cs ? 'Spolek' : 'Association', value: 'Studentský spolek Pupen, z.s. · FAPPZ ČZU v Praze' },
      ],
    },
  };
}

async function signManifest(manifest: Buffer): Promise<Buffer> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'pupen-pkpass-'));
  try {
    const manifestPath = path.join(dir, 'manifest.json');
    const signaturePath = path.join(dir, 'signature');
    await fs.writeFile(manifestPath, manifest, { mode: 0o600 });
    const args = [
      'smime', '-binary', '-sign',
      '-certfile', appleWwdrPath(),
      '-signer', env(APPLE_WALLET_ENV.certPath),
      '-inkey', env(APPLE_WALLET_ENV.keyPath),
      '-in', manifestPath,
      '-out', signaturePath,
      '-outform', 'DER',
    ];
    // Potomek dostane jen PATH (+ heslo ke klíči) – žádné další tajné proměnné aplikace.
    const childEnv = { PATH: process.env.PATH || '/usr/bin:/bin', NODE_ENV: process.env.NODE_ENV } as NodeJS.ProcessEnv;
    const passphrase = String(process.env[APPLE_WALLET_ENV.keyPassphrase] || '');
    if (passphrase) {
      childEnv.PUPEN_PASS_KEY_PW = passphrase;
      args.push('-passin', 'env:PUPEN_PASS_KEY_PW');
    }
    await execFileAsync('openssl', args, { env: childEnv, timeout: 15_000 });
    return await fs.readFile(signaturePath);
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

export class WalletNotConfiguredError extends Error {
  constructor(public readonly provider: 'apple' | 'google', public readonly missing: string[]) {
    super('WALLET_NOT_CONFIGURED');
  }
}

/** Obecné sestavení a podepsání `.pkpass` z hotového pass.json. */
export async function buildPkpass(passJson: Record<string, unknown>): Promise<Buffer> {
  const status = getAppleWalletStatus();
  if (!status.configured) throw new WalletNotConfiguredError('apple', [...status.missing, ...status.problems]);
  const files: Record<string, Buffer> = {
    'pass.json': Buffer.from(JSON.stringify(passJson), 'utf8'),
    ...(await loadPassImages()),
  };
  const manifestObj: Record<string, string> = {};
  for (const [name, buf] of Object.entries(files)) manifestObj[name] = crypto.createHash('sha1').update(buf).digest('hex');
  const manifest = Buffer.from(JSON.stringify(manifestObj), 'utf8');
  const signature = await signManifest(manifest);
  const zip = new JSZip();
  for (const [name, buf] of Object.entries(files)) zip.file(name, buf);
  zip.file('manifest.json', manifest);
  zip.file('signature', signature);
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

export async function buildApplePkpass(bundle: TicketBundle, lang: 'cs' | 'en'): Promise<Buffer> {
  return buildPkpass(buildPassJson(bundle, lang));
}

export async function buildMemberCardPkpass(card: MemberCardData, lang: 'cs' | 'en'): Promise<Buffer> {
  return buildPkpass(buildMemberCardPassJson(card, lang));
}
