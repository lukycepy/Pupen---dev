import { getServerSupabase } from '@/lib/supabase-server';

/** Aktuální verze zásad ochrany osobních údajů (zvýšit při změně textu zásad). */
export const PRIVACY_POLICY_VERSION = '2026-12';

/** Odvolatelné souhlasy. `privacy_policy` je jen potvrzení seznámení se zásadami (nelze odvolat). */
export const GDPR_CONSENT_TYPES = ['privacy_policy', 'marketing_email', 'newsletter', 'photos', 'analytics'] as const;
export type GdprConsentType = (typeof GDPR_CONSENT_TYPES)[number];
export const REVOCABLE_CONSENTS: GdprConsentType[] = ['marketing_email', 'newsletter', 'photos', 'analytics'];

export type GdprConsentRow = { id: string; consent_type: string; policy_version: string; granted: boolean; created_at: string };

export function isConsentType(v: unknown): v is GdprConsentType {
  return typeof v === 'string' && (GDPR_CONSENT_TYPES as readonly string[]).includes(v);
}

/** Historie souhlasů uživatele (append-only, nejnovější první). */
export async function listConsents(userId: string): Promise<GdprConsentRow[]> {
  const res = await getServerSupabase()
    .from('gdpr_consents')
    .select('id, consent_type, policy_version, granted, created_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(500);
  if (res.error) throw res.error;
  return (res.data || []) as GdprConsentRow[];
}

/** Aktuální stav = poslední záznam pro každý typ. */
export function currentConsentState(rows: GdprConsentRow[]) {
  const out: Record<string, { granted: boolean; policy_version: string; at: string } | null> = {};
  for (const t of GDPR_CONSENT_TYPES) out[t] = null;
  for (const r of rows) if (out[r.consent_type] === null) out[r.consent_type] = { granted: r.granted, policy_version: r.policy_version, at: r.created_at };
  return out;
}

export async function recordConsent(userId: string, type: GdprConsentType, granted: boolean) {
  const res = await getServerSupabase()
    .from('gdpr_consents')
    .insert([{ user_id: userId, consent_type: type, policy_version: PRIVACY_POLICY_VERSION, granted }])
    .select('id, consent_type, policy_version, granted, created_at')
    .single();
  if (res.error) throw res.error;
  return res.data as GdprConsentRow;
}
