import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import sharp from 'sharp';
import { buildZip } from '@/lib/zip';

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
