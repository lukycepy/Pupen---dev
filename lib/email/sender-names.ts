/**
 * Dynamická zobrazovaná jména odesílatele pro jednotnou adresu `no-reply@pupen.org`.
 * Konvence převzatá z pupen-auth-app (`EMAIL_FROM = "Systém Pupen 🌱 - Auth <no-reply@pupen.org>"`).
 * Bez závislostí na serveru → lze importovat i do klientské komponenty (EmailSettingsTab).
 */

export const EMAIL_SENDER_CATEGORIES = ['default', 'security', 'membership', 'events', 'newsletter', 'finance', 'trustbox'] as const;
export type EmailSenderCategory = (typeof EMAIL_SENDER_CATEGORIES)[number];
export type SenderNames = Record<EmailSenderCategory, string>;

export const DEFAULT_SENDER_EMAIL = 'no-reply@pupen.org';

export const DEFAULT_SENDER_NAMES: SenderNames = {
  default: 'Studentský spolek Pupen 🌱',
  security: 'Systém Pupen 🌱 - Auth',
  membership: 'Systém Pupen 🌱 - Členství',
  events: 'Systém Pupen 🌱 - Akce',
  newsletter: 'Systém Pupen 🌱 - Novinky',
  finance: 'Systém Pupen 🌱 - Finance',
  trustbox: 'Systém Pupen 🌱 - Schránka důvěry',
};

/** Popisky kategorií pro administraci. */
export const SENDER_CATEGORY_LABELS: Record<EmailSenderCategory, { cs: string; en: string; hint: string }> = {
  default: { cs: 'Výchozí', en: 'Default', hint: 'kontaktní formulář, zprávy, ostatní' },
  security: { cs: 'Zabezpečení / Auth', en: 'Security / Auth', hint: 'hesla, 2FA, Passkeys, přístupy, GDPR' },
  membership: { cs: 'Členství', en: 'Membership', hint: 'přihlášky, schválení, přístup, expirace' },
  events: { cs: 'Akce a vstupenky', en: 'Events & tickets', hint: 'RSVP, vstupenky, čekací listina, zpětná vazba' },
  newsletter: { cs: 'Novinky', en: 'Newsletter', hint: 'newsletter, potvrzení odběru, digest' },
  finance: { cs: 'Finance', en: 'Finance', hint: 'faktury, platby, refundace' },
  trustbox: { cs: 'Schránka důvěry', en: 'Trust box', hint: 'ověření, potvrzení a odpovědi' },
};

/** Starší výchozí jména, která se mají při odeslání nahradit jménem podle kategorie. */
export const LEGACY_SENDER_NAMES = new Set(['Pupen.org', 'Pupen', 'Pupen Control', 'pupen.org']);

const RULES: Array<[EmailSenderCategory, RegExp]> = [
  ['trustbox', /trust_?box/],
  ['security', /security|password|passkey|totp|2fa|mfa|auth|login|gdpr|reset/],
  ['newsletter', /newsletter|digest/],
  ['events', /ticket|rsvp|event|waitlist|feedback/],
  ['finance', /invoice|billing|refund|payment|bank|fio/],
  ['membership', /member|application|applicant|expiry/],
];

/** `meta.kind` / klíč šablony / klíč triggeru → kategorie (null = nelze určit). */
export function categoryForEmailKind(kind: unknown): EmailSenderCategory | null {
  const k = String(kind || '').trim().toLowerCase();
  if (!k) return null;
  for (const [cat, re] of RULES) if (re.test(k)) return cat;
  return null;
}

function cleanName(v: unknown) {
  return String(v || '').replace(/["\r\n<>]/g, '').trim().slice(0, 120);
}

export function normalizeSenderNames(raw: unknown, legacyDefaultName?: unknown): SenderNames {
  const obj = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const out = { ...DEFAULT_SENDER_NAMES };
  const legacy = cleanName(legacyDefaultName);
  if (legacy && !LEGACY_SENDER_NAMES.has(legacy)) out.default = legacy;
  for (const c of EMAIL_SENDER_CATEGORIES) {
    const v = cleanName(obj[c]);
    if (v) out[c] = v;
  }
  return out;
}

export function formatFromHeader(name: string, email: string) {
  const n = cleanName(name);
  return n ? `"${n}" <${email}>` : email;
}

export function parseFromHeader(from: unknown): { name: string; email: string } {
  const s = String(from || '').trim();
  const m = s.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/);
  if (m) return { name: m[1].trim(), email: m[2].trim() };
  return { name: '', email: s.includes('@') ? s : '' };
}
