import fs from 'node:fs';
import { getTicketSigningSecretSource } from '@/lib/tickets/signing';

/**
 * Stav konfigurace Apple / Google Wallet. Vrací jen NÁZVY proměnných a přítomnost souborů,
 * nikdy hodnoty (tajné klíče se nevypisují ani do admin UI, ani do logů).
 */

export type WalletProviderStatus = {
  configured: boolean;
  present: string[];
  missing: string[];
  problems: string[];
};

const env = (name: string) => String(process.env[name] || '').trim();

function fileReadable(path: string) {
  try {
    fs.accessSync(path, fs.constants.R_OK);
    return fs.statSync(path).isFile();
  } catch {
    return false;
  }
}

export const APPLE_WALLET_ENV = {
  passTypeId: 'APPLE_WALLET_PASS_TYPE_ID',
  teamId: 'APPLE_WALLET_TEAM_ID',
  certPath: 'APPLE_WALLET_CERT_PATH',
  keyPath: 'APPLE_WALLET_KEY_PATH',
  keyPassphrase: 'APPLE_WALLET_KEY_PASSPHRASE',
  wwdrPath: 'APPLE_WALLET_WWDR_PATH',
  /** Starší název proměnné (stále podporovaný). */
  wwdrPathLegacy: 'APPLE_WALLET_WWDR_CERT_PATH',
} as const;

/** Cesta k Apple WWDR certifikátu (nový i starší název proměnné). */
export function appleWwdrPath() {
  return env(APPLE_WALLET_ENV.wwdrPath) || env(APPLE_WALLET_ENV.wwdrPathLegacy);
}

export const GOOGLE_WALLET_ENV = {
  issuerId: 'GOOGLE_WALLET_ISSUER_ID',
  serviceAccountFile: 'GOOGLE_WALLET_SERVICE_ACCOUNT_FILE',
  serviceAccountEmail: 'GOOGLE_WALLET_SERVICE_ACCOUNT_EMAIL',
  privateKey: 'GOOGLE_WALLET_PRIVATE_KEY',
} as const;

export function getAppleWalletStatus(): WalletProviderStatus {
  const present: string[] = [];
  const missing: string[] = [];
  const problems: string[] = [];
  for (const name of [APPLE_WALLET_ENV.passTypeId, APPLE_WALLET_ENV.teamId]) (env(name) ? present : missing).push(name);
  for (const name of [APPLE_WALLET_ENV.certPath, APPLE_WALLET_ENV.keyPath, APPLE_WALLET_ENV.wwdrPath]) {
    const p = name === APPLE_WALLET_ENV.wwdrPath ? appleWwdrPath() : env(name);
    if (!p) missing.push(name);
    else if (!fileReadable(p)) problems.push(`${name}: soubor neexistuje nebo není čitelný`);
    else present.push(name);
  }
  if (env(APPLE_WALLET_ENV.keyPassphrase)) present.push(APPLE_WALLET_ENV.keyPassphrase);
  return { configured: missing.length === 0 && problems.length === 0, present, missing, problems };
}

export type GoogleServiceAccount = { clientEmail: string; privateKey: string };

export function loadGoogleServiceAccount(): GoogleServiceAccount | null {
  const file = env(GOOGLE_WALLET_ENV.serviceAccountFile);
  if (file && fileReadable(file)) {
    try {
      const json = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (json?.client_email && json?.private_key) return { clientEmail: String(json.client_email), privateKey: String(json.private_key) };
    } catch {}
  }
  const email = env(GOOGLE_WALLET_ENV.serviceAccountEmail);
  const key = env(GOOGLE_WALLET_ENV.privateKey).replace(/\\n/g, '\n');
  if (email && key.includes('PRIVATE KEY')) return { clientEmail: email, privateKey: key };
  return null;
}

export function getGoogleWalletStatus(): WalletProviderStatus {
  const present: string[] = [];
  const missing: string[] = [];
  const problems: string[] = [];
  (env(GOOGLE_WALLET_ENV.issuerId) ? present : missing).push(GOOGLE_WALLET_ENV.issuerId);
  const file = env(GOOGLE_WALLET_ENV.serviceAccountFile);
  const hasPair = !!env(GOOGLE_WALLET_ENV.serviceAccountEmail) && !!env(GOOGLE_WALLET_ENV.privateKey);
  if (file) {
    if (!fileReadable(file)) problems.push(`${GOOGLE_WALLET_ENV.serviceAccountFile}: soubor neexistuje nebo není čitelný`);
    else present.push(GOOGLE_WALLET_ENV.serviceAccountFile);
  }
  if (hasPair) present.push(GOOGLE_WALLET_ENV.serviceAccountEmail, GOOGLE_WALLET_ENV.privateKey);
  if (!file && !hasPair) missing.push(`${GOOGLE_WALLET_ENV.serviceAccountFile} nebo ${GOOGLE_WALLET_ENV.serviceAccountEmail} + ${GOOGLE_WALLET_ENV.privateKey}`);
  if ((file || hasPair) && problems.length === 0 && !loadGoogleServiceAccount()) problems.push('Service account nelze načíst (chybí client_email / private_key).');
  return { configured: missing.length === 0 && problems.length === 0, present, missing, problems };
}

export function getWalletConfigStatus() {
  return {
    apple: getAppleWalletStatus(),
    google: getGoogleWalletStatus(),
    signing: {
      source: getTicketSigningSecretSource(),
      envName: 'TICKET_SIGNING_SECRET',
    },
  };
}
