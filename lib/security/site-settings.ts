import { getServerSupabase } from '@/lib/supabase-server';

/** Bezpečnostní a dokumentová nastavení ze singletonu `site_settings` (jen server, service role). */
export type SecuritySiteSettings = {
  require_admin_2fa: boolean;
  audit_backup_emails: string[];
  audit_retention_last_run_at: string | null;
  audit_retention_last_error: string | null;
  pdf_attach_stamp: boolean;
  pdf_stamp_path: string | null;
  pdf_signature_path: string | null;
};

const DEFAULTS: SecuritySiteSettings = {
  require_admin_2fa: false,
  audit_backup_emails: [],
  audit_retention_last_run_at: null,
  audit_retention_last_error: null,
  pdf_attach_stamp: false,
  pdf_stamp_path: null,
  pdf_signature_path: null,
};

const TTL_MS = 15_000;
const g = globalThis as unknown as { __PUPEN_SEC_SETTINGS__?: { at: number; v: SecuritySiteSettings } | null };

export function clearSecuritySettingsCache() {
  g.__PUPEN_SEC_SETTINGS__ = null;
}

export async function getSecuritySettings(fresh = false): Promise<SecuritySiteSettings> {
  const c = g.__PUPEN_SEC_SETTINGS__;
  if (!fresh && c && Date.now() - c.at < TTL_MS) return c.v;
  let v = { ...DEFAULTS };
  try {
    const res = await getServerSupabase().from('site_settings').select('*').eq('id', 1).maybeSingle();
    if (!res.error && res.data) {
      const r = res.data as Partial<SecuritySiteSettings>;
      v = {
        require_admin_2fa: r.require_admin_2fa === true,
        audit_backup_emails: Array.isArray(r.audit_backup_emails) ? r.audit_backup_emails.filter(Boolean) : [],
        audit_retention_last_run_at: r.audit_retention_last_run_at || null,
        audit_retention_last_error: r.audit_retention_last_error || null,
        pdf_attach_stamp: r.pdf_attach_stamp === true,
        pdf_stamp_path: r.pdf_stamp_path || null,
        pdf_signature_path: r.pdf_signature_path || null,
      };
    }
  } catch {}
  g.__PUPEN_SEC_SETTINGS__ = { at: Date.now(), v };
  return v;
}

export async function updateSecuritySettings(patch: Partial<SecuritySiteSettings>, updatedBy: string | null) {
  const res = await getServerSupabase()
    .from('site_settings')
    .upsert([{ id: 1, ...patch, updated_at: new Date().toISOString(), updated_by: updatedBy }], { onConflict: 'id' });
  clearSecuritySettingsCache();
  if (res.error) throw res.error;
}

/** Čárkou/řádky oddělené e-maily → unikátní validní seznam (max. 10). */
export function parseEmailList(input: unknown): string[] {
  const raw = Array.isArray(input) ? input.join(',') : String(input ?? '');
  const out = raw
    .split(/[,;\s]+/)
    .map((e) => e.trim().toLowerCase())
    .filter((e) => /^[^\s@]{1,64}@[^\s@]+\.[a-z]{2,}$/i.test(e));
  return Array.from(new Set(out)).slice(0, 10);
}
