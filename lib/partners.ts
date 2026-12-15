/** Modul Partneři & CRM: sdílené konstanty, typy a čisté funkce. */
export const PARTNERS_MODULE = 'partners' as const;
export const PARTNER_KINDS = ['partner', 'sponsor', 'supplier', 'faculty', 'media', 'other'] as const;
export type PartnerKind = (typeof PARTNER_KINDS)[number];
export const PARTNER_STAGES = ['lead', 'contacted', 'negotiating', 'active', 'paused', 'ended'] as const;
export type PartnerStage = (typeof PARTNER_STAGES)[number];
export const PARTNER_TIERS = ['general', 'gold', 'silver', 'bronze', 'partner', 'media', 'faculty'] as const;
export type PartnerTier = (typeof PARTNER_TIERS)[number];
export const INTERACTION_KINDS = ['email', 'call', 'meeting', 'note'] as const;
export type InteractionKind = (typeof INTERACTION_KINDS)[number];
export const PARTNER_CONTRACTS_BUCKET = 'partner-contracts';

export type PartnerOrg = {
  id: string;
  name: string;
  ico: string | null;
  dic: string | null;
  address: string;
  website: string | null;
  kind: PartnerKind;
  stage: PartnerStage;
  notes: string;
  owner_id: string | null;
  next_followup_on: string | null;
  followup_note: string;
  is_public: boolean;
  public_tier: PartnerTier;
  logo_url: string | null;
  public_url: string | null;
  public_text_cs: string;
  public_text_en: string;
  public_position: number;
  created_at: string;
  updated_at: string;
};

export type PartnerContact = { id: string; org_id: string; name: string; role: string; email: string | null; phone: string | null; note: string };
export type PartnerInteraction = { id: string; org_id: string; kind: InteractionKind; happened_on: string; summary: string; created_at: string };
export type PartnerContract = {
  id: string;
  org_id: string;
  title: string;
  value_czk: number | null;
  starts_on: string | null;
  ends_on: string | null;
  renewal_notice_days: number;
  has_file: boolean;
  notes: string;
};
export type PartnerPage = { intro_cs: string; intro_en: string; offer_cs: string; offer_en: string; media_kit_url: string | null; contact_email: string | null };
export type PublicPartner = { id: string; name: string; tier: PartnerTier; logo_url: string | null; url: string | null; text_cs: string; text_en: string };

export const ORG_COLUMNS =
  'id, name, ico, dic, address, website, kind, stage, notes, owner_id, next_followup_on, followup_note, is_public, public_tier, logo_url, public_url, public_text_cs, public_text_en, public_position, created_at, updated_at';
export const CONTACT_COLUMNS = 'id, org_id, name, role, email, phone, note';
export const INTERACTION_COLUMNS = 'id, org_id, kind, happened_on, summary, created_at';
export const CONTRACT_COLUMNS = 'id, org_id, title, value_czk, starts_on, ends_on, renewal_notice_days, file_path, notes';
export const PAGE_COLUMNS = 'intro_cs, intro_en, offer_cs, offer_en, media_kit_url, contact_email';

/** Kontrolní součet IČO (mod 11), aby se do ARES neposílaly nesmysly. */
export function isValidIco(ico: string): boolean {
  if (!/^[0-9]{8}$/.test(ico)) return false;
  const digits = ico.split('').map(Number);
  const sum = digits.slice(0, 7).reduce((acc, d, i) => acc + d * (8 - i), 0);
  const check = (11 - (sum % 11)) % 10;
  return check === digits[7];
}

export function normalizeIco(value: string): string {
  return value.replace(/\s+/g, '').padStart(8, '0');
}

/** Pořadí úrovní na veřejné stránce. */
export const TIER_ORDER: Record<PartnerTier, number> = { general: 0, gold: 1, silver: 2, bronze: 3, partner: 4, faculty: 5, media: 6 };

export function groupByTier(partners: PublicPartner[]): Array<{ tier: PartnerTier; items: PublicPartner[] }> {
  const map = new Map<PartnerTier, PublicPartner[]>();
  for (const p of partners) map.set(p.tier, [...(map.get(p.tier) ?? []), p]);
  return [...map.entries()].sort((a, b) => TIER_ORDER[a[0]] - TIER_ORDER[b[0]]).map(([tier, items]) => ({ tier, items }));
}

/** Smlouva končí do `renewal_notice_days` dní (nebo už skončila a ještě je to do 30 dní zpět). */
export function contractExpiring(contract: Pick<PartnerContract, 'ends_on' | 'renewal_notice_days'>, today: string): boolean {
  if (!contract.ends_on) return false;
  const days = Math.round((Date.parse(`${contract.ends_on}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
  return days <= contract.renewal_notice_days && days >= -30;
}

export function followupDue(org: Pick<PartnerOrg, 'next_followup_on'>, today: string): boolean {
  return !!org.next_followup_on && org.next_followup_on <= today;
}
