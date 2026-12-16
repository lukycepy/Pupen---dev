import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission, type AuthContext } from '@/lib/auth';
import { BLOCK_PAGE_LIMITS, isEmailAddress, isSafeButtonUrl, isSafeImageUrl, parseBlockPage } from '@/lib/block-page';
import { cleanupBlockPageImages } from '@/lib/block-page-storage';
import { getClientIp, ipMatchesList, isValidIpOrCidr } from '@/lib/client-ip';
import { mailMode } from '@/lib/mailer';
import { effectiveAccess, MODULE_VISIBILITIES } from '@/lib/rbac';
import {
  AUTH_METHOD_KEYS,
  BANNER_MAX_LENGTH,
  MAINTENANCE_MESSAGE_MAX,
  EMAIL_RE,
  IMPLEMENTED_AUTH_METHODS,
  IP_LABEL_MAX,
  PRIMARY_AUTH_METHODS,
  PUBLIC_SITE_KEYS,
  SITE_KEYS,
  activeIpRules,
  whitelistState,
  type AdminSiteSettings,
  type IpRule,
} from '@/lib/site-settings';
import { loadAdminSiteSettings } from '@/lib/site-settings-server';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const emailSchema = z.string().trim().max(254).regex(EMAIL_RE);

const L = BLOCK_PAGE_LIMITS;
const shortText = (max: number) => z.string().trim().max(max);

const blockPageSchema = z
  .object({
    badge_cs: shortText(L.badge),
    badge_en: shortText(L.badge),
    title_cs: shortText(L.title),
    title_en: shortText(L.title),
    message_cs: shortText(L.message),
    message_en: shortText(L.message),
    image_url: z.string().trim().refine(isSafeImageUrl).nullable(),
    image_alt_cs: shortText(L.alt),
    image_alt_en: shortText(L.alt),
    show_client_ip: z.boolean(),
    allow_ip_request: z.boolean(),
    request_from_email: z.string().trim().refine((v) => v === '' || isEmailAddress(v)),
    request_recipient_email: z.string().trim().refine(isEmailAddress),
    buttons: z
      .array(
        z
          .object({
            id: z.string().regex(/^[a-zA-Z0-9_-]{1,40}$/),
            label_cs: shortText(L.label).min(1),
            label_en: shortText(L.label),
            url: z.string().trim().refine(isSafeButtonUrl),
            variant: z.enum(['primary', 'secondary']),
          })
          .strict(),
      )
      .max(L.buttons)
      .refine((list) => new Set(list.map((b) => b.id)).size === list.length),
  })
  .strict();

const Body = z
  .object({
    module: z.object({ module_key: z.string().regex(/^[a-z][a-z0-9_]*$/).max(64), visibility: z.enum(MODULE_VISIBILITIES) }).strict().optional(),
    site: z
      .object({
        name: z.string().trim().min(1).max(120),
        contact_email: emailSchema,
        banner: z
          .object({
            enabled: z.boolean(),
            text_cs: z.string().trim().max(BANNER_MAX_LENGTH),
            text_en: z.string().trim().max(BANNER_MAX_LENGTH),
          })
          .strict(),
      })
      .strict()
      .optional(),
    auth_methods: z.record(z.enum(AUTH_METHOD_KEYS), z.boolean()).optional(),
    audit_export: z.object({ enabled: z.boolean(), recipients: z.array(emailSchema).max(10) }).strict().optional(),
    sandbox_ip_whitelist: z
      .object({
        enabled: z.boolean(),
        starts_at: z.string().datetime({ offset: true }).nullable(),
        ends_at: z.string().datetime({ offset: true }).nullable(),
        ip_rules: z
          .array(
            z
              .object({
                ip: z.string().trim().max(64),
                label: z.string().trim().max(IP_LABEL_MAX).optional(),
                expires_at: z.string().datetime({ offset: true }).nullable().optional(),
              })
              .strict(),
          )
          .max(100),
      })
      .strict()
      .optional(),
    sandbox_ip_block_page: blockPageSchema.optional(),
    admin_2fa_required: z.boolean().optional(),
    gdpr_self_service: z.object({ export: z.boolean(), erase: z.boolean() }).strict().optional(),
    maintenance: z.object({ enabled: z.boolean(), message_cs: z.string().trim().max(MAINTENANCE_MESSAGE_MAX), message_en: z.string().trim().max(MAINTENANCE_MESSAGE_MAX) }).strict().optional(),
    sandbox_banner: z.object({ enabled: z.boolean() }).strict().optional(),
    readonly: z.object({ enabled: z.boolean() }).strict().optional(),
  })
  .strict();

/** IPv4 CIDR s nastavenými host bity (10.0.0.5/24) převede na adresu sítě, jinak ho DB typ cidr odmítne. */
function normalizeIpEntry(entry: string): string {
  const [addr, prefix] = entry.split('/');
  if (prefix === undefined || !/^\d+\.\d+\.\d+\.\d+$/.test(addr)) return entry.toLowerCase();
  const bits = Number(prefix);
  const value = addr.split('.').reduce((acc, o) => ((acc << 8) + Number(o)) >>> 0, 0);
  const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
  const net = (value & mask) >>> 0;
  return `${[24, 16, 8, 0].map((s) => (net >>> s) & 255).join('.')}/${bits}`;
}

async function buildState(req: Request, ctx: AuthContext) {
  const supabase = getServerSupabase();
  const [{ data: modules, error }, site] = await Promise.all([
    supabase.from('module_settings').select('module_key, visibility, updated_at').order('module_key'),
    loadAdminSiteSettings(),
  ]);
  if (error) throw error;
  return {
    modules: modules ?? [],
    site,
    implementedAuthMethods: IMPLEMENTED_AUTH_METHODS,
    clientIp: getClientIp(req.headers),
    mailMode: mailMode(),
    canEdit: effectiveAccess(ctx.profile, 'settings') === 'edit',
  };
}

/** Moduly (module_settings) a nastavení webu (site_settings) pro záložku Nastavení & moduly. */
export async function GET(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'settings', 'view');
    return NextResponse.json(await buildState(req, ctx), { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/settings');
  }
}

/** Změna viditelnosti modulu nebo skupiny nastavení webu. Každá skutečná změna jde do audit logu. */
export async function PATCH(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'settings', 'edit');
    const parsed = Body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const body = parsed.data;
    const supabase = getServerSupabase();

    // --- Povinné 2FA (SEC-008): zapíná jen superadmin, který už sám má ověřenou relaci, jinak by se zamkl ven.
    if (body.admin_2fa_required !== undefined) {
      if (ctx.profile.role !== 'superadmin') return jsonError('superadmin_only', 403);
      if (body.admin_2fa_required && ctx.aal !== 'aal2') return jsonError('mfa_required', 409);
      const { error } = await supabase.from('site_settings').upsert({ key: 'auth.admin_2fa_required', value: body.admin_2fa_required, is_public: false }, { onConflict: 'key' });
      if (error) throw error;
      await logAdminAction(ctx, { action: 'settings.admin_2fa_changed', targetType: 'setting', targetId: 'auth.admin_2fa_required', newValue: body.admin_2fa_required });
    }

    // --- Modul -------------------------------------------------------------
    if (body.module) {
      const { module_key, visibility } = body.module;
      const { data: current, error } = await supabase.from('module_settings').select('visibility').eq('module_key', module_key).maybeSingle();
      if (error) throw error;
      if (!current) return jsonError('not_found', 404);
      if (current.visibility !== visibility) {
        const { error: updateError } = await supabase
          .from('module_settings')
          .update({ visibility, updated_by: ctx.user.id })
          .eq('module_key', module_key);
        if (updateError) throw updateError;
        await logAdminAction(ctx, {
          action: 'module.visibility_changed',
          targetType: 'module',
          targetId: module_key,
          oldValue: current.visibility,
          newValue: visibility,
        });
      }
    }

    // --- Nastavení webu ----------------------------------------------------
    const current: AdminSiteSettings = await loadAdminSiteSettings();
    const changes: { key: string; oldValue: unknown; newValue: unknown }[] = [];
    const queue = (key: string, oldValue: unknown, newValue: unknown) => {
      if (JSON.stringify(oldValue) !== JSON.stringify(newValue)) changes.push({ key, oldValue, newValue });
    };

    if (body.site) {
      queue(SITE_KEYS.name, current.name, body.site.name);
      queue(SITE_KEYS.contactEmail, current.contact_email, body.site.contact_email);
      queue(SITE_KEYS.banner, current.banner, body.site.banner);
    }

    if (body.auth_methods) {
      const next = { ...current.auth_methods, ...body.auth_methods };
      for (const key of AUTH_METHOD_KEYS) {
        if (next[key] && !IMPLEMENTED_AUTH_METHODS.includes(key)) return jsonError('method_not_available', 400);
      }
      if (!PRIMARY_AUTH_METHODS.some((key) => next[key])) return jsonError('no_auth_method', 400);
      queue(SITE_KEYS.authMethods, current.auth_methods, next);
    }

    if (body.audit_export) {
      const recipients = [...new Set(body.audit_export.recipients.map((r) => r.toLowerCase()))];
      if (body.audit_export.enabled && !recipients.length) return jsonError('invalid_input', 400);
      queue(SITE_KEYS.auditExport, current.audit_export, { enabled: body.audit_export.enabled, recipients });
    }

    if (body.sandbox_ip_whitelist) {
      const input = body.sandbox_ip_whitelist;
      const starts_at = input.starts_at ? new Date(input.starts_at).toISOString() : null;
      const ends_at = input.ends_at ? new Date(input.ends_at).toISOString() : null;
      if (starts_at && ends_at && Date.parse(ends_at) <= Date.parse(starts_at)) return jsonError('invalid_input', 400);
      const ip_rules: IpRule[] = [];
      for (const raw of input.ip_rules) {
        if (!raw.ip) continue;
        if (!isValidIpOrCidr(raw.ip)) return jsonError('invalid_input', 400);
        const ip = normalizeIpEntry(raw.ip);
        if (ip_rules.some((r) => r.ip === ip)) continue;
        const rule: IpRule = { ip };
        if (raw.label) rule.label = raw.label;
        rule.expires_at = raw.expires_at ? new Date(raw.expires_at).toISOString() : null;
        ip_rules.push(rule);
      }
      const activeIps = activeIpRules(ip_rules).map((r) => r.ip);
      if (input.enabled) {
        // Pojistka proti sebeblokaci: jen když whitelist platí už teď (ne před startem ani po konci).
        const state = whitelistState({ enabled: true, starts_at, ends_at });
        const live = state !== 'scheduled' && state !== 'expired';
        const ip = getClientIp(req.headers);
        if (live && (!ip || !ipMatchesList(ip, activeIps))) return jsonError('ip_lockout', 400);
      }
      queue(SITE_KEYS.sandboxIpWhitelist, current.sandbox_ip_whitelist, { enabled: input.enabled, ips: activeIps, starts_at, ends_at, ip_rules });
    }

    if (body.sandbox_ip_block_page) {
      // Stejná normalizace jako při čtení (prázdná zpráva = výchozí text), ať sedí porovnání i audit.
      queue(SITE_KEYS.sandboxBlockPage, current.sandbox_ip_block_page, parseBlockPage(body.sandbox_ip_block_page));
    }

    if (body.gdpr_self_service) {
      queue(SITE_KEYS.gdprSelfService, current.gdpr_self_service, body.gdpr_self_service);
    }

    if (body.maintenance) queue(SITE_KEYS.maintenance, current.maintenance, body.maintenance);
    if (body.readonly) queue(SITE_KEYS.readonly, current.readonly, body.readonly);
    if (body.sandbox_banner) queue(SITE_KEYS.sandboxBanner, current.sandbox_banner, body.sandbox_banner);

    if (changes.length) {
      const publicKeys = new Set<string>(PUBLIC_SITE_KEYS);
      const { error } = await supabase.from('site_settings').upsert(
        changes.map((c) => ({ key: c.key, value: c.newValue, is_public: publicKeys.has(c.key), updated_by: ctx.user.id })),
        { onConflict: 'key' },
      );
      if (error) throw error;
      for (const change of changes) {
        await logAdminAction(ctx, {
          action: 'site_setting.updated',
          targetType: 'site_setting',
          targetId: change.key,
          oldValue: change.oldValue,
          newValue: change.newValue,
        });
      }
      if (changes.some((c) => c.key === SITE_KEYS.sandboxBlockPage) && body.sandbox_ip_block_page) {
        await cleanupBlockPageImages(current.sandbox_ip_block_page.image_url, body.sandbox_ip_block_page.image_url);
      }
    }

    return NextResponse.json(await buildState(req, ctx), { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/settings');
  }
}
