import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import sharp from 'sharp';
import { buildZip } from '@/lib/zip';
import type { MemberCard } from '@/lib/member-card';
import { hexToRgb, WALLET_HERO, type WalletConfig } from '@/lib/wallet-config';

const run = promisify(execFile);

/** Apple Wallet (.pkpass): certifikát Pass Type ID od správce spolku, bez placeného API. Bez nastavení vrací null. */
function config() {
  const e = process.env;
  const cert = e.APPLE_WALLET_CERT_PATH;
  const key = e.APPLE_WALLET_KEY_PATH;
  const wwdr = e.APPLE_WALLET_WWDR_PATH || e.APPLE_WALLET_WWDR_CERT_PATH;
  if (!e.APPLE_WALLET_PASS_TYPE_ID || !e.APPLE_WALLET_TEAM_ID || !cert || !key || !wwdr) return null;
  if (![cert, key, wwdr].every((f) => existsSync(f))) return null;
  return { passType: e.APPLE_WALLET_PASS_TYPE_ID, team: e.APPLE_WALLET_TEAM_ID, cert, key, wwdr, passphrase: e.APPLE_WALLET_KEY_PASSPHRASE ?? '' };
}

export const appleWalletEnabled = () => config() !== null;

/** Pass Type ID pro webovou službu a APNs topic. */
export const applePassType = () => config()?.passType ?? null;

export type ApplePass = { kind: 'ticket' | 'member'; serial: string; title: string; subtitle: string; barcode: string; /** Doplňková pole (stav, funkce). */ extra?: { key: string; label: string; value: string }[]; /** Webová služba pro automatické aktualizace (jen členská kartička). */ webService?: { url: string; token: string } };

const sha1 = (data: Buffer) => createHash('sha1').update(data).digest('hex');

/** Podepíše manifest (PKCS#7, oddělený podpis) přes openssl; heslo ke klíči jde přes proměnné prostředí, ne přes argumenty. */
async function sign(manifest: Buffer, c: NonNullable<ReturnType<typeof config>>): Promise<Buffer> {
  const dir = await mkdtemp(path.join(tmpdir(), 'pkpass-'));
  try {
    const input = path.join(dir, 'manifest.json');
    const output = path.join(dir, 'signature');
    await writeFile(input, manifest);
    await run('openssl', ['smime', '-binary', '-sign', '-signer', c.cert, '-inkey', c.key, '-certfile', c.wwdr, '-in', input, '-out', output, '-outform', 'DER', ...(c.passphrase ? ['-passin', 'env:PKPASS_KEY_PASS'] : [])], { env: { ...process.env, PKPASS_KEY_PASS: c.passphrase }, timeout: 15_000 });
    return await readFile(output);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** Sestaví podepsaný .pkpass (zip: pass.json, ikony, manifest, signature). */
export async function buildPkpass(pass: ApplePass): Promise<Buffer | null> {
  const c = config();
  if (!c) return null;
  const logo = await readFile(path.join(process.cwd(), 'public', 'logo.png'));
  const png = (w: number, h: number) => sharp(logo).resize(w, h, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
  const passJson = {
    formatVersion: 1,
    passTypeIdentifier: c.passType,
    teamIdentifier: c.team,
    organizationName: 'Studentský spolek Pupen, z.s.',
    serialNumber: pass.serial.slice(0, 80),
    description: pass.kind === 'member' ? 'Členská kartička Pupen' : 'Vstupenka Pupen',
    logoText: 'Pupen',
    foregroundColor: 'rgb(255, 255, 255)',
    backgroundColor: 'rgb(0, 130, 54)',
    labelColor: 'rgb(220, 252, 231)',
    ...(pass.webService ? { webServiceURL: pass.webService.url, authenticationToken: pass.webService.token } : {}),
    barcodes: [{ format: 'PKBarcodeFormatQR', message: pass.barcode, messageEncoding: 'iso-8859-1' }],
    generic: {
      primaryFields: [{ key: 'title', label: pass.kind === 'member' ? 'ČLEN' : 'AKCE', value: pass.title }],
      secondaryFields: [{ key: 'subtitle', label: pass.kind === 'member' ? 'STAV' : 'VSTUPENKA', value: pass.subtitle }],
      ...(pass.extra?.length ? { auxiliaryFields: pass.extra } : {}),
    },
  };
  const files = [
    { name: 'pass.json', data: Buffer.from(JSON.stringify(passJson)) },
    { name: 'icon.png', data: await png(29, 29) },
    { name: 'icon@2x.png', data: await png(58, 58) },
    { name: 'logo.png', data: await png(160, 50) },
    { name: 'logo@2x.png', data: await png(320, 100) },
  ];
  const manifest = Buffer.from(JSON.stringify(Object.fromEntries(files.map((f) => [f.name, sha1(f.data)]))));
  return buildZip([...files, { name: 'manifest.json', data: manifest }, { name: 'signature', data: await sign(manifest, c) }]);
}

async function heroStrip(cfg: WalletConfig): Promise<Buffer | null> {
  if (!cfg.hero_enabled || !cfg.hero_url) return null;
  try {
    const res = await fetch(cfg.hero_url, { signal: AbortSignal.timeout(6000), redirect: 'error' });
    if (!res.ok || Number(res.headers.get('content-length') || 0) > 5_000_000) return null;
    return await sharp(Buffer.from(await res.arrayBuffer())).resize(WALLET_HERO.width, WALLET_HERO.height, { fit: 'cover' }).png().toBuffer();
  } catch {
    return null;
  }
}

/**
 * Členská karta (.pkpass, styl storeCard) podle šablony z administrace: logo, jméno, mřížka údajů, volitelný banner (strip),
 * zadní strana s výhodami, vstupenkami, odkazy, kontaktem a právním textem. Validní i pro YourWallet, PassAndroid a WalletPasses.
 */
export async function buildMemberPkpass(card: MemberCard, cfg: WalletConfig, webService: { url: string; token: string }): Promise<Buffer | null> {
  const c = config();
  if (!c) return null;
  const logo = await readFile(path.join(process.cwd(), 'public', 'wallet-logo.png'));
  const png = (w: number, h: number) => sharp(logo).resize(w, h, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
  const hero = await heroStrip(cfg);
  const field = (key: string, label: string, value: string) => ({ key, label, value });
  const back = [
    cfg.benefits && field('benefits', 'O členství', cfg.benefits),
    field('tickets', 'Vstupenky a akce', card.tickets),
    ...cfg.links.map((l, i) => field(`link${i}`, l.title, l.url)),
    (cfg.contact_email || cfg.contact_phone) && field('contact', 'Kontakt a podpora', [cfg.contact_email, cfg.contact_phone].filter(Boolean).join('\n')),
    cfg.notice && field('notice', 'Upozornění', cfg.notice),
    cfg.legal && field('legal', 'Informace', cfg.legal),
  ].filter(Boolean);
  const passJson = {
    formatVersion: 1,
    passTypeIdentifier: c.passType,
    teamIdentifier: c.team,
    organizationName: 'Studentský spolek Pupen, z.s.',
    serialNumber: card.serial.slice(0, 80),
    description: cfg.title,
    logoText: 'Pupen',
    foregroundColor: hexToRgb(cfg.fg),
    backgroundColor: hexToRgb(cfg.bg),
    labelColor: hexToRgb(cfg.label),
    webServiceURL: webService.url,
    authenticationToken: webService.token,
    barcodes: [{ format: 'PKBarcodeFormatQR', message: card.barcode, messageEncoding: 'iso-8859-1', altText: card.number }],
    storeCard: {
      primaryFields: [field('name', cfg.title.toUpperCase(), card.name)],
      secondaryFields: [cfg.show.status && field('status', 'STAV ČLENSTVÍ', card.status), cfg.show.role && field('role', 'FUNKCE', card.position)].filter(Boolean),
      auxiliaryFields: [cfg.show.number && field('number', 'ČÍSLO ČLENA', card.number), cfg.show.valid_until && card.validUntil && field('valid', 'PLATNOST DO', card.validUntil)].filter(Boolean),
      backFields: back,
    },
  };
  const files = [
    { name: 'pass.json', data: Buffer.from(JSON.stringify(passJson)) },
    { name: 'icon.png', data: await png(29, 29) },
    { name: 'icon@2x.png', data: await png(58, 58) },
    { name: 'icon@3x.png', data: await png(87, 87) },
    { name: 'logo.png', data: await png(50, 50) },
    { name: 'logo@2x.png', data: await png(100, 100) },
    ...(hero ? [{ name: 'strip@2x.png', data: await sharp(hero).resize(750, 244, { fit: 'cover' }).png().toBuffer() }, { name: 'strip.png', data: await sharp(hero).resize(375, 122, { fit: 'cover' }).png().toBuffer() }] : []),
  ];
  const manifest = Buffer.from(JSON.stringify(Object.fromEntries(files.map((f) => [f.name, sha1(f.data)]))));
  return buildZip([...files, { name: 'manifest.json', data: manifest }, { name: 'signature', data: await sign(manifest, c) }]);
}

/** Tichý push přes APNs (HTTP/2 s klientským certifikátem Pass Type ID): zařízení si pak samo stáhne novou verzi. */
export async function pushApplePass(pushToken: string): Promise<'ok' | 'gone' | 'error'> {
  const c = config();
  if (!c) return 'error';
  const { connect } = await import('node:http2');
  const { readFileSync } = await import('node:fs');
  return new Promise((resolve) => {
    let session: ReturnType<typeof connect>;
    try {
      session = connect('https://api.push.apple.com', { cert: readFileSync(/*turbopackIgnore: true*/ c.cert), key: readFileSync(/*turbopackIgnore: true*/ c.key), passphrase: c.passphrase || undefined });
    } catch {
      return resolve('error');
    }
    const done = (r: 'ok' | 'gone' | 'error') => {
      session.close();
      resolve(r);
    };
    session.on('error', () => done('error'));
    const req = session.request({ ':method': 'POST', ':path': `/3/device/${encodeURIComponent(pushToken)}`, 'apns-topic': c.passType, 'apns-push-type': 'background' });
    let status = 0;
    req.on('response', (h) => {
      status = Number(h[':status']);
    });
    req.on('end', () => done(status === 200 ? 'ok' : status === 410 ? 'gone' : 'error'));
    req.on('error', () => done('error'));
    req.setTimeout(8000, () => done('error'));
    req.end('{}');
  });
}

export type CertHealth = { state: 'off' | 'ok' | 'soon' | 'expired' | 'error'; daysLeft: number | null; expires: string | null };

/** Čistá logika: stav podle počtu dnů do expirace (upozornění 30 dní předem). */
export function certState(daysLeft: number): CertHealth['state'] {
  return daysLeft < 0 ? 'expired' : daysLeft <= 30 ? 'soon' : 'ok';
}

/** Expirace certifikátu Pass Type ID (openssl x509 -enddate); bez nastavení 'off'. Hodnoty certifikátu se nevracejí. */
export async function appleCertHealth(now = Date.now()): Promise<CertHealth> {
  const c = config();
  if (!c) return { state: 'off', daysLeft: null, expires: null };
  try {
    const { stdout } = await run('openssl', ['x509', '-in', c.cert, '-noout', '-enddate'], { timeout: 8000 });
    const at = Date.parse(stdout.replace('notAfter=', '').trim());
    if (!Number.isFinite(at)) throw new Error('date');
    const daysLeft = Math.floor((at - now) / 86_400_000);
    return { state: certState(daysLeft), daysLeft, expires: new Date(at).toISOString().slice(0, 10) };
  } catch {
    return { state: 'error', daysLeft: null, expires: null };
  }
}
