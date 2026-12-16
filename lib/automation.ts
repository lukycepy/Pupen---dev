/** Automatizace: seznam úloh a sdílené typy (bez 'use client'). Vše je ve výchozím stavu vypnuté. */
export const AUTOMATIONS = [
  'onboarding', 'offboarding', 'receipt', 'dues', 'annual_review', 'birthdays', 'event_checklist', 'pr_reminder',
  'weekly_digest', 'finance_report', 'accounting_export', 'newsletter_draft', 'year_review', 'healthcheck',
  'server_watch', 'page_watch', 'broken_links', 'expiry', 'stock', 'mailcow_alias', 'retry', 'organizer_certificates',
] as const;
export type AutomationKey = (typeof AUTOMATIONS)[number];

export const RULE_TRIGGERS = ['member_approved', 'member_ended', 'event_created', 'event_finished', 'article_published'] as const;
export const RULE_ACTIONS = ['task', 'email'] as const;
export type Rule = { trigger: (typeof RULE_TRIGGERS)[number]; action: (typeof RULE_ACTIONS)[number]; text: string; to: string };

export type AutomationConfig = { jobs: Partial<Record<AutomationKey, { enabled: boolean; value: string }>>; rules: Rule[] };

export const jobOn = (config: AutomationConfig, key: AutomationKey) => config.jobs[key]?.enabled === true;
export const jobValue = (config: AutomationConfig, key: AutomationKey) => config.jobs[key]?.value.trim() ?? '';
export const lines = (text: string) => text.split(/\r?\n|,/).map((l) => l.trim()).filter(Boolean);

/** Hlídané stránky smí být jen HTTPS na doméně ČZU (žádné požadavky do vnitřní sítě). */
export function watchableUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && !u.port && !u.username && /(^|\.)czu\.cz$/.test(u.hostname);
  } catch {
    return false;
  }
}

/** MM-DD z nastavení; neplatná hodnota = výchozí. */
export const monthDay = (value: string, fallback: string) => (/^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(value) ? value : fallback);
