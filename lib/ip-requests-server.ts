import { activeIpRules, SITE_KEYS, IP_LABEL_MAX, type IpRule } from '@/lib/site-settings';
import { loadAdminSiteSettings } from '@/lib/site-settings-server';
import { getServerSupabase } from '@/lib/supabase-server';

/** Žádost o přístup, jak ji vidí administrace. */
export type IpAccessRequest = {
  id: string;
  ip_address: string;
  requester_name: string;
  requester_contact: string;
  reason: string | null;
  status: 'pending' | 'approved' | 'rejected';
  resolved_by: string | null;
  resolved_at: string | null;
  created_at: string;
};

export const IP_REQUEST_COLUMNS = 'id, ip_address, requester_name, requester_contact, reason, status, resolved_by, resolved_at, created_at';

/**
 * Uloží žádost ze stránky 403. Čekající žádost pro stejnou IP se aktualizuje (a posune nahoru), ne duplikuje.
 * Volá jen server po validaci (service role, vědomá výjimka z pravidla 7 jako u ip-request).
 */
export async function saveIpAccessRequest(input: { ip: string; name: string; contact: string; reason: string }): Promise<boolean> {
  const supabase = getServerSupabase();
  const fields = { requester_name: input.name, requester_contact: input.contact, reason: input.reason || null };
  for (let attempt = 0; attempt < 2; attempt++) {
    const { data, error } = await supabase
      .from('ip_access_requests')
      .update({ ...fields, created_at: new Date().toISOString() })
      .eq('ip_address', input.ip)
      .eq('status', 'pending')
      .select('id');
    if (error) throw error;
    if (data?.length) return true;
    const { error: insertError } = await supabase.from('ip_access_requests').insert({ ip_address: input.ip, ...fields });
    if (!insertError) return true;
    if (insertError.code !== '23505') throw insertError;
    // Souběžná žádost stejné IP: druhý průchod ji aktualizuje.
  }
  return false;
}

/**
 * Přidá IP do `sandbox.ip_whitelist` (zachová enabled, časové okno i ostatní pravidla). Existující pravidlo se jen
 * prodlouží: trvalé zůstane trvalé a dočasné se nikdy nezkrátí.
 */
export async function addWhitelistRule(input: { ip: string; label: string; expiresAt: string | null; userId: string }) {
  const current = (await loadAdminSiteSettings()).sandbox_ip_whitelist;
  const rules: IpRule[] = current.ip_rules.map((r) => ({ ...r }));
  const label = input.label.slice(0, IP_LABEL_MAX);
  const existing = rules.find((r) => r.ip === input.ip);
  if (existing) {
    const keepsPermanent = !existing.expires_at;
    const longer = input.expiresAt === null || (existing.expires_at && Date.parse(input.expiresAt) > Date.parse(existing.expires_at));
    if (!keepsPermanent && longer) existing.expires_at = input.expiresAt;
    if (!existing.label && label) existing.label = label;
  } else {
    rules.push({ ip: input.ip, ...(label ? { label } : {}), expires_at: input.expiresAt });
  }
  const value = { enabled: current.enabled, ips: activeIpRules(rules).map((r) => r.ip), starts_at: current.starts_at, ends_at: current.ends_at, ip_rules: rules };
  const { error } = await getServerSupabase()
    .from('site_settings')
    .upsert({ key: SITE_KEYS.sandboxIpWhitelist, value, is_public: false, updated_by: input.userId }, { onConflict: 'key' });
  if (error) throw error;
  return { oldValue: current, newValue: value };
}
