import { createHash } from 'node:crypto';
import type { Chunk } from '@/lib/ai';
import { embed, embedModel, mediaCaps } from '@/lib/ai-media';
import { knowledge } from '@/lib/ai-server';
import { getServerSupabase } from '@/lib/supabase-server';

/** Sémantické vyhledávání přes pgvector (AI-017/060). Bez modelu vektorů vrací prázdno a volající použije slovní shodu. */
type Doc = Chunk & { key: string; audience: 'public' | 'members' | 'board' };

async function documents(): Promise<Doc[]> {
  const [pub, all, meetings] = await Promise.all([
    knowledge(false),
    knowledge(true),
    getServerSupabase().from('meetings').select('id, title, starts_on, minutes').neq('minutes', '').order('starts_on', { ascending: false }).limit(100),
  ]);
  const id = (c: Chunk) => createHash('sha256').update(`${c.url}\n${c.title}`).digest('hex').slice(0, 32);
  const open = new Set(pub.map(id));
  return [
    ...all.map((c) => ({ ...c, key: id(c), audience: open.has(id(c)) ? ('public' as const) : ('members' as const) })),
    ...(meetings.data ?? []).map((m) => ({ key: `meeting:${m.id}`, title: `${m.title} (${m.starts_on})`, body: String(m.minutes).slice(0, 1200), url: '', audience: 'board' as const })),
  ];
}

export async function reindex(): Promise<number> {
  const db = getServerSupabase();
  const model = embedModel();
  const docs = [...new Map((await documents()).map((d) => [d.key, d])).values()];
  const known = new Map(((await db.from('ai_embeddings').select('key, hash, model').limit(2000)).data ?? []).map((r) => [r.key, `${r.hash}|${r.model}`]));
  const hashOf = (d: Doc) => createHash('sha256').update(`${d.title}\n${d.body}\n${d.url}\n${d.audience}`).digest('hex');
  const changed = docs.filter((d) => known.get(d.key) !== `${hashOf(d)}|${model}`);
  for (let i = 0; i < changed.length; i += 16) {
    const batch = changed.slice(i, i + 16);
    const vectors = await embed(batch.map((d) => `${d.title}\n${d.body}`));
    const { error } = await db.from('ai_embeddings').upsert(batch.map((d, j) => ({ key: d.key, title: d.title, body: d.body, url: d.url, audience: d.audience, hash: hashOf(d), model, embedding: JSON.stringify(vectors[j]) })));
    if (error) throw error;
  }
  const keep = new Set(docs.map((d) => d.key));
  const gone = [...known.keys()].filter((k) => !keep.has(k));
  if (gone.length) await db.from('ai_embeddings').delete().in('key', gone);
  return changed.length;
}

export async function semantic(query: string, audiences: Doc['audience'][], limit = 4): Promise<Chunk[]> {
  if (!mediaCaps().embed) return [];
  try {
    const [vector] = await embed([query]);
    const { data, error } = await getServerSupabase().rpc('ai_match', { p_query: JSON.stringify(vector), p_model: embedModel(), p_audiences: audiences, p_limit: limit });
    if (error) throw error;
    return ((data ?? []) as (Chunk & { score: number })[]).filter((r) => r.score > 0.55).map(({ title, body, url }) => ({ title, body, url }));
  } catch (error) {
    console.error('[ai-search]', error instanceof Error ? error.message : error);
    return [];
  }
}
