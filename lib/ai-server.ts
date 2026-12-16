import { createHash } from 'node:crypto';
import { CHAT_SYSTEM, DEFAULT_AI, isFeature, scrubPii, systemPrompt, type AiConfig, type Chunk } from '@/lib/ai';
import { getServerSupabase } from '@/lib/supabase-server';

export const AI_KEY = 'ai.config';
const db = () => getServerSupabase();

export const llmConfigured = () => !!process.env.PI_LLM_BASE_URL;
export const killed = () => process.env.AI_KILL_SWITCH === '1';
const base = () => (process.env.PI_LLM_BASE_URL ?? '').replace(/\/$/, '');
const headers = () => ({ 'Content-Type': 'application/json', ...(process.env.PI_LLM_API_KEY ? { Authorization: `Bearer ${process.env.PI_LLM_API_KEY}` } : {}) });

export async function loadAiConfig(): Promise<AiConfig> {
  const { data, error } = await db().from('site_settings').select('value').eq('key', AI_KEY).maybeSingle();
  if (error) throw error;
  return { ...DEFAULT_AI, ...((data?.value as Partial<AiConfig> | null) ?? {}) };
}

export async function listModels(): Promise<string[]> {
  if (!llmConfigured()) return [];
  try {
    const res = await fetch(`${base()}/models`, { headers: headers(), signal: AbortSignal.timeout(3000) });
    return ((await res.json()) as { data?: { id: string }[] }).data?.map((m) => m.id) ?? [];
  } catch {
    return [];
  }
}

export const modelFor = (config: AiConfig, feature: string) => config.models[feature] || process.env.PI_LLM_MODEL || 'qwen2.5:3b';

/** Procesor na serveru zvládne jednu úlohu naráz, další čekají ve frontě. */
let chain: Promise<unknown> = Promise.resolve();
let waiting = 0;

async function run(id: string, system: string, input: string, model: string) {
  const started = Date.now();
  try {
    await db().from('ai_jobs').update({ status: 'running' }).eq('id', id);
    const res = await fetch(`${base()}/chat/completions`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({ model, temperature: 0.3, max_tokens: 900, stream: false, messages: [{ role: 'system', content: system }, { role: 'user', content: input }] }),
      signal: AbortSignal.timeout(240_000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = (await res.json()) as { choices?: { message?: { content?: string } }[]; usage?: { prompt_tokens?: number; completion_tokens?: number } };
    const output = json.choices?.[0]?.message?.content?.trim();
    if (!output) throw new Error('prázdná odpověď');
    await db().from('ai_jobs').update({ status: 'done', output: output.slice(0, 30000), tokens_in: json.usage?.prompt_tokens ?? 0, tokens_out: json.usage?.completion_tokens ?? 0, ms: Date.now() - started }).eq('id', id);
  } catch (error) {
    console.error('[ai] Úloha selhala:', error instanceof Error ? error.message : error);
    await db().from('ai_jobs').update({ status: 'error', ms: Date.now() - started }).eq('id', id);
  }
}

export class AiError extends Error {
  constructor(public code: 'disabled' | 'not_configured' | 'rate_limited' | 'busy') {
    super(code);
  }
}

/** Založí úlohu (nebo vrátí hotovou z cache), zkontroluje limity a zařadí ji do fronty. */
export async function createJob(options: { feature: string; input: string; userId: string | null; sources?: Chunk[] }): Promise<string> {
  const config = await loadAiConfig();
  if (killed() || !config.enabled) throw new AiError('disabled');
  if (!llmConfigured()) throw new AiError('not_configured');
  const { feature, userId } = options;
  const input = scrubPii(options.input).slice(0, 24000);
  const model = modelFor(config, feature);
  const system = isFeature(feature) ? systemPrompt(feature) : CHAT_SYSTEM;
  const hash = createHash('sha256').update(`${system}\n${input}`).digest('hex');
  const sources = (options.sources ?? []).map(({ title, url }) => ({ title, url }));
  const cached = (await db().from('ai_jobs').select('output').eq('feature', feature).eq('input_hash', hash).eq('model', model).eq('status', 'done').limit(1).maybeSingle()).data;
  if (!cached) {
    const since = new Date(Date.now() - 86_400_000).toISOString();
    const count = async (user?: string) => {
      let q = db().from('ai_jobs').select('id', { count: 'exact', head: true }).gte('created_at', since).gt('ms', 0);
      if (user) q = q.eq('user_id', user);
      return (await q).count ?? 0;
    };
    if ((await count()) >= config.daily_limit || (userId && (await count(userId)) >= config.user_limit)) throw new AiError('rate_limited');
    if (waiting >= 4) throw new AiError('busy');
  }
  await db().from('ai_jobs').delete().lt('created_at', new Date(Date.now() - 30 * 86_400_000).toISOString());
  const { data, error } = await db()
    .from('ai_jobs')
    .insert({ feature, model, user_id: userId, input_hash: hash, input, sources, status: cached ? 'done' : 'queued', output: cached?.output ?? '' })
    .select('id')
    .single();
  if (error) throw error;
  if (!cached) {
    waiting++;
    chain = chain.then(() => run(data.id, system, input, model)).finally(() => waiting--);
  }
  return data.id;
}

/** Úloha nad obrázkem, zvukem nebo indexem: stejná fronta, limity a záznam spotřeby jako u textu; vstup se neukládá. */
export async function createMediaJob(feature: string, userId: string, work: () => Promise<string>): Promise<string> {
  const config = await loadAiConfig();
  if (killed() || !config.enabled) throw new AiError('disabled');
  const since = new Date(Date.now() - 86_400_000).toISOString();
  const used = (await db().from('ai_jobs').select('id', { count: 'exact', head: true }).eq('user_id', userId).gte('created_at', since).gt('ms', 0)).count ?? 0;
  if (used >= config.user_limit) throw new AiError('rate_limited');
  if (waiting >= 4) throw new AiError('busy');
  const { data, error } = await db().from('ai_jobs').insert({ feature, model: 'media', user_id: userId, input_hash: feature, status: 'queued' }).select('id').single();
  if (error) throw error;
  waiting++;
  chain = chain
    .then(async () => {
      const started = Date.now();
      try {
        await db().from('ai_jobs').update({ status: 'running' }).eq('id', data.id);
        const output = (await work()).slice(0, 30000);
        await db().from('ai_jobs').update({ status: 'done', output, ms: Date.now() - started || 1 }).eq('id', data.id);
      } catch (e) {
        console.error('[ai] Úloha selhala:', e instanceof Error ? e.message : e);
        await db().from('ai_jobs').update({ status: 'error', ms: Date.now() - started || 1 }).eq('id', data.id);
      }
    })
    .finally(() => waiting--);
  return data.id;
}

/** Zdroje chatbota: ruční znalostní báze, FAQ, články, akce a veřejné dokumenty. Interní obsah jen pro členy. */
export async function knowledge(member: boolean): Promise<Chunk[]> {
  const supabase = db();
  const nowIso = new Date().toISOString();
  const [own, faq, articles, events, docs] = await Promise.all([
    supabase.from('ai_knowledge').select('title, body, url, audience').limit(500),
    supabase.from('faq_items').select('question_cs, answer_cs').eq('is_published', true).limit(300),
    supabase.from('articles').select('slug, title_cs, excerpt_cs, content_cs').eq('status', 'published').is('deleted_at', null).lte('published_at', nowIso).order('published_at', { ascending: false }).limit(100),
    supabase.from('events').select('slug, title_cs, description_cs, location_name, starts_at').eq('visibility', 'public').in('status', ['published', 'finished']).is('deleted_at', null).order('starts_at', { ascending: false }).limit(60),
    supabase.from('public_documents').select('title_cs, description_cs, file_url').eq('is_published', true).limit(200),
  ]);
  const short = (s: string) => s.slice(0, 1200);
  return [
    ...(own.data ?? []).filter((k) => member || k.audience === 'public').map((k) => ({ title: k.title, body: short(k.body), url: k.url })),
    ...(faq.data ?? []).map((f) => ({ title: f.question_cs, body: short(f.answer_cs), url: '/cs/faq' })),
    ...(articles.data ?? []).map((a) => ({ title: a.title_cs, body: short(`${a.excerpt_cs ?? ''} ${a.content_cs ?? ''}`), url: `/cs/aktuality/${a.slug}` })),
    ...(events.data ?? []).map((e) => ({ title: e.title_cs, body: short(`Termín: ${new Date(e.starts_at).toLocaleString('cs-CZ', { timeZone: 'Europe/Prague' })}. Místo: ${e.location_name ?? ''}. ${e.description_cs ?? ''}`), url: `/cs/akce/${e.slug}` })),
    ...(docs.data ?? []).map((d) => ({ title: d.title_cs, body: d.description_cs ?? '', url: d.file_url })),
  ];
}
