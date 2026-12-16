import { NextResponse } from 'next/server';
import { semantic } from '@/lib/ai-search';
import { verifyTurnstile } from '@/lib/turnstile';
import { z } from 'zod';
import { NO_STORE_HEADERS, jsonError, requireUser } from '@/lib/auth';
import { readJson, uuidSchema } from '@/lib/admin-content-server';
import { isMisuse, rankChunks } from '@/lib/ai';
import { AiError, createJob, killed, knowledge, llmConfigured, loadAiConfig } from '@/lib/ai-server';
import { getClientIp } from '@/lib/client-ip';
import type { SiteModule } from '@/lib/content';
import { getModuleAccess } from '@/lib/public-content';
import { rateLimit } from '@/lib/rate-limit';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function chat() {
  if ((await getModuleAccess('ai' as SiteModule)) !== 'ok' || killed()) return null;
  const config = await loadAiConfig();
  return config.enabled && config.chat_public ? config : null;
}

const json = (body: unknown) => NextResponse.json(body, { headers: NO_STORE_HEADERS });

/** Dotaz chatbota (AI-002/004): odpovídá jen ze zdrojů; bez modelu vrátí přímo úryvky. */
export async function POST(req: Request) {
  try {
    if (!(await chat())) return jsonError('not_found', 404);
    const raw = await readJson(req);
    const parsed = z.object({ question: z.string().trim().min(3).max(300) }).safeParse(raw);
    if (!parsed.success) return jsonError('invalid', 400);
    const ip = getClientIp(req.headers) ?? 'unknown';
    if (!rateLimit(`ai:${ip}`, 8, 600_000).ok) return jsonError('rate_limited', 429);
    const { question } = parsed.data;
    if (!(await verifyTurnstile((raw as { turnstile?: unknown }).turnstile, ip === 'unknown' ? null : ip))) return jsonError('invalid', 400);
    if (isMisuse(question)) return json({ kind: 'refused' });
    const user = await requireUser(req).catch(() => null);
    const member = !!user && !!(await getServerSupabase().from('profiles').select('is_member').eq('id', user.user.id).maybeSingle()).data?.is_member;
    // Sémantická shoda (je-li model vektorů), jinak slovní.
    const found = await semantic(question, member ? ['public', 'members'] : ['public']);
    const sources = found.length ? found : rankChunks(question, await knowledge(member));
    if (!sources.length) return json({ kind: 'unknown' });
    const excerpts = () => json({ kind: 'excerpts', excerpts: sources.map((s) => ({ title: s.title, url: s.url, text: s.body.slice(0, 280) })) });
    if (!llmConfigured()) return excerpts();
    const input = `Zdroje:\n${sources.map((s, i) => `[${i + 1}] ${s.title}: ${s.body}`).join('\n')}\n\nOtázka studenta: «${question.replace(/[«»]/g, ' ')}»`;
    try {
      return json({ kind: 'job', id: await createJob({ feature: 'chat', input, userId: user?.user.id ?? null, sources }) });
    } catch (error) {
      if (error instanceof AiError) return excerpts();
      throw error;
    }
  } catch (error) {
    console.error('[ai/chat]', error instanceof Error ? error.message : error);
    return jsonError('server_error', 500);
  }
}

/** Stav odpovědi; id je náhodné a zná ho jen tazatel. */
export async function GET(req: Request) {
  if (!(await chat())) return jsonError('not_found', 404);
  const id = new URL(req.url).searchParams.get('id') ?? '';
  if (!uuidSchema.safeParse(id).success) return jsonError('invalid', 400);
  const { data } = await getServerSupabase().from('ai_jobs').select('status, output, sources').eq('id', id).eq('feature', 'chat').maybeSingle();
  if (!data) return jsonError('not_found', 404);
  return json(data);
}
