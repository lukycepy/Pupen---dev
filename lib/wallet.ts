import { createSign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { MemberCard } from '@/lib/member-card';
import type { WalletConfig } from '@/lib/wallet-config';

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

const tx = (value: string) => ({ defaultValue: { language: 'cs', value: value.slice(0, 200) } });
const objectId = (issuer: string, serial: string) => `${issuer}.${serial.replace(/[^\w.-]/g, '_')}`;

/** Třída členské karty (společná pro všechny karty): mřížka 2×2, odkazy, výhody, kontakt, právní text. */
function memberClass(issuer: string, cfg: WalletConfig) {
  const field = (id: string) => ({ firstValue: { fields: [{ fieldPath: `object.textModulesData['${id}']` }] } });
  const ids = (['status', 'role', 'number', 'valid'] as const).filter((k) => ({ status: cfg.show.status, role: cfg.show.role, number: cfg.show.number, valid: cfg.show.valid_until })[k]);
  const rows: object[] = [];
  for (let n = 0; n < ids.length; n += 2) rows.push(ids[n + 1] ? { twoItems: { startItem: field(ids[n]), endItem: field(ids[n + 1]) } } : { oneItem: { item: field(ids[n]) } });
  const texts = [
    cfg.benefits && { id: 'benefits', header: 'O členství', body: cfg.benefits },
    (cfg.contact_email || cfg.contact_phone) && { id: 'contact', header: 'Kontakt a podpora', body: [cfg.contact_email, cfg.contact_phone].filter(Boolean).join(' · ') },
    cfg.notice && { id: 'notice', header: 'Upozornění', body: cfg.notice },
    cfg.legal && { id: 'legal', header: 'Informace', body: cfg.legal },
  ].filter(Boolean);
  return {
    id: `${issuer}.pupen_member`,
    classTemplateInfo: { cardTemplateOverride: { cardRowTemplateInfos: rows } },
    textModulesData: texts,
    linksModuleData: { uris: cfg.links.map((l, i) => ({ id: `link${i}`, uri: l.url, description: l.title })) },
  };
}

/** Objekt (konkrétní karta člena): údaje z jednoho zdroje pro uložení i pozdější PATCH. */
function memberObjectFields(card: MemberCard, cfg: WalletConfig, origin: string) {
  const modules = [
    cfg.show.status && { id: 'status', header: 'STAV ČLENSTVÍ', body: card.status },
    cfg.show.role && { id: 'role', header: 'FUNKCE', body: card.position },
    cfg.show.number && { id: 'number', header: 'ČÍSLO ČLENA', body: card.number },
    cfg.show.valid_until && card.validUntil && { id: 'valid', header: 'PLATNOST DO', body: card.validUntil },
    { id: 'tickets', header: 'VSTUPENKY', body: card.tickets },
  ].filter(Boolean);
  return {
    cardTitle: tx(cfg.title),
    header: tx(card.name),
    subheader: tx(card.position),
    hexBackgroundColor: cfg.bg,
    logo: { sourceUri: { uri: `${origin}/wallet-logo.png` } },
    ...(cfg.hero_enabled && cfg.hero_url ? { heroImage: { sourceUri: { uri: cfg.hero_url } } } : {}),
    textModulesData: modules,
    barcode: { type: 'QR_CODE', value: card.barcode, alternateText: card.number },
  };
}

/** Odkaz „Uložit do Google Wallet“ pro členskou kartu podle šablony z administrace. */
export function memberWalletLink(card: MemberCard, cfg: WalletConfig, origin: string): string | null {
  const a = account();
  if (!a) return null;
  const claims = {
    iss: a.email,
    aud: 'google',
    typ: 'savetowallet',
    iat: Math.floor(Date.now() / 1000),
    origins: [origin],
    payload: { genericClasses: [memberClass(a.issuer, cfg)], genericObjects: [{ id: objectId(a.issuer, card.serial), classId: `${a.issuer}.pupen_member`, ...memberObjectFields(card, cfg, origin) }] },
  };
  try {
    const head = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64(claims)}`;
    return `https://pay.google.com/gp/v/save/${head}.${createSign('RSA-SHA256').update(head).sign(a.key).toString('base64url')}`;
  } catch {
    return null;
  }
}

async function accessToken(a: NonNullable<ReturnType<typeof account>>): Promise<string | null> {
  const now = Math.floor(Date.now() / 1000);
  const head = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({ iss: a.email, scope: 'https://www.googleapis.com/auth/wallet_object.issuer', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 })}`;
  const assertion = `${head}.${createSign('RSA-SHA256').update(head).sign(a.key).toString('base64url')}`;
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
    signal: AbortSignal.timeout(8000),
  });
  return res.ok ? (((await res.json()) as { access_token?: string }).access_token ?? null) : null;
}

async function patch(url: string, token: string, body: object): Promise<'ok' | 'missing' | 'error'> {
  const res = await fetch(url, { method: 'PATCH', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(8000) });
  return res.ok ? 'ok' : res.status === 404 ? 'missing' : 'error';
}

const API = 'https://walletobjects.googleapis.com/walletobjects/v1';

/** PATCH GenericClass: vzhled, texty a odkazy se propíšou do všech už uložených karet. 'missing' = třída ještě nevznikla (nikdo kartu neuložil). */
export async function patchGoogleMemberClass(cfg: WalletConfig): Promise<'ok' | 'missing' | 'error' | 'off'> {
  const a = account();
  if (!a) return 'off';
  try {
    const token = await accessToken(a);
    if (!token) return 'error';
    return await patch(`${API}/genericClass/${encodeURIComponent(`${a.issuer}.pupen_member`)}`, token, memberClass(a.issuer, cfg));
  } catch {
    return 'error';
  }
}

/** PATCH GenericObject už uložené karty (stav, funkce, platnost, vstupenky, barva, banner). 'missing' = člen kartu do peněženky neuložil. */
export async function updateGoogleMemberObject(card: MemberCard, cfg: WalletConfig, origin: string): Promise<'ok' | 'missing' | 'error' | 'off'> {
  const a = account();
  if (!a) return 'off';
  try {
    const token = await accessToken(a);
    if (!token) return 'error';
    return await patch(`${API}/genericObject/${encodeURIComponent(objectId(a.issuer, card.serial))}`, token, memberObjectFields(card, cfg, origin));
  } catch {
    return 'error';
  }
}
