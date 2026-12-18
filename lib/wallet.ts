import { createSign } from 'node:crypto';
import { readFileSync } from 'node:fs';

/**
 * Google Wallet „Uložit do Peněženky“ (EVT-015, MEM-009, INT-029): podepsaný odkaz, bez volání API a zdarma.
 * Bez nastaveného Issuer ID a service accountu vrací null a tlačítko se nezobrazí. Apple Wallet je placený (CUST-005).
 */
function account(): { issuer: string; email: string; key: string } | null {
  const issuer = process.env.GOOGLE_WALLET_ISSUER_ID;
  if (!issuer) return null;
  let email = process.env.GOOGLE_WALLET_SERVICE_ACCOUNT_EMAIL ?? '';
  let key = (process.env.GOOGLE_WALLET_PRIVATE_KEY ?? '').replace(/\\n/g, '\n');
  const file = process.env.GOOGLE_WALLET_SERVICE_ACCOUNT_FILE;
  if (file && (!email || !key)) {
    try {
      const json = JSON.parse(readFileSync(/*turbopackIgnore: true*/ file, 'utf8')) as { client_email?: string; private_key?: string };
      email = json.client_email ?? '';
      key = json.private_key ?? '';
    } catch {
      return null;
    }
  }
  return email && key ? { issuer, email, key } : null;
}

/** Je Google Wallet nastavený (Issuer ID + service account)? Jen pro stavovou stránku. */
export const googleWalletEnabled = () => account() !== null;

const b64 = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');

export function walletLink(pass: { kind: 'ticket' | 'member'; id: string; title: string; subtitle: string; barcode: string; info?: string }, origin: string): string | null {
  const a = account();
  if (!a) return null;
  const classId = `${a.issuer}.pupen_${pass.kind}`;
  const text = (value: string) => ({ defaultValue: { language: 'cs', value: value.slice(0, 120) } });
  const claims = {
    iss: a.email,
    aud: 'google',
    typ: 'savetowallet',
    iat: Math.floor(Date.now() / 1000),
    origins: [origin],
    payload: {
      genericClasses: [{ id: classId }],
      genericObjects: [{ id: `${a.issuer}.${pass.id.replace(/[^\w.-]/g, '_')}`, classId, cardTitle: text('Pupen'), header: text(pass.title), subheader: text(pass.subtitle), barcode: { type: 'QR_CODE', value: pass.barcode }, hexBackgroundColor: '#16a34a', logo: { sourceUri: { uri: `${origin}/wallet-logo.png` }, contentDescription: text('Pupen') }, ...(pass.info ? { textModulesData: [{ id: 'info', header: 'Pupen', body: pass.info.slice(0, 120) }] } : {}) }],
    },
  };
  try {
    const head = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64(claims)}`;
    return `https://pay.google.com/gp/v/save/${head}.${createSign('RSA-SHA256').update(head).sign(a.key).toString('base64url')}`;
  } catch {
    return null;
  }
}

/**
 * Aktualizace už uložené kartičky v Google Wallet (PATCH přes Wallet Objects API, service account zdarma).
 * 'missing' = člen kartu do peněženky neuložil (404), takže není co aktualizovat.
 */
export async function updateGoogleMemberObject(serial: string, fields: { name: string; status: string; info: string }): Promise<'ok' | 'missing' | 'error' | 'off'> {
  const a = account();
  if (!a) return 'off';
  try {
    const now = Math.floor(Date.now() / 1000);
    const head = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({ iss: a.email, scope: 'https://www.googleapis.com/auth/wallet_object.issuer', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 })}`;
    const assertion = `${head}.${createSign('RSA-SHA256').update(head).sign(a.key).toString('base64url')}`;
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
      signal: AbortSignal.timeout(8000),
    });
    if (!tokenRes.ok) return 'error';
    const { access_token } = (await tokenRes.json()) as { access_token?: string };
    if (!access_token) return 'error';
    const text = (value: string) => ({ defaultValue: { language: 'cs', value: value.slice(0, 120) } });
    const res = await fetch(`https://walletobjects.googleapis.com/walletobjects/v1/genericObject/${encodeURIComponent(`${a.issuer}.${serial.replace(/[^\w.-]/g, '_')}`)}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${access_token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ header: text(fields.name), subheader: text(fields.status), textModulesData: [{ id: 'info', header: 'Pupen', body: fields.info.slice(0, 120) }] }),
      signal: AbortSignal.timeout(8000),
    });
    return res.ok ? 'ok' : res.status === 404 ? 'missing' : 'error';
  } catch {
    return 'error';
  }
}
