import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission, type AuthContext } from '@/lib/auth';
import { readJson, uuidSchema } from '@/lib/admin-content-server';
import { FEATURES, SOURCES, isFeature, type SourceType } from '@/lib/ai';
import { AI_KEY, AiError, createJob, killed, listModels, llmConfigured, loadAiConfig } from '@/lib/ai-server';
import { calendarInsights, eventHistory, financeInsights, historyText, volunteerMatches } from '@/lib/ai-insights';
import { pdfToLines } from '@/lib/calendar-pdf';
import { hasModulePermission } from '@/lib/rbac';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const can = (ctx: AuthContext, module: string) => hasModulePermission(ctx.profile, module as never, 'view');
const ok = (body: unknown) => NextResponse.json(body, { headers: NO_STORE_HEADERS });

/** Nabídka záznamů, ze kterých jde načíst podklady. */
async function records(type: SourceType): Promise<{ id: string; label: string }[]> {
  const db = getServerSupabase();
  const list = async (table: string, label: string, order: string) =>
    ((await db.from(table).select(`id, ${label}`).order(order, { ascending: false }).limit(40)).data ?? []).map((r) => {
      const row = r as unknown as Record<string, string>;
      return { id: row.id, label: row[label] };
    });
  if (type === 'event' || type === 'feedback') return list('events', 'title_cs', 'starts_at');
  if (type === 'article') return list('articles', 'title_cs', 'created_at');
  if (type === 'meeting') return list('meetings', 'title', 'starts_on');
  if (type === 'message') return list('contact_messages', 'topic', 'created_at');
  if (type === 'member') return ((await db.from('profiles').select('id, full_name').eq('is_member', true).order('full_name').limit(300)).data ?? []).map((p) => ({ id: p.id, label: p.full_name ?? '?' }));
  return [];
}

/** Text podkladů; osobní údaje navíc čistí createJob(). */
async function sourceText(type: SourceType, id: string | null): Promise<string | null> {
  const db = getServerSupabase();
  if (type === 'history') return historyText(await eventHistory());
  if (type === 'news') {
    const { data } = await db.from('articles').select('title_cs, excerpt_cs').eq('status', 'published').is('deleted_at', null).order('published_at', { ascending: false }).limit(12);
    return (data ?? []).map((a) => `- ${a.title_cs}: ${a.excerpt_cs ?? ''}`).join('\n');
  }
  if (!id) return null;
  const one = async (table: string, columns: string) => (await db.from(table).select(columns).eq('id', id).maybeSingle()).data as unknown as Record<string, string | null> | null;
  if (type === 'feedback') {
    const { data } = await db.from('event_feedback').select('rating, would_recommend, comment').eq('event_id', id).limit(300);
    return (data ?? []).map((f) => `hodnocení ${f.rating}/5${f.would_recommend === false ? ', nedoporučil by' : ''}: ${f.comment}`).join('\n');
  }
  if (type === 'member') {
    const [profile, positions, hours] = await Promise.all([
      one('profiles', 'full_name, member_since, member_position'),
      db.from('member_position_history').select('position, start_date, end_date').eq('profile_id', id),
      db.from('member_hours').select('hours').eq('user_id', id).eq('approved', true),
    ]);
    if (!profile) return null;
    return `Jméno: ${profile.full_name}\nČlenem od: ${profile.member_since ?? '?'}\nFunkce: ${profile.member_position ?? '—'}\nHistorie funkcí: ${(positions.data ?? []).map((p) => `${p.position} ${p.start_date}–${p.end_date ?? 'dosud'}`).join('; ')}\nSchválené dobrovolnické hodiny: ${(hours.data ?? []).reduce((s, h) => s + Number(h.hours), 0)}`;
  }
  const map = {
    event: ['events', 'title_cs, starts_at, location_name, description_cs'],
    article: ['articles', 'title_cs, content_cs'],
    meeting: ['meetings', 'title, starts_on, points, minutes'],
    message: ['contact_messages', 'topic, message'],
  } as const;
  const [table, columns] = map[type as keyof typeof map];
  const row = await one(table, columns);
  return row ? Object.values(row).filter(Boolean).join('\n') : null;
}

export async function GET(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'ai', 'view');
    const url = new URL(req.url);
    const db = getServerSupabase();

    const job = url.searchParams.get('job');
    if (job) {
      if (!uuidSchema.safeParse(job).success) return jsonError('invalid', 400);
      const { data } = await db.from('ai_jobs').select('status, output').eq('id', job).eq('user_id', ctx.user.id).maybeSingle();
      return data ? ok(data) : jsonError('not_found', 404);
    }
    const source = url.searchParams.get('source') as SourceType | null;
    if (source) {
      if (!Object.hasOwn(SOURCES, source) || !can(ctx, SOURCES[source])) return jsonError('forbidden', 403);
      return ok({ records: await records(source) });
    }
    if (url.searchParams.get('insights')) {
      const [calendar, finance, volunteers] = await Promise.all([
        can(ctx, 'calendar') && can(ctx, 'events') ? calendarInsights() : null,
        can(ctx, 'finance') ? financeInsights() : null,
        can(ctx, 'members') && can(ctx, 'events') ? volunteerMatches() : null,
      ]);
      return ok({ calendar, finance, volunteers });
    }

    const admin = ctx.profile.role === 'admin' || ctx.profile.role === 'superadmin';
    const since = new Date(Date.now() - 30 * 86_400_000).toISOString();
    const [config, models, knowledge, jobs] = await Promise.all([
      loadAiConfig(),
      listModels(),
      db.from('ai_knowledge').select('*').order('title').limit(500),
      db.from('ai_jobs').select('feature, model, status, tokens_in, tokens_out, ms, input, output, created_at').gte('created_at', since).order('created_at', { ascending: false }).limit(5000),
    ]);
    for (const r of [knowledge, jobs]) if (r.error) throw r.error;
    const usage = new Map<string, { feature: string; model: string; count: number; tokens: number; ms: number }>();
    for (const j of jobs.data ?? []) {
      const key = `${j.feature}|${j.model}`;
      const u = usage.get(key) ?? { feature: j.feature, model: j.model, count: 0, tokens: 0, ms: 0 };
      u.count++;
      u.tokens += j.tokens_in + j.tokens_out;
      u.ms += j.ms;
      usage.set(key, u);
    }
    // Log dotazů veřejného chatbota (anonymizovaný) jen pro správce (AI-055).
    const chats = admin ? (jobs.data ?? []).filter((j) => j.feature === 'chat').slice(0, 30).map((j) => ({ question: j.input.match(/Otázka studenta: «([\s\S]*)»$/)?.[1] ?? '', answer: j.output, at: j.created_at })) : [];
    return ok({ config, models, configured: llmConfigured(), killed: killed(), admin, knowledge: knowledge.data, usage: [...usage.values()], chats });
  } catch (error) {
    return authErrorResponse(error, 'admin/ai');
  }
}

const schema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('run'), feature: z.string(), input: z.string().max(24000).default(''), source: z.object({ type: z.string(), id: uuidSchema.nullish() }).nullish() }),
  z.object({ action: z.literal('config'), enabled: z.boolean(), chat_public: z.boolean(), daily_limit: z.number().int().min(1).max(5000), user_limit: z.number().int().min(1).max(1000), models: z.record(z.string().max(30), z.string().max(100)) }),
  z.object({ action: z.literal('knowledge'), id: uuidSchema.optional(), title: z.string().trim().min(3).max(200), body: z.string().trim().min(3).max(8000), url: z.string().trim().max(500).regex(/^((https:\/\/|\/)\S*)?$/), audience: z.enum(['public', 'members']) }),
  z.object({ action: z.literal('delete'), id: uuidSchema }),
]);

export async function POST(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'ai', 'edit');
    const db = getServerSupabase();

    // PDF → text (smlouvy, směrnice, harmonogramy); soubor se neukládá.
    if ((req.headers.get('content-type') ?? '').startsWith('multipart/')) {
      const file = (await req.formData().catch(() => null))?.get('file');
      if (!(file instanceof File) || file.size > 10 * 1024 * 1024) return jsonError('invalid', 400);
      const pages = await pdfToLines(Buffer.from(await file.arrayBuffer())).catch(() => null);
      return pages ? ok({ text: pages.join('\n').slice(0, 24000) }) : jsonError('invalid', 400);
    }

    const parsed = schema.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid', 400);
    const b = parsed.data;

    if (b.action === 'run') {
      if (!isFeature(b.feature)) return jsonError('invalid', 400);
      let input = b.input.trim();
      if (b.source) {
        const type = b.source.type as SourceType;
        if (!(FEATURES[b.feature].sources as readonly string[]).includes(type) || !can(ctx, SOURCES[type])) return jsonError('forbidden', 403);
        const text = await sourceText(type, b.source.id ?? null);
        if (!text) return jsonError('not_found', 404);
        input = `${input}\n\nPodklady:\n${text}`.trim();
      }
      if (input.length < 3) return jsonError('invalid', 400);
      try {
        return ok({ id: await createJob({ feature: b.feature, input, userId: ctx.user.id }) });
      } catch (error) {
        if (error instanceof AiError) return jsonError(error.code, error.code === 'rate_limited' || error.code === 'busy' ? 429 : 409);
        throw error;
      }
    }

    const admin = ctx.profile.role === 'admin' || ctx.profile.role === 'superadmin';
    let result;
    if (b.action === 'config') {
      // Vypínač, veřejný chat a limity patří jen adminům (AI-053).
      if (!admin) return jsonError('forbidden', 403);
      const value = { enabled: b.enabled, chat_public: b.chat_public, daily_limit: b.daily_limit, user_limit: b.user_limit, models: b.models };
      result = await db.from('site_settings').upsert({ key: AI_KEY, value, is_public: false }, { onConflict: 'key' });
    } else if (b.action === 'knowledge') {
      const row = { title: b.title, body: b.body, url: b.url, audience: b.audience, updated_at: new Date().toISOString() };
      result = b.id ? await db.from('ai_knowledge').update(row).eq('id', b.id) : await db.from('ai_knowledge').insert(row);
    } else result = await db.from('ai_knowledge').delete().eq('id', b.id);
    if (result.error) throw result.error;
    await logAdminAction(ctx, { action: `ai.${b.action}`, targetType: 'ai' });
    return ok({ ok: true });
  } catch (error) {
    return authErrorResponse(error, 'admin/ai');
  }
}
