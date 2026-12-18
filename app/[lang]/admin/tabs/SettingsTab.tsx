'use client';

import MfaPanel from '../MfaPanel';
import ProcessingRegister from './ProcessingRegister';
import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Save, Trash2 } from 'lucide-react';
import Notice from '@/app/components/ui/Notice';
import FormField from '@/app/components/ui/FormField';
import { checkboxClass, dangerButtonClass, inputClass, labelClass, primaryButtonClass, smallButtonClass } from '@/app/components/ui/formStyles';
import { PUBLIC_SITE_SETTINGS_QUERY_KEY } from '@/app/components/site/usePublicSiteSettings';
import { useToast } from '@/app/context/ToastContext';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { authFetch } from '@/lib/auth-fetch';
import { isValidIpOrCidr } from '@/lib/client-ip';
import { fmt } from '@/lib/format';
import { MODULE_VISIBILITIES, type ModuleVisibility } from '@/lib/rbac';
import { AUDIT_RETENTION_DAYS, BANNER_MAX_LENGTH, EMAIL_RE, IP_LABEL_MAX, whitelistState, type WhitelistState, type AdminSiteSettings, type AuthMethodKey, type AuthMethods } from '@/lib/site-settings';
import { useAdminErrorMessage } from '../useAdminErrorMessage';
import BlockPageEditor from './BlockPageEditor';
import { ADMIN_OVERVIEW_QUERY_KEY } from './DashboardTab';
import { LoadError, Loading, cardClass, cardTitleClass, formatDateTime, useModuleName } from './shared';
import type { SecurityEventSummary } from '@/lib/security-events';

type SettingsResponse = {
  modules: { module_key: string; visibility: ModuleVisibility; updated_at: string }[];
  site: AdminSiteSettings;
  implementedAuthMethods: AuthMethodKey[];
  clientIp: string | null;
  mailMode: 'smtp' | 'direct' | 'none';
  canEdit: boolean;
};

type Patch = Partial<{
  module: { module_key: string; visibility: ModuleVisibility };
  site: { name: string; contact_email: string; banner: AdminSiteSettings['banner'] };
  auth_methods: Partial<AuthMethods>;
  audit_export: AdminSiteSettings['audit_export'];
  admin_2fa_required: boolean;
  sandbox_ip_whitelist: Omit<AdminSiteSettings['sandbox_ip_whitelist'], 'ips' | 'ip_rules'> & {
    ip_rules: { ip: string; label?: string; expires_at: string | null }[];
  };
  sandbox_ip_block_page: AdminSiteSettings['sandbox_ip_block_page'];
  gdpr_self_service: AdminSiteSettings['gdpr_self_service'];
  maintenance: AdminSiteSettings['maintenance'];
  readonly: AdminSiteSettings['readonly'];
  sandbox_banner: AdminSiteSettings['sandbox_banner'];
}>;

const QUERY_KEY = ['admin', 'settings'] as const;

const splitLines = (value: string) =>
  value
    .split(/[\n,;]+/)
    .map((v) => v.trim())
    .filter(Boolean);

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className={cardClass}>
      <h2 className={cardTitleClass}>{title}</h2>
      {hint ? <p className="mt-2 text-sm font-medium text-stone-600 dark:text-stone-300">{hint}</p> : null}
      <div className="mt-6">{children}</div>
    </section>
  );
}

function Toggle({ label, checked, onChange, disabled, hint }: { label: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; hint?: string }) {
  return (
    <label className="flex items-start gap-3 text-sm font-bold text-black dark:text-white">
      <input type="checkbox" className={`${checkboxClass} mt-0.5`} checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span>
        {label}
        {hint ? <span className="mt-1 block text-xs font-medium text-stone-500 dark:text-stone-400">{hint}</span> : null}
      </span>
    </label>
  );
}

export default function SettingsTab({ canEdit }: { canEdit: boolean }) {
  const t = useDictionary().admin;
  const errorMessage = useAdminErrorMessage();
  const query = useQuery({ queryKey: QUERY_KEY, queryFn: () => authFetch<SettingsResponse>('/api/admin/settings') });

  if (query.isPending) return <Loading />;
  if (query.isError) return <LoadError message={errorMessage(query.error)} onRetry={() => void query.refetch()} />;

  const editable = canEdit && query.data.canEdit;
  return (
    <div className="space-y-6">
      {!editable ? <Notice tone="info">{t.states.readOnly}</Notice> : null}
      <ModulesSection data={query.data} editable={editable} />
      <SiteSection data={query.data} editable={editable} />
      <AuthMethodsSection data={query.data} editable={editable} />
      <MfaSection data={query.data} editable={editable} />
      <ProcessingRegister editable={editable} />
      <AuditExportSection data={query.data} editable={editable} />
      <GdprSelfServiceSection data={query.data} editable={editable} />
      <MaintenanceSection data={query.data} editable={editable} />
      <SecurityEventsSection />
      <SandboxSection data={query.data} editable={editable} />
    </div>
  );
}

function useSettingsMutation() {
  const t = useDictionary().admin;
  const errorMessage = useAdminErrorMessage();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (patch: Patch) => authFetch<SettingsResponse>('/api/admin/settings', { method: 'PATCH', body: JSON.stringify(patch) }),
    onSuccess: (data) => {
      queryClient.setQueryData(QUERY_KEY, data);
      void queryClient.invalidateQueries({ queryKey: PUBLIC_SITE_SETTINGS_QUERY_KEY });
      void queryClient.invalidateQueries({ queryKey: ADMIN_OVERVIEW_QUERY_KEY });
      showToast(t.settings.saved, 'success');
    },
    onError: (error) => showToast(errorMessage(error), 'error'),
  });
}

function SaveButton({ busy, disabled }: { busy: boolean; disabled?: boolean }) {
  const t = useDictionary().admin.settings;
  return (
    <button type="submit" disabled={busy || disabled} className={primaryButtonClass}>
      <Save size={16} aria-hidden="true" />
      {busy ? t.saving : t.save}
    </button>
  );
}

// ---------------------------------------------------------------------------

function ModulesSection({ data, editable }: { data: SettingsResponse; editable: boolean }) {
  const t = useDictionary().admin;
  const moduleName = useModuleName();
  const mutation = useSettingsMutation();

  return (
    <Section title={t.settings.modulesTitle} hint={t.settings.modulesHint}>
      {data.modules.length === 0 ? (
        <p className="text-sm font-medium text-stone-500 dark:text-stone-400">{t.settings.modulesEmpty}</p>
      ) : (
        <ul className="space-y-4">
          {data.modules.map((mod) => (
            <li key={mod.module_key} className="flex flex-col gap-3 border-b border-stone-200 pb-4 last:border-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between dark:border-stone-800">
              <div>
                <p className="font-bold text-black dark:text-white">{moduleName(mod.module_key)}</p>
                <p className="font-mono text-xs text-stone-500 dark:text-stone-400">{mod.module_key}</p>
              </div>
              <div role="radiogroup" aria-label={fmt(t.settings.visibilityLabel, { name: moduleName(mod.module_key) })} className="flex flex-wrap gap-1 rounded-xl border-2 border-black p-1 dark:border-white">
                {MODULE_VISIBILITIES.map((visibility) => {
                  const selected = mod.visibility === visibility;
                  return (
                    <button
                      key={visibility}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      disabled={!editable || mutation.isPending}
                      onClick={() => !selected && mutation.mutate({ module: { module_key: mod.module_key, visibility } })}
                      className={`rounded-lg px-3 py-1.5 text-[11px] font-black uppercase tracking-[0.08em] transition focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500 disabled:cursor-not-allowed ${
                        selected
                          ? 'bg-green-600 text-white dark:bg-green-500 dark:text-black'
                          : 'text-black hover:text-green-600 disabled:opacity-60 dark:text-white dark:hover:text-green-400'
                      }`}
                    >
                      {t.visibility[visibility]}
                    </button>
                  );
                })}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function SiteSection({ data, editable }: { data: SettingsResponse; editable: boolean }) {
  const t = useDictionary().admin.settings;
  const mutation = useSettingsMutation();
  const [name, setName] = useState(data.site.name ?? '');
  const [email, setEmail] = useState(data.site.contact_email ?? '');
  const [emailError, setEmailError] = useState<string | null>(null);

  useEffect(() => {
    setName(data.site.name ?? '');
    setEmail(data.site.contact_email ?? '');
  }, [data.site.name, data.site.contact_email]);

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!EMAIL_RE.test(email.trim())) {
      setEmailError(t.invalidEmail);
      return;
    }
    setEmailError(null);
    // Banner se edituje v záložce Obsah & zprávy (BannerSection), tady se posílá beze změny.
    mutation.mutate({ site: { name: name.trim(), contact_email: email.trim(), banner: data.site.banner } });
  };

  return (
    <Section title={t.siteTitle}>
      <form onSubmit={onSubmit} className="space-y-5">
        <div className="grid gap-5 md:grid-cols-2">
          <FormField label={t.siteName} value={name} onChange={(e) => setName(e.target.value)} maxLength={120} required disabled={!editable} />
          <FormField label={t.contactEmail} type="email" value={email} onChange={(e) => setEmail(e.target.value)} error={emailError} required disabled={!editable} />
        </div>
        {editable ? <SaveButton busy={mutation.isPending} /> : null}
      </form>
    </Section>
  );
}

/**
 * Urgentní banner nahoře na webu (WEB-022, výchozí vypnutý). Vykresluje ho záložka Obsah & zprávy,
 * ukládá se přes /api/admin/settings, takže vyžaduje oprávnění k modulu settings.
 */
export function BannerSection() {
  const t = useDictionary().admin;
  const errorMessage = useAdminErrorMessage();
  const query = useQuery({ queryKey: QUERY_KEY, queryFn: () => authFetch<SettingsResponse>('/api/admin/settings') });
  const mutation = useSettingsMutation();
  const [banner, setBanner] = useState<AdminSiteSettings['banner'] | null>(null);

  useEffect(() => {
    if (query.data) setBanner(query.data.site.banner);
  }, [query.data]);

  if (query.isPending || !banner) return <Loading />;
  if (query.isError) return <LoadError message={errorMessage(query.error)} onRetry={() => void query.refetch()} />;
  const data = query.data;
  const editable = data.canEdit;

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    mutation.mutate({ site: { name: data.site.name ?? '', contact_email: data.site.contact_email ?? '', banner } });
  };

  return (
    <Section title={t.settings.bannerTitle} hint={t.content.banner.hint}>
      {!editable ? <Notice tone="info">{t.states.readOnly}</Notice> : null}
      <form onSubmit={onSubmit} className="mt-4 space-y-5">
        <Toggle label={t.settings.bannerEnabled} checked={banner.enabled} disabled={!editable} onChange={(enabled) => setBanner((b) => (b ? { ...b, enabled } : b))} />
        <div className="grid gap-5 md:grid-cols-2">
          {(['text_cs', 'text_en'] as const).map((field) => (
            <div key={field}>
              <label htmlFor={`banner-${field}`} className={labelClass}>
                {field === 'text_cs' ? t.settings.bannerTextCs : t.settings.bannerTextEn}
              </label>
              <textarea
                id={`banner-${field}`}
                rows={3}
                maxLength={BANNER_MAX_LENGTH}
                value={banner[field]}
                disabled={!editable}
                onChange={(e) => setBanner((b) => (b ? { ...b, [field]: e.target.value } : b))}
                className={inputClass}
              />
            </div>
          ))}
        </div>
        <p className="text-xs font-medium text-stone-500 dark:text-stone-400">{fmt(t.settings.bannerHint, { max: BANNER_MAX_LENGTH })}</p>
        {editable ? <SaveButton busy={mutation.isPending} /> : null}
      </form>
    </Section>
  );
}

function AuthMethodsSection({ data, editable }: { data: SettingsResponse; editable: boolean }) {
  const t = useDictionary().admin.settings;
  const labels = t.authMethods as Record<string, string>;
  const mutation = useSettingsMutation();
  const [methods, setMethods] = useState<AuthMethods>(data.site.auth_methods);
  useEffect(() => setMethods(data.site.auth_methods), [data.site.auth_methods]);

  // Zobrazují se jen metody, které jsou hotové (názvy metod ze slovníku).
  const visible = data.implementedAuthMethods.filter((key) => key in labels);
  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    mutation.mutate({ auth_methods: Object.fromEntries(visible.map((key) => [key, methods[key]])) });
  };

  return (
    <Section title={t.authTitle} hint={t.authHint}>
      <form onSubmit={onSubmit} className="space-y-4">
        {visible.map((key) => (
          <Toggle
            key={key}
            label={labels[key]}
            hint={key === 'google' ? t.googleHint : undefined}
            checked={methods[key]}
            disabled={!editable}
            onChange={(checked) => setMethods((m) => ({ ...m, [key]: checked }))}
          />
        ))}
        {editable ? (
          <div className="pt-2">
            <SaveButton busy={mutation.isPending} />
          </div>
        ) : null}
      </form>
    </Section>
  );
}

function AuditExportSection({ data, editable }: { data: SettingsResponse; editable: boolean }) {
  const t = useDictionary().admin.settings;
  const mutation = useSettingsMutation();
  const [enabled, setEnabled] = useState(data.site.audit_export.enabled);
  const [recipients, setRecipients] = useState(data.site.audit_export.recipients.join('\n'));
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setEnabled(data.site.audit_export.enabled);
    setRecipients(data.site.audit_export.recipients.join('\n'));
  }, [data.site.audit_export]);

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const list = splitLines(recipients);
    const invalid = list.find((r) => !EMAIL_RE.test(r));
    if (invalid || (enabled && list.length === 0)) {
      setError(t.invalidEmail);
      return;
    }
    setError(null);
    mutation.mutate({ audit_export: { enabled, recipients: list } });
  };

  return (
    <Section title={t.auditTitle} hint={fmt(t.auditHint, { days: AUDIT_RETENTION_DAYS })}>
      <form onSubmit={onSubmit} className="space-y-5">
        <Toggle label={t.auditEnabled} checked={enabled} disabled={!editable} onChange={setEnabled} />
        <div>
          <label htmlFor="audit-recipients" className={labelClass}>
            {t.auditRecipients}
          </label>
          <textarea
            id="audit-recipients"
            rows={3}
            value={recipients}
            disabled={!editable}
            onChange={(e) => setRecipients(e.target.value)}
            aria-invalid={error ? true : undefined}
            className={inputClass}
          />
          {error ? <p className="mt-2 text-xs font-bold text-red-600 dark:text-red-400">{error}</p> : null}
        </div>
        {editable ? <SaveButton busy={mutation.isPending} /> : null}
      </form>
    </Section>
  );
}

/** SEC-028: přehled bezpečnostních událostí (neúspěšná přihlášení, upozornění). Jen počty, bez identifikace osob. */
function SecurityEventsSection() {
  const t = useDictionary().admin.settings;
  const lang = useLang();
  const errorMessage = useAdminErrorMessage();
  const query = useQuery({ queryKey: ['admin', 'security-events'], queryFn: () => authFetch<SecurityEventSummary>('/api/admin/security-events') });
  return (
    <Section title={t.securityTitle} hint={t.securityHint}>
      {query.isPending ? <Loading /> : query.isError ? <LoadError message={errorMessage(query.error)} onRetry={() => void query.refetch()} /> : (
        <div className="space-y-4">
          <dl className="grid grid-cols-3 gap-3">
            {[[t.securityFailed24h, query.data.failed24h], [t.securityFailed7d, query.data.failed7d], [t.securityAlerts7d, query.data.alerts7d]].map(([label, value]) => (
              <div key={String(label)} className="rounded-2xl border-2 border-black p-4 dark:border-white">
                <dt className="text-[11px] font-black uppercase tracking-[0.12em] text-stone-600 dark:text-stone-400">{label}</dt>
                <dd className="mt-1 text-2xl font-black tabular-nums text-black dark:text-white">{value}</dd>
              </div>
            ))}
          </dl>
          {query.data.recent.length ? (
            <ul className="space-y-1 text-xs font-medium text-stone-600 dark:text-stone-300">
              {query.data.recent.map((e) => (
                <li key={e.id}>
                  {formatDateTime(e.created_at, lang)} · {e.kind === 'login_alert' ? t.securityKindAlert : t.securityKindFailed}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      )}
    </Section>
  );
}

/** ADM-017 režim údržby a ADM-055 sandbox banner (CUST-001: výchozí vypnuto). */
function MaintenanceSection({ data, editable }: { data: SettingsResponse; editable: boolean }) {
  const t = useDictionary().admin.settings;
  const mutation = useSettingsMutation();
  const [value, setValue] = useState(data.site.maintenance);
  const [sandbox, setSandbox] = useState(data.site.sandbox_banner);
  const [readonlyMode, setReadonlyMode] = useState(data.site.readonly);
  useEffect(() => setReadonlyMode(data.site.readonly), [data.site.readonly]);
  useEffect(() => setValue(data.site.maintenance), [data.site.maintenance]);
  useEffect(() => setSandbox(data.site.sandbox_banner), [data.site.sandbox_banner]);
  return (
    <Section title={t.maintenanceTitle} hint={t.maintenanceHint}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          mutation.mutate({ maintenance: value, sandbox_banner: sandbox, readonly: readonlyMode });
        }}
        className="space-y-5"
      >
        <Toggle label={t.maintenanceEnabled} hint={t.maintenanceEnabledHint} checked={value.enabled} disabled={!editable} onChange={(v) => setValue({ ...value, enabled: v })} />
        <label className="block text-xs font-black uppercase tracking-[0.12em] text-stone-700 dark:text-stone-300">
          {t.maintenanceMessageCs}
          <textarea className={`${inputClass} mt-1 normal-case tracking-normal`} rows={3} maxLength={600} value={value.message_cs} disabled={!editable} onChange={(e) => setValue({ ...value, message_cs: e.target.value })} />
        </label>
        <label className="block text-xs font-black uppercase tracking-[0.12em] text-stone-700 dark:text-stone-300">
          {t.maintenanceMessageEn}
          <textarea className={`${inputClass} mt-1 normal-case tracking-normal`} rows={3} maxLength={600} value={value.message_en} disabled={!editable} onChange={(e) => setValue({ ...value, message_en: e.target.value })} />
        </label>
        <Toggle label={t.readonlyEnabled} hint={t.readonlyHint} checked={readonlyMode.enabled} disabled={!editable} onChange={(v) => setReadonlyMode({ enabled: v })} />
        <Toggle label={t.sandboxBannerEnabled} hint={t.sandboxBannerHint} checked={sandbox.enabled} disabled={!editable} onChange={(v) => setSandbox({ enabled: v })} />
        {editable ? <SaveButton busy={mutation.isPending} /> : null}
      </form>
    </Section>
  );
}

/** SEC-013 / SEC-014: samoobslužný export dat a výmaz účtu (CUST-001: výchozí vypnuto). */
function MfaSection({ data, editable }: { data: SettingsResponse; editable: boolean }) {
  const t = useDictionary().admin.mfa;
  const mutation = useSettingsMutation();
  const required = data.site.admin_2fa_required;
  return (
    <Section title={t.title} hint={t.hint}>
      <MfaPanel />
      <Toggle label={t.require} hint={t.requireHint} checked={required} disabled={!editable || mutation.isPending} onChange={(v) => mutation.mutate({ admin_2fa_required: v })} />
    </Section>
  );
}

function GdprSelfServiceSection({ data, editable }: { data: SettingsResponse; editable: boolean }) {
  const t = useDictionary().admin.settings;
  const mutation = useSettingsMutation();
  const [value, setValue] = useState(data.site.gdpr_self_service);
  useEffect(() => setValue(data.site.gdpr_self_service), [data.site.gdpr_self_service]);
  return (
    <Section title={t.gdprTitle} hint={t.gdprHint}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          mutation.mutate({ gdpr_self_service: value });
        }}
        className="space-y-5"
      >
        <Toggle label={t.gdprExport} hint={t.gdprExportHint} checked={value.export} disabled={!editable} onChange={(v) => setValue({ ...value, export: v })} />
        <Toggle label={t.gdprErase} hint={t.gdprEraseHint} checked={value.erase} disabled={!editable} onChange={(v) => setValue({ ...value, erase: v })} />
        {editable ? <SaveButton busy={mutation.isPending} /> : null}
      </form>
    </Section>
  );
}

type RuleMode = 'permanent' | '24h' | '7d' | 'until';
type RuleRow = { key: number; ip: string; label: string; mode: RuleMode; expires: string };
type ScheduleMode = 'unlimited' | 'duration' | 'window';

/** Loopback adresy proxy pouští automaticky (přímý lokální požadavek), v seznamu se neukazují, ale zůstávají v uložených pravidlech. */
const SYSTEM_IPS = new Set(['127.0.0.1', '::1']);
const initialMode = (s: { starts_at: string | null; ends_at: string | null }): ScheduleMode => (s.starts_at ? 'window' : s.ends_at ? 'duration' : 'unlimited');
const DURATION_PRESETS = [1, 3, 7, 14, 30] as const;

/** ISO UTC → hodnota pro `datetime-local` v místním čase prohlížeče. */
function toLocalInput(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Hodnota `datetime-local` (místní čas) → ISO UTC; prázdná nebo neplatná = null. */
function fromLocalInput(value: string): string | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

let ruleKeySeq = 0;
type SavedRule = AdminSiteSettings['sandbox_ip_whitelist']['ip_rules'][number];
const toRows = (rules: SavedRule[]): RuleRow[] =>
  rules.filter((r) => !SYSTEM_IPS.has(r.ip)).map((r) => ({ key: ++ruleKeySeq, ip: r.ip, label: r.label ?? '', mode: r.expires_at ? 'until' : 'permanent', expires: toLocalInput(r.expires_at) }));

const inHours = (hours: number) => toLocalInput(new Date(Date.now() + hours * 3_600_000).toISOString());

const STATE_BADGE: Record<WhitelistState, string> = {
  off: 'border-stone-400 bg-stone-100 text-stone-700 dark:border-stone-500 dark:bg-stone-900 dark:text-stone-300',
  active: 'border-green-600 bg-green-50 text-green-700 dark:border-green-500 dark:bg-green-950 dark:text-green-300',
  active_until: 'border-green-600 bg-green-50 text-green-700 dark:border-green-500 dark:bg-green-950 dark:text-green-300',
  scheduled: 'border-amber-500 bg-amber-50 text-amber-800 dark:border-amber-400 dark:bg-amber-950 dark:text-amber-200',
  expired: 'border-red-600 bg-red-50 text-red-700 dark:border-red-500 dark:bg-red-950 dark:text-red-300',
};

/** „2 d 14 h 32 m 10 s“ (nulové vedoucí jednotky se vynechají). */
function formatRemaining(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(total / 86400);
  const h = Math.floor((total % 86400) / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return [d ? `${d} d` : '', d || h ? `${h} h` : '', d || h || m ? `${m} m` : '', `${s} s`].filter(Boolean).join(' ');
}

function SandboxSection({ data, editable }: { data: SettingsResponse; editable: boolean }) {
  const t = useDictionary().admin.settings;
  const lang = useLang();
  const mutation = useSettingsMutation();
  const saved = data.site.sandbox_ip_whitelist;
  const [enabled, setEnabled] = useState(saved.enabled);
  const [mode, setMode] = useState<ScheduleMode>(initialMode(saved));
  const [startsAt, setStartsAt] = useState(toLocalInput(saved.starts_at));
  const [endsAt, setEndsAt] = useState(toLocalInput(saved.ends_at));
  const [customAmount, setCustomAmount] = useState('');
  const [customUnit, setCustomUnit] = useState<'days' | 'hours'>('days');
  const [rows, setRows] = useState<RuleRow[]>(() => toRows(saved.ip_rules));
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    setEnabled(saved.enabled);
    setMode(initialMode(saved));
    setStartsAt(toLocalInput(saved.starts_at));
    setEndsAt(toLocalInput(saved.ends_at));
    setRows(toRows(saved.ip_rules));
  }, [saved]);

  // Živý odpočet po sekundách (jen když je co odpočítávat).
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const startsIso = mode === 'window' ? fromLocalInput(startsAt) : null;
  const endsIso = mode === 'unlimited' ? null : fromLocalInput(endsAt);
  const state = whitelistState({ enabled, starts_at: startsIso, ends_at: endsIso }, now);
  const formatDate = (iso: string | null) => (iso ? new Date(iso).toLocaleString(lang === 'en' ? 'en-GB' : 'cs-CZ', { timeZone: 'Europe/Prague', dateStyle: 'medium', timeStyle: 'medium' }) : '');
  const stateLabel = {
    off: t.stateOff,
    active: t.stateActive,
    scheduled: fmt(t.stateScheduled, { date: formatDate(startsIso) }),
    active_until: fmt(t.stateActiveUntil, { date: formatDate(endsIso) }),
    expired: t.stateExpired,
  }[state];
  const countdown =
    state === 'scheduled' && startsIso
      ? fmt(t.countdownStarts, { time: formatRemaining(Date.parse(startsIso) - now) })
      : state === 'active_until' && endsIso
        ? fmt(t.countdownEnds, { time: formatRemaining(Date.parse(endsIso) - now) })
        : null;

  const changeMode = (next: ScheduleMode) => {
    setMode(next);
    if (next === 'unlimited') {
      setStartsAt('');
      setEndsAt('');
    } else if (next === 'duration') {
      setStartsAt('');
      if (!endsAt) setEndsAt(inHours(24));
    }
  };
  const customHours = Number(customAmount) * (customUnit === 'days' ? 24 : 1);
  const updateRow = (key: number, patch: Partial<RuleRow>) => setRows((list) => list.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const changeRuleMode = (key: number, next: RuleMode) =>
    updateRow(key, { mode: next, expires: next === 'permanent' ? '' : next === '24h' ? inHours(24) : next === '7d' ? inHours(168) : inHours(24) });

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const filled = rows.filter((r) => r.ip.trim());
    const invalid = filled.find((r) => !isValidIpOrCidr(r.ip.trim()));
    if (invalid) {
      setError(fmt(t.invalidIp, { value: invalid.ip.trim() }));
      return;
    }
    if (mode !== 'unlimited' && !endsIso) {
      setError(t.invalidSchedule);
      return;
    }
    if (startsIso && endsIso && Date.parse(endsIso) <= Date.parse(startsIso)) {
      setError(t.invalidSchedule);
      return;
    }
    setError(null);
    const hidden = saved.ip_rules.filter((r) => SYSTEM_IPS.has(r.ip)).map((r) => ({ ip: r.ip, ...(r.label ? { label: r.label } : {}), expires_at: r.expires_at ?? null }));
    mutation.mutate({
      sandbox_ip_whitelist: {
        enabled,
        starts_at: startsIso,
        ends_at: endsIso,
        ip_rules: [...hidden, ...filled.map((r) => ({ ip: r.ip.trim(), ...(r.label.trim() ? { label: r.label.trim() } : {}), expires_at: r.mode === 'permanent' ? null : fromLocalInput(r.expires) }))],
      },
    });
  };

  const modeBtn = (active: boolean) =>
    `rounded-xl border-2 px-3 py-1.5 text-xs font-black transition focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500 ${
      active ? 'border-green-600 bg-green-600 text-white dark:border-green-500 dark:bg-green-500 dark:text-black' : 'border-black bg-white text-black hover:border-green-600 dark:border-white dark:bg-black dark:text-white dark:hover:border-green-500'
    }`;

  return (
    <Section title={t.sandboxTitle} hint={t.sandboxHint}>
      <form onSubmit={onSubmit} className="space-y-5">
        <Toggle label={t.sandboxEnabled} checked={enabled} disabled={!editable} onChange={setEnabled} />

        <fieldset className="space-y-3 rounded-2xl border-2 border-black p-4 dark:border-white" disabled={!editable}>
          <legend className="px-1 text-xs font-black uppercase tracking-[0.12em] text-black dark:text-white">{t.scheduleTitle}</legend>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t.scheduleTitle}>
              {(['unlimited', 'duration', 'window'] as const).map((m) => (
                <button key={m} type="button" role="radio" aria-checked={mode === m} className={modeBtn(mode === m)} onClick={() => changeMode(m)}>
                  {t.scheduleModes[m]}
                </button>
              ))}
            </div>
            <span role="status" className={`rounded-xl border-2 px-3 py-1 text-xs font-black ${STATE_BADGE[state]}`}>
              {stateLabel}
            </span>
          </div>

          {mode === 'duration' ? (
            <div className="flex flex-wrap items-center gap-2">
              {DURATION_PRESETS.map((days) => (
                <button key={days} type="button" className={smallButtonClass} onClick={() => setEndsAt(inHours(days * 24))}>
                  {t.presets[String(days) as keyof typeof t.presets]}
                </button>
              ))}
              <span className="mx-1 text-xs font-bold text-stone-500 dark:text-stone-400">{t.customDuration}</span>
              <input
                type="number"
                min={1}
                max={3650}
                inputMode="numeric"
                aria-label={t.customDuration}
                value={customAmount}
                onChange={(e) => setCustomAmount(e.target.value)}
                className={`${inputClass} !w-20`}
              />
              <select aria-label={t.customUnit} value={customUnit} onChange={(e) => setCustomUnit(e.target.value as 'days' | 'hours')} className={`${inputClass} !w-auto`}>
                <option value="days">{t.unitDays}</option>
                <option value="hours">{t.unitHours}</option>
              </select>
              <button type="button" className={smallButtonClass} disabled={!(customHours >= 1)} onClick={() => setEndsAt(inHours(customHours))}>
                {t.applyDuration}
              </button>
            </div>
          ) : null}

          {mode !== 'unlimited' ? (
            <div className="grid gap-3 sm:grid-cols-2">
              {mode === 'window' ? (
                <div>
                  <label htmlFor="sandbox-starts" className={labelClass}>
                    {t.startsAt}
                  </label>
                  <input id="sandbox-starts" type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} className={inputClass} />
                </div>
              ) : null}
              <div>
                <label htmlFor="sandbox-ends" className={labelClass}>
                  {mode === 'window' ? t.windowEnd : t.endsAt}
                </label>
                <input id="sandbox-ends" type="datetime-local" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} className={inputClass} />
              </div>
            </div>
          ) : null}

          {countdown ? (
            <p className="rounded-xl border-2 border-green-600 bg-green-50 px-3 py-2 text-sm font-black tabular-nums text-green-800 dark:border-green-500 dark:bg-green-950 dark:text-green-300" role="timer" aria-live="off">
              {countdown}
              {state === 'active_until' && endsIso ? <span className="ml-2 text-xs font-bold text-stone-600 dark:text-stone-300">({fmt(t.exactEnd, { date: formatDate(endsIso) })})</span> : null}
            </p>
          ) : null}
          <p className="text-xs font-medium text-stone-500 dark:text-stone-400">{t.scheduleHint}</p>
        </fieldset>

        <div>
          <span className={labelClass}>{t.sandboxIps}</span>
          <p className="mb-2 text-xs font-bold text-stone-500 dark:text-stone-400">
            <span className="mr-2 rounded-full border-2 border-stone-400 px-2 py-0.5 dark:border-stone-500">{t.systemIps}</span>
          </p>
          {rows.length === 0 ? <p className="text-sm font-medium text-stone-500 dark:text-stone-400">{t.ipRulesEmpty}</p> : null}
          <ul className="divide-y-2 divide-black/10 rounded-2xl border-2 border-black dark:divide-white/10 dark:border-white">
            {rows.map((row, index) => {
              const expired = row.mode !== 'permanent' && Date.parse(fromLocalInput(row.expires) ?? '') <= now;
              return (
                <li key={row.key} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 p-2 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1.3fr)_auto_auto]">
                  <input
                    aria-label={`${t.ipAddress} ${index + 1}`}
                    placeholder={t.ipAddress}
                    value={row.ip}
                    disabled={!editable}
                    onChange={(e) => updateRow(row.key, { ip: e.target.value })}
                    aria-invalid={error ? true : undefined}
                    className={`${inputClass} font-mono`}
                  />
                  <div className="order-3 col-span-2 md:order-none md:col-span-1">
                    <input
                      aria-label={`${t.ipLabel} ${index + 1}`}
                      placeholder={t.ipLabel}
                      value={row.label}
                      maxLength={IP_LABEL_MAX}
                      disabled={!editable}
                      onChange={(e) => updateRow(row.key, { label: e.target.value })}
                      className={inputClass}
                    />
                  </div>
                  <div className="order-4 col-span-2 flex flex-wrap items-center gap-2 md:order-none md:col-span-1">
                    <select aria-label={t.ipValidity} value={row.mode} disabled={!editable} onChange={(e) => changeRuleMode(row.key, e.target.value as RuleMode)} className={`${inputClass} !w-auto`}>
                      <option value="permanent">{t.ipPermanent}</option>
                      <option value="24h">{t.ip24h}</option>
                      <option value="7d">{t.ip7d}</option>
                      <option value="until">{t.ipUntil}</option>
                    </select>
                    {row.mode !== 'permanent' ? (
                      <input type="datetime-local" aria-label={t.ipUntil} value={row.expires} disabled={!editable} onChange={(e) => updateRow(row.key, { mode: 'until', expires: e.target.value })} className={`${inputClass} !w-auto`} />
                    ) : null}
                    {expired ? <span className="rounded-xl border-2 border-red-600 px-2 py-1 text-xs font-black text-red-700 dark:border-red-500 dark:text-red-300">{t.ipExpiredBadge}</span> : null}
                  </div>
                  {editable ? (
                    <button type="button" className={`${dangerButtonClass} !px-2.5`} onClick={() => setRows((list) => list.filter((r) => r.key !== row.key))} aria-label={`${t.ipRemove} ${index + 1}`} title={t.ipRemove}>
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  ) : null}
                </li>
              );
            })}
          </ul>
          {editable ? (
            <button type="button" className={`${smallButtonClass} mt-3`} onClick={() => setRows((list) => [...list, { key: ++ruleKeySeq, ip: '', label: '', mode: 'permanent', expires: '' }])}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              {t.ipAdd}
            </button>
          ) : null}
          {error ? <p className="mt-2 text-xs font-bold text-red-600 dark:text-red-400">{error}</p> : null}
          <p className="mt-2 text-xs font-bold text-stone-500 dark:text-stone-400">{fmt(t.sandboxYourIp, { ip: data.clientIp ?? t.sandboxUnknownIp })}</p>
        </div>
        {editable ? <SaveButton busy={mutation.isPending} /> : null}
      </form>
      <IpRequestsPanel editable={editable} />
      <BlockPageSection data={data} editable={editable} />
    </Section>
  );
}

type IpRequestRow = { id: string; ip_address: string; requester_name: string; requester_contact: string; reason: string | null; status: 'pending' | 'approved' | 'rejected'; resolved_at: string | null; created_at: string };
const REQUESTS_KEY = ['admin', 'ip-requests'] as const;

/** Žádosti o přístup ze stránky 403: přidat trvale / na 24 h / na 7 dní / zamítnout jedním klikem. */
function IpRequestsPanel({ editable }: { editable: boolean }) {
  const t = useDictionary().admin.settings.requests;
  const lang = useLang();
  const errorMessage = useAdminErrorMessage();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: REQUESTS_KEY,
    queryFn: () => authFetch<{ pending: IpRequestRow[]; history: IpRequestRow[] }>('/api/admin/ip-requests'),
    refetchInterval: 30_000,
  });
  const resolve = useMutation({
    mutationFn: (vars: { id: string; action: 'approve_permanent' | 'approve_temp' | 'reject'; hours?: number }) =>
      authFetch(`/api/admin/ip-requests/${vars.id}`, { method: 'POST', body: JSON.stringify({ action: vars.action, ...(vars.hours ? { hours: vars.hours } : {}) }) }),
    onSuccess: (_d, vars) => {
      showToast(vars.action === 'reject' ? t.rejected : t.approved, 'success');
      // Schválení mění i seznam IP: obnov oba seznamy.
      void queryClient.invalidateQueries({ queryKey: REQUESTS_KEY });
      void queryClient.invalidateQueries({ queryKey: QUERY_KEY });
    },
    onError: (e) => {
      showToast(errorMessage(e), 'error');
      void queryClient.invalidateQueries({ queryKey: REQUESTS_KEY });
    },
  });
  const date = (iso: string) => new Date(iso).toLocaleString(lang === 'en' ? 'en-GB' : 'cs-CZ', { timeZone: 'Europe/Prague', dateStyle: 'short', timeStyle: 'short' });
  const pending = query.data?.pending ?? [];
  const history = query.data?.history ?? [];

  return (
    <section className="mt-6 space-y-3 rounded-2xl border-2 border-black p-4 dark:border-white" aria-labelledby="ip-requests-title">
      <h3 id="ip-requests-title" className="flex flex-wrap items-center gap-2 text-sm font-black uppercase tracking-[0.12em] text-black dark:text-white">
        {t.title}
        <span className={`rounded-full border-2 px-2 py-0.5 text-[11px] ${pending.length ? 'border-amber-500 bg-amber-50 text-amber-800 dark:border-amber-400 dark:bg-amber-950 dark:text-amber-200' : 'border-stone-400 text-stone-600 dark:border-stone-500 dark:text-stone-300'}`}>
          {fmt(t.pendingCount, { count: pending.length })}
        </span>
      </h3>
      {query.isError ? <p className="text-xs font-bold text-red-600 dark:text-red-400">{t.loadError}</p> : null}
      {query.data && !pending.length ? <p className="text-sm font-medium text-stone-500 dark:text-stone-400">{t.empty}</p> : null}
      <ul className="space-y-2">
        {pending.map((r) => (
          <li key={r.id} className="space-y-2 rounded-xl border-2 border-black/30 p-3 dark:border-white/30">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm">
              <code className="font-black text-black dark:text-white">{r.ip_address}</code>
              <span className="font-bold text-black dark:text-white">{r.requester_name}</span>
              {r.requester_contact ? <span className="break-all text-stone-600 dark:text-stone-300">{r.requester_contact}</span> : null}
              <span className="text-xs text-stone-500 dark:text-stone-400">{date(r.created_at)}</span>
            </div>
            {r.reason ? <p className="break-words text-sm font-medium text-stone-700 dark:text-stone-300">{r.reason}</p> : null}
            {editable ? (
              <div className="flex flex-wrap gap-2">
                <button type="button" className={primaryButtonClass} disabled={resolve.isPending} onClick={() => resolve.mutate({ id: r.id, action: 'approve_permanent' })}>
                  {t.addPermanent}
                </button>
                <button type="button" className={smallButtonClass} disabled={resolve.isPending} onClick={() => resolve.mutate({ id: r.id, action: 'approve_temp', hours: 24 })}>
                  {t.add24h}
                </button>
                <button type="button" className={smallButtonClass} disabled={resolve.isPending} onClick={() => resolve.mutate({ id: r.id, action: 'approve_temp', hours: 168 })}>
                  {t.add7d}
                </button>
                <button type="button" className={dangerButtonClass} disabled={resolve.isPending} onClick={() => resolve.mutate({ id: r.id, action: 'reject' })}>
                  {t.reject}
                </button>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
      {history.length ? (
        <details className="text-sm">
          <summary className="cursor-pointer text-xs font-black uppercase tracking-[0.12em] text-stone-600 dark:text-stone-300">{t.history}</summary>
          <ul className="mt-2 space-y-1 font-medium text-stone-700 dark:text-stone-300">
            {history.map((r) => (
              <li key={r.id}>
                <code className="font-black">{r.ip_address}</code> · {r.requester_name} · {r.status === 'approved' ? t.statusApproved : t.statusRejected}
                {r.resolved_at ? ` · ${date(r.resolved_at)}` : ''}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
}

/** Editor stránky 403 má vlastní mutaci, aby se ukládal nezávisle na seznamu IP adres. */
function BlockPageSection({ data, editable }: { data: SettingsResponse; editable: boolean }) {
  const mutation = useSettingsMutation();
  return (
    <BlockPageEditor
      saved={data.site.sandbox_ip_block_page}
      clientIp={data.clientIp}
      mailMode={data.mailMode}
      editable={editable}
      saving={mutation.isPending}
      onSave={(sandbox_ip_block_page) => mutation.mutate({ sandbox_ip_block_page })}
    />
  );
}
