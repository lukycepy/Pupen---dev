'use client';

import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Save } from 'lucide-react';
import Notice from '@/app/components/ui/Notice';
import FormField from '@/app/components/ui/FormField';
import { checkboxClass, inputClass, labelClass, primaryButtonClass } from '@/app/components/ui/formStyles';
import { PUBLIC_SITE_SETTINGS_QUERY_KEY } from '@/app/components/site/usePublicSiteSettings';
import { useToast } from '@/app/context/ToastContext';
import { useDictionary } from '@/app/context/DictionaryContext';
import { authFetch } from '@/lib/auth-fetch';
import { isValidIpOrCidr } from '@/lib/client-ip';
import { fmt } from '@/lib/format';
import { MODULE_VISIBILITIES, type ModuleVisibility } from '@/lib/rbac';
import { AUDIT_RETENTION_DAYS, BANNER_MAX_LENGTH, EMAIL_RE, type AdminSiteSettings, type AuthMethodKey, type AuthMethods } from '@/lib/site-settings';
import { useAdminErrorMessage } from '../useAdminErrorMessage';
import BlockPageEditor from './BlockPageEditor';
import { ADMIN_OVERVIEW_QUERY_KEY } from './DashboardTab';
import { LoadError, Loading, cardClass, cardTitleClass, useModuleName } from './shared';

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
  sandbox_ip_whitelist: AdminSiteSettings['sandbox_ip_whitelist'];
  sandbox_ip_block_page: AdminSiteSettings['sandbox_ip_block_page'];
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
      <AuditExportSection data={query.data} editable={editable} />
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

  // Zobrazují se jen metody, které jsou hotové (passkeys a 2FA zatím jen jako vypnuté flagy v DB).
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

function SandboxSection({ data, editable }: { data: SettingsResponse; editable: boolean }) {
  const t = useDictionary().admin.settings;
  const mutation = useSettingsMutation();
  const [enabled, setEnabled] = useState(data.site.sandbox_ip_whitelist.enabled);
  const [ips, setIps] = useState(data.site.sandbox_ip_whitelist.ips.join('\n'));
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setEnabled(data.site.sandbox_ip_whitelist.enabled);
    setIps(data.site.sandbox_ip_whitelist.ips.join('\n'));
  }, [data.site.sandbox_ip_whitelist]);

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const list = splitLines(ips);
    const invalid = list.find((ip) => !isValidIpOrCidr(ip));
    if (invalid) {
      setError(fmt(t.invalidIp, { value: invalid }));
      return;
    }
    setError(null);
    mutation.mutate({ sandbox_ip_whitelist: { enabled, ips: list } });
  };

  return (
    <Section title={t.sandboxTitle} hint={t.sandboxHint}>
      <form onSubmit={onSubmit} className="space-y-5">
        <Toggle label={t.sandboxEnabled} checked={enabled} disabled={!editable} onChange={setEnabled} />
        <div>
          <label htmlFor="sandbox-ips" className={labelClass}>
            {t.sandboxIps}
          </label>
          <textarea
            id="sandbox-ips"
            rows={4}
            value={ips}
            disabled={!editable}
            onChange={(e) => setIps(e.target.value)}
            aria-invalid={error ? true : undefined}
            className={`${inputClass} font-mono`}
          />
          {error ? <p className="mt-2 text-xs font-bold text-red-600 dark:text-red-400">{error}</p> : null}
          <p className="mt-2 text-xs font-bold text-stone-500 dark:text-stone-400">
            {fmt(t.sandboxYourIp, { ip: data.clientIp ?? t.sandboxUnknownIp })}
          </p>
        </div>
        {editable ? <SaveButton busy={mutation.isPending} /> : null}
      </form>
      <BlockPageSection data={data} editable={editable} />
    </Section>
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
