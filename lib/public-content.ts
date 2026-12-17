import { cookies } from 'next/headers';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { ACCESS_TOKEN_COOKIE } from '@/lib/auth-cookie';
import { isSupabaseConfigured } from '@/lib/supabase';
import { cachedPublic } from '@/lib/public-cache';
import {
  ARTICLE_LIST_COLUMNS,
  ARTICLE_PUBLIC_COLUMNS,
  CONTENT_KEYS,
  EVENT_PUBLIC_COLUMNS,
  normalizeEvent,
  parseContent,
  type Article,
  type ContentKey,
  type ContentValues,
  type FaqItem,
  type PublicDocument,
  type PublicEvent,
  type SiteModule,
} from '@/lib/content';

/**
 * Čtení veřejného obsahu Modulu 2 na serveru. Používá anon klíč, takže platí RLS (žádná service role):
 * viditelnost modulů hlídají SQL funkce module_readable() / module_access() z migrace 005.
 * Když má návštěvník platnou cookie `pupen-at`, posílá se jeho JWT, aby fungovaly moduly „jen pro členy“.
 * Build nesmí záviset na živé DB: každá funkce chybu zaloguje a vrátí prázdný výsledek.
 */

export type ModuleAccessResult = 'ok' | 'login' | 'hidden';

const TIMEOUT_MS = 4000;

function tokenIsFresh(token: string): boolean {
  try {
    const payload = JSON.parse(Buffer.from(token.split('.')[1] || '', 'base64url').toString('utf8')) as { exp?: number };
    return typeof payload.exp === 'number' && payload.exp * 1000 > Date.now() + 5000;
  } catch {
    return false;
  }
}

/** Anon klient; s cookie session i s JWT uživatele (RLS pak vidí auth.uid()). */
export async function getReaderSupabase(options: { withSession?: boolean } = {}): Promise<SupabaseClient | null> {
  if (!isSupabaseConfigured()) return null;
  let token: string | undefined;
  if (options.withSession !== false) {
    try {
      token = (await cookies()).get(ACCESS_TOKEN_COOKIE)?.value;
    } catch {
      token = undefined;
    }
  }
  const headers: Record<string, string> = token && tokenIsFresh(token) ? { Authorization: `Bearer ${token}` } : {};
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL as string, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY as string, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers },
  });
}

function logError(context: string, error: unknown) {
  console.error(`[public-content] ${context}:`, error instanceof Error ? error.message : (error as { message?: string })?.message ?? error);
}

/** Návštěvník bez platné session: jeho výsledky jsou pro všechny stejné, takže se smí cachovat. */
async function isAnonymous(): Promise<boolean> {
  try {
    const token = (await cookies()).get(ACCESS_TOKEN_COOKIE)?.value;
    return !token || !tokenIsFresh(token);
  } catch {
    return false;
  }
}

/** Veřejné výpisy: anonymní z cache (DEV-010), přihlášený vždy čte čerstvě pod svým JWT. Chyba se necachuje. */
async function readList<T>(key: string[], client: SupabaseClient | null | undefined, load: (supabase: SupabaseClient) => Promise<T[]>): Promise<T[]> {
  try {
    if (await isAnonymous()) {
      return await cachedPublic(key, async () => {
        const anon = await getReaderSupabase({ withSession: false });
        return anon ? load(anon) : [];
      });
    }
    const supabase = client === undefined ? await getReaderSupabase() : client;
    return supabase ? await load(supabase) : [];
  } catch (error) {
    logError(key[0], error);
    return [];
  }
}

/** Smí návštěvník vidět modul? 'login' = modul je jen pro členy a návštěvník není přihlášený. */
export async function getModuleAccess(module: SiteModule, client?: SupabaseClient | null): Promise<ModuleAccessResult> {
  const supabase = client === undefined ? await getReaderSupabase() : client;
  if (!supabase) return 'hidden';
  try {
    const { data, error } = await supabase.rpc('module_access', { p_module: module }).abortSignal(AbortSignal.timeout(TIMEOUT_MS));
    if (error) throw error;
    return data === 'ok' || data === 'login' ? data : 'hidden';
  } catch (error) {
    logError(`module_access(${module})`, error);
    return 'hidden';
  }
}

/** Moduly, které jsou pro tohoto návštěvníka dostupné (pro homepage, mapu webu a navigaci na serveru). */
export async function getReadableModules<M extends SiteModule>(modules: readonly M[], client?: SupabaseClient | null): Promise<Set<M>> {
  const supabase = client === undefined ? await getReaderSupabase() : client;
  const results = await Promise.all(modules.map(async (m) => [m, await getModuleAccess(m, supabase)] as const));
  return new Set(results.filter(([, access]) => access === 'ok').map(([m]) => m));
}

// ---------------------------------------------------------------------------
// Aktuality
// ---------------------------------------------------------------------------
export type ArticleListItem = Pick<
  Article,
  'id' | 'slug' | 'title_cs' | 'title_en' | 'excerpt_cs' | 'excerpt_en' | 'category' | 'tags' | 'cover_image_url' | 'is_featured' | 'published_at'
>;

export async function listArticles(
  options: { limit?: number; category?: string; tag?: string; excludeId?: string; client?: SupabaseClient | null } = {},
): Promise<ArticleListItem[]> {
  const { client, ...filters } = options;
  return readList(['listArticles', JSON.stringify(filters)], client, async (supabase) => {
    // RLS vrací jen publikované (published_at <= now()). Podmínka status = 'published' tu je kvůli adminům,
    // kterým RLS ukáže i koncepty.
    let query = supabase
      .from('articles')
      .select(ARTICLE_LIST_COLUMNS)
      .eq('status', 'published')
      .is('deleted_at', null)
      .lte('published_at', new Date().toISOString())
      .order('is_featured', { ascending: false })
      .order('published_at', { ascending: false })
      .limit(options.limit ?? 60);
    if (options.category) query = query.eq('category', options.category);
    if (options.tag) query = query.contains('tags', [options.tag]);
    if (options.excludeId) query = query.neq('id', options.excludeId);
    const { data, error } = await query.abortSignal(AbortSignal.timeout(TIMEOUT_MS));
    if (error) throw error;
    return (data ?? []) as ArticleListItem[];
  });
}

export async function getArticle(slug: string): Promise<Article | null> {
  const supabase = await getReaderSupabase();
  if (!supabase) return null;
  try {
    const { data, error } = await supabase
      .from('articles')
      .select(ARTICLE_PUBLIC_COLUMNS)
      .eq('slug', slug)
      .eq('status', 'published')
      .is('deleted_at', null)
      .lte('published_at', new Date().toISOString())
      .abortSignal(AbortSignal.timeout(TIMEOUT_MS))
      .maybeSingle();
    if (error) throw error;
    return (data as Article | null) ?? null;
  } catch (error) {
    logError('getArticle', error);
    return null;
  }
}

/** Související články (WEB-052): stejné štítky nebo kategorie, jinak nejnovější. */
export async function relatedArticles(article: Pick<Article, 'id' | 'category' | 'tags'>, limit = 3): Promise<ArticleListItem[]> {
  const supabase = await getReaderSupabase();
  const candidates = await listArticles({ limit: 30, excludeId: article.id, client: supabase });
  const score = (a: ArticleListItem) => a.tags.filter((t) => article.tags.includes(t)).length * 2 + (a.category === article.category ? 1 : 0);
  return [...candidates].sort((a, b) => score(b) - score(a)).slice(0, limit);
}

// ---------------------------------------------------------------------------
// Akce
// ---------------------------------------------------------------------------
export async function listEvents(
  options: { scope?: 'upcoming' | 'past' | 'all'; limit?: number; excludeId?: string; client?: SupabaseClient | null } = {},
): Promise<PublicEvent[]> {
  const { client, ...filters } = options;
  const scope = filters.scope ?? 'upcoming';
  return readList(['listEvents', JSON.stringify(filters)], client, async (supabase) => {
    // Hodnoty v or() s tečkami a dvojtečkami musí být v uvozovkách (syntaxe PostgREST).
    const now = `"${new Date().toISOString()}"`;
    let query = supabase
      .from('events')
      .select(EVENT_PUBLIC_COLUMNS)
      .is('deleted_at', null)
      .neq('status', 'draft')
      .neq('visibility', 'private_link')
      .limit(options.limit ?? 100);
    if (scope === 'upcoming') {
      // Probíhající akce (už začala, ještě neskončila) patří mezi nadcházející.
      query = query.neq('status', 'finished').or(`starts_at.gte.${now},ends_at.gte.${now}`).order('starts_at', { ascending: true });
    } else if (scope === 'past') {
      query = query.or(`status.eq.finished,ends_at.lt.${now},and(ends_at.is.null,starts_at.lt.${now})`).order('starts_at', { ascending: false });
    } else {
      query = query.order('starts_at', { ascending: true });
    }
    if (options.excludeId) query = query.neq('id', options.excludeId);
    const { data, error } = await query.abortSignal(AbortSignal.timeout(TIMEOUT_MS));
    if (error) throw error;
    return (data ?? []).map((row) => normalizeEvent(row as Record<string, unknown>));
  });
}

/** Detail akce: veřejná / pro členy přes RLS, neveřejná jen se správným tokenem (RPC get_private_event). */
export async function getEvent(slug: string, token?: string | null): Promise<PublicEvent | null> {
  const supabase = await getReaderSupabase();
  if (!supabase) return null;
  try {
    const { data, error } = await supabase
      .from('events')
      .select(EVENT_PUBLIC_COLUMNS)
      .eq('slug', slug)
      .is('deleted_at', null)
      .neq('status', 'draft')
      .neq('visibility', 'private_link')
      .abortSignal(AbortSignal.timeout(TIMEOUT_MS))
      .maybeSingle();
    if (error) throw error;
    if (data) return normalizeEvent(data as Record<string, unknown>);
    if (!token || !/^[A-Za-z0-9_-]{24,64}$/.test(token)) return null;
    const { data: priv, error: rpcError } = await supabase
      .rpc('get_private_event', { p_slug: slug, p_token: token })
      .abortSignal(AbortSignal.timeout(TIMEOUT_MS));
    if (rpcError) throw rpcError;
    return priv ? normalizeEvent(priv as Record<string, unknown>) : null;
  } catch (error) {
    logError('getEvent', error);
    return null;
  }
}

/** Související akce (WEB-052): nadcházející stejného typu, jinak nejbližší další. */
export async function relatedEvents(event: Pick<PublicEvent, 'id' | 'event_type'>, limit = 3): Promise<PublicEvent[]> {
  const upcoming = await listEvents({ scope: 'upcoming', limit: 20, excludeId: event.id });
  return [...upcoming].sort((a, b) => Number(b.event_type === event.event_type) - Number(a.event_type === event.event_type)).slice(0, limit);
}

// ---------------------------------------------------------------------------
// Dokumenty, FAQ, texty stránek
// ---------------------------------------------------------------------------
export async function listDocuments(): Promise<PublicDocument[]> {
  return readList(['listDocuments'], undefined, async (supabase) => {
    const { data, error } = await supabase
      .from('public_documents')
      .select('id, title_cs, title_en, description_cs, description_en, category, file_url, year, position, is_published')
      .eq('is_published', true)
      .order('position', { ascending: true })
      .order('year', { ascending: false, nullsFirst: false })
      .abortSignal(AbortSignal.timeout(TIMEOUT_MS));
    if (error) throw error;
    return (data ?? []) as PublicDocument[];
  });
}

export async function listFaq(): Promise<FaqItem[]> {
  return readList(['listFaq'], undefined, async (supabase) => {
    const { data, error } = await supabase
      .from('faq_items')
      .select('id, category, question_cs, question_en, answer_cs, answer_en, position, is_published')
      .eq('is_published', true)
      .order('position', { ascending: true })
      .abortSignal(AbortSignal.timeout(TIMEOUT_MS));
    if (error) throw error;
    return (data ?? []) as FaqItem[];
  });
}

/** Text stránky (content.*) přes RPC get_module_content: vrací null, když modul není pro návštěvníka viditelný. */
export async function getContent<K extends Exclude<ContentKey, 'routing'>>(key: K, client?: SupabaseClient | null): Promise<ContentValues[K] | null> {
  const supabase = client === undefined ? await getReaderSupabase() : client;
  if (!supabase) return null;
  try {
    const { data, error } = await supabase.rpc('get_module_content', { p_key: CONTENT_KEYS[key] }).abortSignal(AbortSignal.timeout(TIMEOUT_MS));
    if (error) throw error;
    return data ? parseContent(key, data) : null;
  } catch (error) {
    logError(`getContent(${key})`, error);
    return null;
  }
}

// ---------------------------------------------------------------------------
// Registrace (Modul 3)
// ---------------------------------------------------------------------------
export type EventRegistrationStats = { taken: number; waitlist: number };

/** Obsazenost akce (EVT-036): jen počty přes RPC event_registration_stats (RLS, anon klíč). Chyba = null. */
export async function getEventRegistrationStats(eventId: string): Promise<EventRegistrationStats | null> {
  const supabase = await getReaderSupabase();
  if (!supabase) return null;
  try {
    const { data, error } = await supabase.rpc('event_registration_stats', { p_event_id: eventId }).abortSignal(AbortSignal.timeout(TIMEOUT_MS));
    if (error) throw error;
    if (!data || typeof data !== 'object') return null;
    const raw = data as Record<string, unknown>;
    return { taken: Number(raw.taken) || 0, waitlist: Number(raw.waitlist) || 0 };
  } catch (error) {
    logError('getEventRegistrationStats', error);
    return null;
  }
}
