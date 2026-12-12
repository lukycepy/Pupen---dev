import { NextResponse } from 'next/server';
import { getServerSupabase } from '@/lib/supabase-server';
import { buildDefaultPagesConfig } from '@/lib/site/pages-registry';
import { writeServerLog } from '@/lib/logs/server-logger';
import { DEFAULT_ONEPAGE_CONFIG, mergeOnepageConfig, normalizePublicMode } from '@/lib/site/public-mode';
import { DEFAULT_HOME_INSTAGRAM_CONFIG, mergeHomeInstagramConfig } from '@/lib/site/instagram-feed';
import { sanitizeHomeConfig } from '@/lib/site/home-sanitize';
import { getModuleVisibilityMap } from '@/lib/site/modules-server';
import { applyModuleFlagsToPages, defaultModuleMap } from '@/lib/site/modules';
import { isSandboxEnv } from '@/lib/env/sandbox';

export const dynamic = 'force-dynamic';

const SITE_CONFIG_ID = Number(process.env.SITE_CONFIG_ID || 1);

const defaultPages: Record<string, any> = buildDefaultPagesConfig();

const defaultHome: Record<string, any> = {
  widgets: {
    hero: true,
    countdown: true,
    about: true,
    news: true,
    poll: true,
    testimonials: true,
    instagram: true,
    partners: true,
    newsletter: true,
    cta: true,
  },
  hero: {
    backgrounds: [],
    backgroundsA: [],
    backgroundsB: [],
    ab: { enabled: false, split: 50 },
  },
  instagram: {
    ...DEFAULT_HOME_INSTAGRAM_CONFIG,
  },
  cta: {},
  testimonials: {},
  public_mode: 'default',
  onepage: DEFAULT_ONEPAGE_CONFIG,
};

const defaultMemberPortal: Record<string, any> = {
  show_onboarding: true,
  hidden_tabs: [],
  default_tab: null,
  support_email: 'tech@pupen.org',
  support_phone: null,
  quick_links: [],
  directory: {
    show_map: true,
    fields: ['email', 'member_since', 'city'],
  },
};

export async function GET(req: Request) {
  const sandbox = isSandboxEnv(new URL(req.url).hostname);
  try {
    const modules = await getModuleVisibilityMap();
    const supabase = getServerSupabase();
    const configId = Number.isFinite(SITE_CONFIG_ID) && SITE_CONFIG_ID >= 1 ? SITE_CONFIG_ID : 1;
    const res = await supabase
      .from('site_public_config')
      .select(
        'maintenance_enabled, maintenance_start_at, maintenance_end_at, maintenance_title_cs, maintenance_body_cs, maintenance_title_en, maintenance_body_en, pages, home, member_portal, updated_at',
      )
      .eq('id', configId)
      .maybeSingle();

    if (res.error) throw res.error;
    const row: any = res.data || {};

    const now = Date.now();
    const startAt = row.maintenance_start_at ? String(row.maintenance_start_at) : null;
    const endAt = row.maintenance_end_at ? String(row.maintenance_end_at) : null;
    const startMs = startAt ? Date.parse(startAt) : null;
    const endMs = endAt ? Date.parse(endAt) : null;
    const windowAllows = (!startMs || now >= startMs) && (!endMs || now < endMs);
    const ended = !!endMs && now >= endMs;

    if (!!row.maintenance_enabled && ended) {
      try {
        const { error: updateError } = await supabase
          .from('site_public_config')
          .update({
            maintenance_enabled: false,
            maintenance_start_at: null,
            maintenance_end_at: null,
            updated_at: new Date().toISOString(),
          })
          .eq('id', configId);
        if (updateError) {
          await writeServerLog({
            level: 'error',
            category: 'site_config',
            message: 'Auto-disable maintenance failed',
            data: { message: updateError.message, code: updateError.code },
          });
        } else {
          row.maintenance_enabled = false;
        }
      } catch (e) {
        await writeServerLog({
          level: 'error',
          category: 'site_config',
          message: 'Auto-disable maintenance error',
          data: { error: e instanceof Error ? e.message : String(e) },
        });
      }
    }

    const homeRow = row.home && typeof row.home === 'object' ? row.home : {};
    const publicMode = normalizePublicMode(homeRow.public_mode, !!row.maintenance_enabled);
    const mergedOnepage = mergeOnepageConfig(homeRow.onepage);
    const mergedHome = sanitizeHomeConfig({
      ...defaultHome,
      ...homeRow,
      widgets: { ...defaultHome.widgets, ...(homeRow.widgets && typeof homeRow.widgets === 'object' ? homeRow.widgets : {}) },
      hero: { ...defaultHome.hero, ...(homeRow.hero && typeof homeRow.hero === 'object' ? homeRow.hero : {}) },
      instagram: mergeHomeInstagramConfig(homeRow.instagram),
      public_mode: publicMode,
      onepage: mergedOnepage,
    });

    const memberPortalRow = row.member_portal && typeof row.member_portal === 'object' ? row.member_portal : {};
    const mergedMemberPortal = {
      ...defaultMemberPortal,
      ...memberPortalRow,
      hidden_tabs: Array.isArray(memberPortalRow.hidden_tabs) ? memberPortalRow.hidden_tabs : defaultMemberPortal.hidden_tabs,
      quick_links: Array.isArray(memberPortalRow.quick_links) ? memberPortalRow.quick_links : defaultMemberPortal.quick_links,
      directory: {
        ...defaultMemberPortal.directory,
        ...(memberPortalRow.directory && typeof memberPortalRow.directory === 'object' ? memberPortalRow.directory : {}),
        fields: Array.isArray(memberPortalRow?.directory?.fields) ? memberPortalRow.directory.fields : defaultMemberPortal.directory.fields,
        show_map: typeof memberPortalRow?.directory?.show_map === 'boolean' ? memberPortalRow.directory.show_map : defaultMemberPortal.directory.show_map,
      },
    };

    const out = NextResponse.json({
      ok: true,
      config: {
        maintenance_enabled: !!row.maintenance_enabled && !ended,
        maintenance_start_at: startAt,
        maintenance_end_at: endAt,
        public_mode: publicMode,
        mode_active: publicMode !== 'default' && !ended && windowAllows,
        maintenance_active: publicMode === 'maintenance' && !ended && windowAllows,
        onepage_active: publicMode === 'onepage' && !ended && windowAllows,
        maintenance_title_cs: row.maintenance_title_cs || null,
        maintenance_body_cs: row.maintenance_body_cs || null,
        maintenance_title_en: row.maintenance_title_en || null,
        maintenance_body_en: row.maintenance_body_en || null,
        onepage: mergedOnepage,
        pages: applyModuleFlagsToPages({ ...defaultPages, ...(row.pages || {}) }, modules, sandbox),
        home: mergedHome,
        member_portal: mergedMemberPortal,
        modules,
        updated_at: row.updated_at || null,
      },
    });
    out.headers.set('Cache-Control', 'public, s-maxage=30, stale-while-revalidate=300');
    return out;
  } catch {
    const out = NextResponse.json({
      ok: true,
      config: {
        maintenance_enabled: false,
        maintenance_start_at: null,
        maintenance_end_at: null,
        maintenance_active: false,
        onepage_active: false,
        public_mode: 'default',
        mode_active: false,
        maintenance_title_cs: null,
        maintenance_body_cs: null,
        maintenance_title_en: null,
        maintenance_body_en: null,
        onepage: DEFAULT_ONEPAGE_CONFIG,
        pages: applyModuleFlagsToPages(defaultPages, defaultModuleMap(), sandbox),
        home: defaultHome,
        member_portal: defaultMemberPortal,
        modules: defaultModuleMap(),
        updated_at: null,
      },
    });
    out.headers.set('Cache-Control', 'public, s-maxage=15, stale-while-revalidate=120');
    return out;
  }
}
