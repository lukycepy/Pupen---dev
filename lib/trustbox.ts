/**
 * Modul Schránka důvěry: sdílené konstanty a typy (server i klient). Bez přístupu k DB.
 */

export const TRUSTBOX_MODULE = 'trustbox' as const;
export const TRUSTBOX_CATEGORIES = ['harassment', 'discrimination', 'study', 'organisation', 'safety', 'other'] as const;
export type TrustboxCategory = (typeof TRUSTBOX_CATEGORIES)[number];
export const TRUSTBOX_STATUSES = ['unverified', 'new', 'in_progress', 'waiting', 'resolved'] as const;
export type TrustboxStatus = (typeof TRUSTBOX_STATUSES)[number];
/** Stavy, které může nastavit řešitel. */
export const TRUSTBOX_STAFF_STATUSES = ['in_progress', 'waiting', 'resolved'] as const;

/** Pole, o která může řešitel požádat; vyplnění je vždy dobrovolné (ADM-003). */
export const TRUSTBOX_INFO_FIELDS = ['name', 'contact', 'study', 'when', 'where', 'witnesses', 'other'] as const;
export type TrustboxInfoField = (typeof TRUSTBOX_INFO_FIELDS)[number];

export const TRUSTBOX_MAX_HANDLERS = 2;
export const TRUSTBOX_MESSAGE_MAX = 8000;
export const TRUSTBOX_MAX_IMAGES = 3;
/** Neověřený podnět (kód z e-mailu nikdo neotevřel) se smaže po 24 h. */
export const TRUSTBOX_UNVERIFIED_HOURS = 24;
/** Upozornění řešitelům na neřešený podnět (AUT-044). */
export const TRUSTBOX_REMINDER_HOURS = 48;
/** Vyřešené podněty se mažou po 180 dnech od vyřešení. */
export const TRUSTBOX_RESOLVED_RETENTION_DAYS = 180;

/** E-mail ČZU: @czu.cz nebo libovolná subdoména (@studenti.czu.cz, @af.czu.cz…). */
export const CZU_EMAIL_RE = /^[^\s@]{1,64}@(?:[a-z0-9-]+\.)*czu\.cz$/i;

/** Kód: 5 skupin po 4 znacích z abecedy bez zaměnitelných znaků (≈ 100 bitů). */
export const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const CODE_RE = /^[A-HJ-NP-Z2-9]{4}(?:-[A-HJ-NP-Z2-9]{4}){4}$/;

export function normalizeCode(input: string): string {
  const raw = input.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return raw.match(/.{1,4}/g)?.join('-') ?? '';
}

export type TrustboxMessage = {
  id: string;
  author: 'reporter' | 'staff';
  kind: 'message' | 'info_request' | 'info_response';
  /** U info_request: { text, fields }, u info_response: { answers }, jinak { text }. */
  body: { text?: string; fields?: TrustboxInfoField[]; answers?: Partial<Record<TrustboxInfoField, string>> };
  images: number;
  created_at: string;
};

export type TrustboxThread = {
  label: string;
  status: TrustboxStatus;
  category: TrustboxCategory;
  created_at: string;
  messages: TrustboxMessage[];
  /** Otevřená výzva k doplnění, na kterou ještě nepřišla odpověď. */
  pendingRequest: { id: string; fields: TrustboxInfoField[]; text: string } | null;
};

export function pendingInfoRequest(messages: TrustboxMessage[]): TrustboxThread['pendingRequest'] {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const m = messages[i];
    if (m.kind === 'info_response') return null;
    if (m.kind === 'info_request') return { id: m.id, fields: m.body.fields ?? [], text: m.body.text ?? '' };
  }
  return null;
}
