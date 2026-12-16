import { anonymizedGroups, bestSlots, retention } from '@/lib/analytics';
import { getServerSupabase } from '@/lib/supabase-server';

export const ANALYTICS_KEY = 'analytics.config';
export type AnalyticsConfig = {
  experiment: { enabled: boolean; a_cs: string; a_en: string; a_href: string; b_cs: string; b_en: string; b_href: string };
  share_token: string | null;
  debug_until: string | null;
};
export const DEFAULT_CONFIG: AnalyticsConfig = { experiment: { enabled: false, a_cs: '', a_en: '', a_href: '', b_cs: '', b_en: '', b_href: '' }, share_token: null, debug_until: null };

export async function loadAnalyticsConfig(): Promise<AnalyticsConfig> {
  const { data, error } = await getServerSupabase().from('site_settings').select('value').eq('key', ANALYTICS_KEY).maybeSingle();
  if (error) throw error;
  return { ...DEFAULT_CONFIG, ...((data?.value as Partial<AnalyticsConfig> | null) ?? {}) };
}

export async function saveAnalyticsConfig(config: AnalyticsConfig): Promise<void> {
  const { error } = await getServerSupabase().from('site_settings').upsert({ key: ANALYTICS_KEY, value: config, is_public: false }, { onConflict: 'key' });
  if (error) throw error;
}

/** Anonymizovaný souhrn za posledních `days` dní; žádná jména ani e-maily neopouštějí server. */
export async function loadSummary(days: number) {
  const db = getServerSupabase();
  const since = new Date(Date.now() - days * 86_400_000);
  const day = since.toISOString().slice(0, 10);
  const iso = since.toISOString();
  const [stats, events, registrations, profiles, audit, newAccounts] = await Promise.all([
    db.from('web_stats').select('day, kind, path, source, campaign, hits, total').gte('day', day).limit(20000),
    db.from('events').select('id, slug, title_cs, starts_at').gte('starts_at', iso).lte('starts_at', new Date().toISOString()).order('starts_at').limit(500),
    db.from('event_registrations').select('event_id, email, user_id, status, checked_in_at, created_at').gte('created_at', iso).is('anonymized_at', null).limit(20000),
    db.from('profiles').select('id, study_year, study_program, is_member').limit(5000),
    db.from('admin_audit_logs').select('action, created_at').eq('actor_type', 'user').gte('created_at', iso).limit(20000),
    db.from('profiles').select('id', { count: 'exact', head: true }).gte('created_at', iso),
  ]);
  for (const r of [stats, events, registrations, profiles]) if (r.error) throw r.error;

  const rows = (stats.data ?? []) as { day: string; kind: string; path: string; source: string; campaign: string; hits: number; total: number }[];
  const sum = (kind: string, match: (r: (typeof rows)[number]) => boolean = () => true) => rows.filter((r) => r.kind === kind && match(r)).reduce((s, r) => s + r.hits, 0);
  const group = (key: (r: (typeof rows)[number]) => string) => {
    const out = new Map<string, number>();
    for (const r of rows) if (r.kind === 'view' && key(r)) out.set(key(r), (out.get(key(r)) ?? 0) + r.hits);
    return [...out].sort((a, b) => b[1] - a[1]).slice(0, 15);
  };
  const confirmed = (registrations.data ?? []).filter((r) => r.status === 'confirmed');
  const attended = confirmed.filter((r) => r.checked_in_at);
  const startOf = new Map((events.data ?? []).map((e) => [e.id as string, e.starts_at as string]));
  const byUser = new Set(attended.map((r) => r.user_id).filter(Boolean));
  const participants = (profiles.data ?? []).filter((p) => byUser.has(p.id));
  const adoption = new Map<string, number>();
  for (const a of audit.data ?? []) {
    const area = (a.action as string).split('.')[0];
    adoption.set(area, (adoption.get(area) ?? 0) + 1);
  }
  const vital = (kind: string) => {
    const list = rows.filter((r) => r.kind === kind);
    const hits = list.reduce((s, r) => s + r.hits, 0);
    return hits ? Math.round((list.reduce((s, r) => s + Number(r.total), 0) / hits) * 1000) / 1000 : null;
  };

  return {
    views: sum('view'),
    pages: group((r) => r.path),
    sources: group((r) => r.source),
    campaigns: group((r) => (r.campaign ? `${r.source} / ${r.campaign}` : '')),
    funnel: {
      eventViews: sum('view', (r) => /^\/(cs|en)\/akce\/.+/.test(r.path)),
      clicks: sum('register_click'),
      registrations: confirmed.length,
      attended: attended.length,
    },
    recruitment: { views: sum('view', (r) => /^\/(cs|en)\/registrace$/.test(r.path)), accounts: newAccounts.count ?? 0 },
    experiment: (['a', 'b'] as const).map((v) => ({ variant: v, views: sum(`cta_view_${v}`), clicks: sum(`cta_click_${v}`) })),
    vitals: { lcp: vital('lcp'), cls: vital('cls'), inp: vital('inp') },
    retention: retention(attended.map((r) => ({ email: r.email as string, event_id: r.event_id as string, starts_at: startOf.get(r.event_id as string) ?? '' }))),
    slots: bestSlots((events.data ?? []).map((e) => ({ starts_at: e.starts_at as string, attended: attended.filter((r) => r.event_id === e.id).length }))).slice(0, 8),
    studyYears: anonymizedGroups(participants.map((p) => p.study_year as number | null)),
    programs: anonymizedGroups(participants.map((p) => p.study_program as string | null)),
    events: events.data?.length ?? 0,
    members: (profiles.data ?? []).filter((p) => p.is_member).length,
    adoption: [...adoption].sort((a, b) => b[1] - a[1]),
  };
}
export type Summary = Awaited<ReturnType<typeof loadSummary>>;
