import { getServerSupabase } from '@/lib/supabase-server';
import { getModuleVisibilityMap } from '@/lib/site/modules-server';
import { moduleForPage, visibilityOf } from '@/lib/site/modules';
import { SITE_PAGES } from '@/lib/site/pages-registry';
import { getPublicSitePages } from '@/lib/site/public-config-server';

/**
 * Indexace znalostní báze Pupen Inteligence – VÝHRADNĚ veřejná a nesmazaná data:
 * veřejné akce, publikované novinky, veřejné FAQ, veřejné dokumenty a obsah veřejných stránek.
 *
 * Nikdy se neindexuje: schránka důvěry, E2E chat, audit/admin logy, členské profily a jiná osobní data,
 * obsah jen pro členy ani stránky modulů, které jsou vypnuté („hidden“) nebo jen pro členy.
 */

export type PiChunk = { source_type: 'event' | 'post' | 'faq' | 'document' | 'page'; source_id: string; chunk_no: number; lang: 'cs' | 'en'; title: string; url: string; content: string };

/** Stránky, které se neindexují nikdy (citlivé nebo bez informační hodnoty). */
const NEVER_INDEX_PAGES = new Set(['schranka-duvery', 'anonymni-schranka', 'changelog', 'login', 'clen', 'admin', 'prihlaska', 'souhlas', 'vstupenka']);
const CHUNK_SIZE = 900;
const MAX_CHUNKS_PER_SOURCE = 8;

export function stripHtml(input: string) {
  return String(input || '')
    .replace(/<(script|style|iframe|noscript)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|li|h[1-6]|div|tr)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/[ \t]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .trim();
}

/** Rozdělí text na úseky ~900 znaků po větách. */
export function chunkText(text: string): string[] {
  const clean = text.trim();
  if (!clean) return [];
  if (clean.length <= CHUNK_SIZE) return [clean];
  const sentences = clean.split(/(?<=[.!?\n])\s+/);
  const out: string[] = [];
  let cur = '';
  for (const s of sentences) {
    if ((cur + ' ' + s).length > CHUNK_SIZE && cur) {
      out.push(cur.trim());
      cur = '';
    }
    cur += (cur ? ' ' : '') + s.slice(0, CHUNK_SIZE * 2);
    if (out.length >= MAX_CHUNKS_PER_SOURCE) break;
  }
  if (cur && out.length < MAX_CHUNKS_PER_SOURCE) out.push(cur.trim());
  return out.slice(0, MAX_CHUNKS_PER_SOURCE);
}

function push(out: PiChunk[], base: Omit<PiChunk, 'chunk_no' | 'content'>, text: string) {
  chunkText(text).forEach((content, chunk_no) => out.push({ ...base, chunk_no, content }));
}

const fmtDate = (v: string | null | undefined, lang: 'cs' | 'en') =>
  v ? new Date(v).toLocaleString(lang === 'en' ? 'en-GB' : 'cs-CZ', { timeZone: 'Europe/Prague', dateStyle: 'medium', timeStyle: 'short' }) : '';

export async function collectPublicChunks(): Promise<PiChunk[]> {
  const sb = getServerSupabase();
  const nowIso = new Date().toISOString();
  const out: PiChunk[] = [];
  const langs = ['cs', 'en'] as const;

  // Akce: jen publikované, nesmazané, veřejné (ne jen pro členy).
  const ev = await sb
    .from('events')
    .select('id, title, title_en, date, location, location_en, description, description_en, description_html, description_html_en, is_member_only')
    .is('deleted_at', null)
    .not('published_at', 'is', null)
    .lte('published_at', nowIso)
    .or('is_member_only.is.null,is_member_only.eq.false')
    .order('date', { ascending: false })
    .limit(300);
  for (const e of (ev.data || []) as any[]) {
    for (const lang of langs) {
      const title = (lang === 'en' && e.title_en) || e.title;
      const loc = (lang === 'en' && e.location_en) || e.location || '';
      const desc = stripHtml((lang === 'en' && (e.description_html_en || e.description_en)) || e.description_html || e.description || '');
      const head = [lang === 'en' ? 'Event' : 'Akce', fmtDate(e.date, lang), loc].filter(Boolean).join(' · ');
      push(out, { source_type: 'event', source_id: String(e.id), lang, title: String(title || ''), url: `/${lang}/akce/${e.id}` }, `${head}\n${desc}`);
    }
  }

  // Novinky: publikované a nesmazané.
  const posts = await sb
    .from('posts')
    .select('id, title, title_en, excerpt, excerpt_en, content_html, content_html_en, status')
    .is('deleted_at', null)
    .not('published_at', 'is', null)
    .lte('published_at', nowIso)
    .or('status.is.null,status.not.in.(draft,archived)')
    .order('published_at', { ascending: false })
    .limit(300);
  for (const p of (posts.data || []) as any[]) {
    for (const lang of langs) {
      const title = (lang === 'en' && p.title_en) || p.title;
      const body = stripHtml(`${(lang === 'en' && p.excerpt_en) || p.excerpt || ''}\n${(lang === 'en' && p.content_html_en) || p.content_html || ''}`);
      push(out, { source_type: 'post', source_id: String(p.id), lang, title: String(title || ''), url: `/${lang}/novinky/${p.id}` }, body);
    }
  }

  // FAQ: jen veřejné.
  const faqs = await sb.from('faqs').select('id, question, question_en, answer, answer_en').eq('is_public', true).limit(500);
  for (const f of (faqs.data || []) as any[]) {
    for (const lang of langs) {
      const q = (lang === 'en' && f.question_en) || f.question;
      const a = (lang === 'en' && f.answer_en) || f.answer;
      push(out, { source_type: 'faq', source_id: String(f.id), lang, title: String(q || ''), url: `/${lang}/faq?q=${encodeURIComponent(String(q || '').slice(0, 60))}` }, `${q}\n${stripHtml(a || '')}`);
    }
  }

  // Dokumenty: jen veřejné a už zveřejněné (metadata, ne obsah souborů).
  const docs = await sb.from('documents').select('id, title, title_en, description, category, access_level, is_member_only, published_at').eq('access_level', 'public').limit(300);
  for (const d of (docs.data || []) as any[]) {
    if (d.is_member_only === true || (d.published_at && d.published_at > nowIso)) continue;
    for (const lang of langs) {
      const title = (lang === 'en' && d.title_en) || d.title;
      const kind = lang === 'en' ? 'Public document' : 'Veřejný dokument';
      push(out, { source_type: 'document', source_id: String(d.id), lang, title: String(title || ''), url: `/${lang}/o-nas#dokumenty` }, `${kind}${d.category ? ` (${d.category})` : ''}: ${title}\n${stripHtml(d.description || '')}`);
    }
  }

  // Obsah stránek: jen registrované veřejné stránky, zapnuté a mimo skryté / členské moduly.
  const [pagesCfg, modules] = await Promise.all([getPublicSitePages(), getModuleVisibilityMap()]);
  const allowed = new Set(
    SITE_PAGES.map((p) => p.slug).filter((slug) => {
      if (NEVER_INDEX_PAGES.has(slug)) return false;
      if (pagesCfg?.[slug]?.enabled === false) return false;
      const mod = moduleForPage(slug);
      return !mod || visibilityOf(modules, mod.id) === 'public';
    }),
  );
  const pages = await sb.from('site_page_contents').select('slug, lang, title, content_html').limit(500);
  for (const p of (pages.data || []) as any[]) {
    const slug = String(p.slug || '');
    const lang = p.lang === 'en' ? 'en' : 'cs';
    if (!allowed.has(slug)) continue;
    const text = stripHtml(p.content_html || '');
    if (text.length < 40) continue;
    push(out, { source_type: 'page', source_id: slug, lang, title: String(p.title || slug), url: `/${lang}/${slug}` }, text);
  }

  return out.filter((c) => c.title && c.content);
}

/** Přeindexuje celou bázi: upsert aktuálních úseků a smazání všeho, co už není veřejné. */
export async function reindexKnowledgeBase() {
  const sb = getServerSupabase();
  const startedAt = new Date().toISOString();
  const chunks = await collectPublicChunks();
  for (let i = 0; i < chunks.length; i += 200) {
    const res = await sb.from('pi_knowledge_chunks').upsert(chunks.slice(i, i + 200), { onConflict: 'source_type,source_id,lang,chunk_no' });
    if (res.error) throw res.error;
  }
  const del = await sb.from('pi_knowledge_chunks').delete().lt('updated_at', startedAt);
  if (del.error) throw del.error;
  const bySource: Record<string, number> = {};
  for (const c of chunks) bySource[c.source_type] = (bySource[c.source_type] || 0) + 1;
  return { total: chunks.length, bySource };
}
