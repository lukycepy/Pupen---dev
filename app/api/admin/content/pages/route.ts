import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission, requireUser, type AuthContext } from '@/lib/auth';
import { readJson } from '@/lib/admin-content-server';
import { CONTACT_TOPICS, CONTENT_KEY_MODULE, CONTENT_KEYS, EMAIL_RE, isHttpsUrl, PHONE_RE, isSafeLinkUrl, parseContent, type ContentKey } from '@/lib/content';
import { effectiveAccess, hasModulePermission } from '@/lib/rbac';
import { isValidIban } from '@/lib/spayd';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const KEYS = Object.keys(CONTENT_KEYS) as ContentKey[];
const text = (max: number) => z.string().trim().max(max);
const itemId = z.string().regex(/^[a-zA-Z0-9_-]{1,40}$/);
const email = z.string().trim().max(254).regex(EMAIL_RE);
const emptyOr = <T extends z.ZodTypeAny>(schema: T) => z.union([z.literal(''), schema]);
const uniqueIds = (items: { id: string }[]) => new Set(items.map((i) => i.id)).size === items.length;

const schemas: Record<ContentKey, z.ZodTypeAny> = {
  about: z
    .object({
      intro_cs: text(10000),
      intro_en: text(10000),
      mission_cs: text(10000),
      mission_en: text(10000),
      history_cs: text(10000),
      history_en: text(10000),
      committee: z
        .array(
          z
            .object({
              id: itemId,
              name: text(120).min(1),
              role_cs: text(120),
              role_en: text(120),
              email: emptyOr(email),
              phone: emptyOr(z.string().trim().regex(PHONE_RE)),
              socials: z
                .object({
                  instagram: emptyOr(z.string().trim().max(300).refine(isHttpsUrl)),
                  facebook: emptyOr(z.string().trim().max(300).refine(isHttpsUrl)),
                  linkedin: emptyOr(z.string().trim().max(300).refine(isHttpsUrl)),
                  web: emptyOr(z.string().trim().max(300).refine(isHttpsUrl)),
                })
                .strict(),
              photo_url: z.string().trim().max(500).refine(isHttpsUrl).nullable(),
            })
            .strict(),
        )
        .max(30)
        .refine(uniqueIds),
    })
    .strict(),
  clubroom: z
    .object({
      intro_cs: text(10000),
      intro_en: text(10000),
      rules_cs: text(10000),
      rules_en: text(10000),
      rooms: z
        .array(z.object({ id: itemId, code: text(40).min(1), location_cs: text(300), location_en: text(300), hours_cs: text(300), hours_en: text(300) }).strict())
        .max(10)
        .refine(uniqueIds),
    })
    .strict(),
  links: z
    .object({
      intro_cs: text(300),
      intro_en: text(300),
      items: z
        .array(z.object({ id: itemId, label_cs: text(80).min(1), label_en: text(80), url: z.string().trim().refine(isSafeLinkUrl), highlight: z.boolean() }).strict())
        .max(30)
        .refine(uniqueIds),
    })
    .strict(),
  contacts: z
    .object({
      items: z
        .array(z.object({ id: itemId, topic_cs: text(200).min(1), topic_en: text(200), name: text(120), email: email }).strict())
        .max(30)
        .refine(uniqueIds),
    })
    .strict(),
  support: z
    .object({
      enabled: z.boolean(),
      account_number: text(40),
      iban: emptyOr(z.string().trim().max(40).refine(isValidIban)),
      transparent_url: emptyOr(z.string().trim().max(500).refine(isHttpsUrl)),
      note_cs: text(1000),
      note_en: text(1000),
      show_qr: z.boolean(),
    })
    .strict()
    .refine((s) => !s.show_qr || !!s.iban),
  routing: z.object(Object.fromEntries(CONTACT_TOPICS.map((t) => [t, z.array(email).max(5)])) as Record<(typeof CONTACT_TOPICS)[number], z.ZodArray<typeof email>>).strict(),
};

const Body = z.object({ key: z.enum(KEYS as [ContentKey, ...ContentKey[]]), value: z.unknown() }).strict();

function allowedKeys(ctx: AuthContext) {
  return KEYS.filter((key) => hasModulePermission(ctx.profile, CONTENT_KEY_MODULE[key], 'view'));
}

async function loadValues(keys: ContentKey[]) {
  if (!keys.length) return {};
  const { data, error } = await getServerSupabase().from('site_settings').select('key, value').in('key', keys.map((k) => CONTENT_KEYS[k]));
  if (error) throw error;
  const map = new Map((data ?? []).map((r) => [r.key as string, r.value]));
  return Object.fromEntries(keys.map((k) => [k, parseContent(k, map.get(CONTENT_KEYS[k]))]));
}

/**
 * Texty stránek (O spolku, klubovna, /links, kontakty podle agendy, podpora spolku, směrování kontaktního formuláře).
 * Každý blok hlídá oprávnění svého modulu (CONTENT_KEY_MODULE), vrací se jen bloky, které uživatel smí vidět.
 */
export async function GET(req: Request) {
  try {
    const ctx = await requireUser(req);
    const keys = allowedKeys(ctx);
    if (!keys.length) return jsonError('forbidden', 403);
    const editable = keys.filter((key) => effectiveAccess(ctx.profile, CONTENT_KEY_MODULE[key]) === 'edit');
    return NextResponse.json({ values: await loadValues(keys), editable }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/content/pages');
  }
}

export async function PATCH(req: Request) {
  try {
    // Nejdřív přihlášení (401 dřív než 400), oprávnění k modulu se ověří podle klíče níže.
    await requireUser(req);
    const raw = Body.safeParse(await readJson(req));
    if (!raw.success) return jsonError('invalid_input', 400);
    const { key } = raw.data;
    const ctx = await requireModulePermission(req, CONTENT_KEY_MODULE[key], 'edit');
    const parsed = schemas[key].safeParse(raw.data.value);
    if (!parsed.success) return jsonError('invalid_input', 400);

    const before = (await loadValues([key]))[key];
    const value = parseContent(key, parsed.data);
    if (JSON.stringify(before) !== JSON.stringify(value)) {
      const { error } = await getServerSupabase()
        .from('site_settings')
        .upsert({ key: CONTENT_KEYS[key], value, is_public: false, updated_by: ctx.user.id }, { onConflict: 'key' });
      if (error) throw error;
      await logAdminAction(ctx, { action: 'content.updated', targetType: 'site_setting', targetId: CONTENT_KEYS[key], oldValue: before, newValue: value });
    }
    return NextResponse.json({ value }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/content/pages');
  }
}
