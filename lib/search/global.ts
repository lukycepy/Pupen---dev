import { getServerSupabase } from '@/lib/supabase-server';
import { createMatcher, normalize } from '@/lib/schedule/public-utils';
import { hasModulePermission } from '@/lib/server-auth';

export type SearchScope = 'public' | 'member' | 'admin';
export type SearchLang = 'cs' | 'en';

export type GlobalSearchItemType =
  | 'page'
  | 'event'
  | 'post'
  | 'schedule'
  | 'document'
  | 'faq'
  | 'wiki'
  | 'member_doc'
  | 'asset'
  | 'tutoring'
  | 'member_tab'
  | 'checklist'
  | 'loan'
  | 'member';

export type GlobalSearchItem = {
  id: string;
  type: GlobalSearchItemType;
  title: string;
  subtitle?: string;
  href: string;
  external?: boolean;
  score: number;
};

type Doc = Omit<GlobalSearchItem, 'score'> & { keywords: string; boost?: number };

const TTL_MS = 60_000;
const cache = new Map<string, { at: number; docs: Doc[] }>();

async function cached(key: string, load: () => Promise<Doc[]>): Promise<Doc[]> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.docs;
  const docs = await load().catch(() => [] as Doc[]);
  cache.set(key, { at: Date.now(), docs });
  return docs;
}

/** Bezpečný dotaz: chybějící tabulka/sloupec (např. před migrací) vrátí prázdný seznam. */
async function rows<T>(p: PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> {
  try {
    const r = await p;
    if (r.error) return [];
    return (Array.isArray(r.data) ? r.data : []) as T[];
  } catch {
    return [];
  }
}

const fmtDate = (v: string | null | undefined, lang: SearchLang) => {
  if (!v) return '';
  const d = new Date(v.length === 10 ? `${v}T12:00:00Z` : v);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(lang === 'en' ? 'en-GB' : 'cs-CZ', { timeZone: 'Europe/Prague', day: 'numeric', month: 'numeric', year: 'numeric' });
};

const pick = (lang: SearchLang, cs: string | null | undefined, en: string | null | undefined) => (lang === 'en' && en ? en : cs) || '';

// ------------------------------------------------------------------ Statické stránky

type StaticPage = { id: string; href: string; cs: string; en: string; keywords?: string };

const PUBLIC_PAGES: StaticPage[] = [
  { id: 'akce', href: '/akce', cs: 'Akce', en: 'Events', keywords: 'program kalendar events' },
  { id: 'novinky', href: '/novinky', cs: 'Novinky', en: 'News', keywords: 'blog clanky' },
  { id: 'harmonogram', href: '/harmonogram', cs: 'Harmonogram akademického roku', en: 'Academic year schedule', keywords: 'harmonogram zkousky zkouskove statnice dod den otevrenych dveri prazdniny zapis semestr promoce stipendium schedule exams' },
  { id: 'apps', href: '/apps', cs: 'Apps Hub – studentské aplikace', en: 'Apps Hub – student apps', keywords: 'aplikace linka nastroje tools apps' },
  { id: 'pro-media', href: '/pro-media', cs: 'Press Kit / Pro média', en: 'Press kit / Media', keywords: 'press kit media loga logo tiskove zpravy pr' },
  { id: 'ig', href: '/ig', cs: 'Odkazy z Instagramu (/ig)', en: 'Instagram links (/ig)', keywords: 'instagram ig link in bio odkazy' },
  { id: 'uchazeci', href: '/uchazeci', cs: 'Pro uchazeče a středoškoláky', en: 'Prospective students', keywords: 'uchazeci stredoskolaci prijimacky prijimaci rizeni dod den otevrenych dveri studium fappz' },
  { id: 'spolkovy-archiv', href: '/spolkovy-archiv', cs: 'Spolkový archiv dokumentů', en: 'Association document archive', keywords: 'archiv stanovy zapisy vyrocni zpravy dokumenty' },
  { id: 'vyrocni-zpravy', href: '/vyrocni-zpravy', cs: 'Výroční zprávy', en: 'Annual reports', keywords: 'vyrocni zprava report' },
  { id: 'doucovani', href: '/doucovani', cs: 'Doučování mezi studenty', en: 'Peer tutoring', keywords: 'doucovani tutoring predmety pomoc' },
  { id: 'pristupnost', href: '/pristupnost', cs: 'Přístupnost', en: 'Accessibility', keywords: 'pristupnost accessibility kontrast' },
  { id: 'prihlaska', href: '/prihlaska', cs: 'Přihláška do spolku', en: 'Membership application', keywords: 'clenstvi prihlaska pridej se join' },
  { id: 'kontakt', href: '/kontakt', cs: 'Kontakt', en: 'Contact', keywords: 'email adresa kontakt' },
  { id: 'o-nas', href: '/o-nas', cs: 'O nás', en: 'About us', keywords: 'spolek vybor tym' },
  { id: 'vybor', href: '/vybor', cs: 'Výbor spolku', en: 'Board', keywords: 'vybor predseda board' },
  { id: 'sos', href: '/sos', cs: 'SOS pro prváky', en: 'Freshman SOS', keywords: 'prvak prvaci pomoc' },
  { id: 'pruvodce', href: '/pruvodce', cs: 'Průvodce prváka', en: 'Freshman guide', keywords: 'pruvodce navod prvak' },
  { id: 'schranka-duvery', href: '/schranka-duvery', cs: 'Schránka důvěry', en: 'Trust box', keywords: 'anonymni podnet duvera' },
  { id: 'menza', href: '/menza', cs: 'Menu menzy', en: 'Canteen menu', keywords: 'menza jidlo obed bufet canteen' },
  { id: 'doprava', href: '/doprava', cs: 'Odjezdy MHD', en: 'Public transport', keywords: 'mhd autobus 107 147 doprava bus' },
  { id: 'mapa', href: '/mapa', cs: 'Mapa kampusu', en: 'Campus map', keywords: 'mapa kampus aed budovy map' },
  { id: 'slevy', href: '/slevy', cs: 'Studentské slevy', en: 'Student discounts', keywords: 'slevy isic discount' },
  { id: 'galerie', href: '/galerie', cs: 'Fotogalerie', en: 'Gallery', keywords: 'fotky foto galerie' },
  { id: 'merch', href: '/merch', cs: 'Merch / e-shop', en: 'Merch / shop', keywords: 'eshop obchod tricko mikina merch' },
  { id: 'ztraty-a-nalezy', href: '/ztraty-a-nalezy', cs: 'Ztráty a nálezy', en: 'Lost & found', keywords: 'ztraty nalezy lost found' },
  { id: 'faq', href: '/faq', cs: 'Časté dotazy', en: 'FAQ', keywords: 'faq otazky dotazy' },
  { id: 'daruj', href: '/daruj', cs: 'Podpoř nás', en: 'Donate', keywords: 'dar daruj podpora donate' },
];

const MEMBER_TABS: StaticPage[] = [
  { id: 'dashboard', href: '/clen#dashboard', cs: 'Členská nástěnka', en: 'Member dashboard' },
  { id: 'notifications', href: '/clen#notifications', cs: 'Notifikace', en: 'Notifications', keywords: 'upozorneni zvonecek' },
  { id: 'my_events', href: '/clen#my_events', cs: 'Moje akce a vstupenky', en: 'My events & tickets', keywords: 'vstupenky listky qr' },
  { id: 'card', href: '/clen#card', cs: 'Členská karta', en: 'Member card', keywords: 'karta qr' },
  { id: 'membership_fee', href: '/clen#membership_fee', cs: 'Členský příspěvek', en: 'Membership fee', keywords: 'platba poplatek prispevek' },
  { id: 'shifts', href: '/clen#shifts', cs: 'Moje směny', en: 'My shifts', keywords: 'smeny dobrovolnictvi brigada' },
  { id: 'rewards', href: '/clen#rewards', cs: 'Pupen body a odměny', en: 'Points & rewards', keywords: 'body odmeny kudos' },
  { id: 'wiki', href: '/clen#wiki', cs: 'Pupen Wiki', en: 'Pupen Wiki', keywords: 'wiki navody postupy' },
  { id: 'inventory', href: '/clen#inventory', cs: 'Půjčovna majetku', en: 'Equipment loans', keywords: 'pujcovna majetek vypujcka' },
  { id: 'archive_docs', href: '/clen#archive_docs', cs: 'Archiv dokumentů', en: 'Document archive', keywords: 'zapisy stanovy smernice' },
  { id: 'voting', href: '/clen#voting', cs: 'Hlasování', en: 'Voting', keywords: 'hlasovani volby' },
  { id: 'settings', href: '/clen#settings', cs: 'Nastavení účtu', en: 'Account settings', keywords: 'profil heslo nastaveni' },
];

const staticDocs = (list: StaticPage[], type: 'page' | 'member_tab', lang: SearchLang): Doc[] =>
  list.map((p) => ({
    id: `${type}:${p.id}`,
    type,
    title: lang === 'en' ? p.en : p.cs,
    href: `/${lang}${p.href}`,
    keywords: `${p.cs} ${p.en} ${p.keywords || ''} ${p.href}`,
  }));

// ------------------------------------------------------------------ Korpusy

const SCHEDULE_CATEGORY_WORDS: Record<string, string> = {
  exam: 'zkousky zkouskove obdobi exam',
  state_exam: 'statnice statni zaverecne zkousky szz state exam',
  graduation: 'promoce graduation',
  holiday: 'prazdniny volno holiday',
  teaching: 'vyuka semestr teaching',
  admission: 'prijimacky prijimaci rizeni dod den otevrenych dveri admission',
  scholarship: 'stipendium stipko scholarship',
  consultation: 'konzultace consultation',
  event: 'akce event',
};

async function loadPublicCorpus(lang: SearchLang): Promise<Doc[]> {
  const sb = getServerSupabase();
  const nowIso = new Date().toISOString();
  const [events, posts, schedule, docs, faqs] = await Promise.all([
    rows<{ id: string; title: string; title_en: string | null; date: string | null; location: string | null; category: string | null; is_member_only: boolean | null }>(
      sb.from('events').select('id, title, title_en, date, location, category, is_member_only').is('deleted_at', null).not('published_at', 'is', null).lte('published_at', nowIso).order('date', { ascending: false }).limit(400),
    ),
    rows<{ id: string; title: string; title_en: string | null; excerpt: string | null; category: string | null; tags: string[] | null; published_at: string | null }>(
      sb.from('posts').select('id, title, title_en, excerpt, category, tags, published_at').is('deleted_at', null).not('published_at', 'is', null).lte('published_at', nowIso).order('published_at', { ascending: false }).limit(400),
    ),
    rows<{ id: string; title: string; title_en: string | null; category: string | null; start_date: string; end_date: string | null; scope: string | null; location: string | null }>(
      sb.from('academic_schedule').select('id, title, title_en, category, start_date, end_date, scope, location').eq('is_active', true).order('start_date').limit(800),
    ),
    rows<{ id: string; title: string; category: string | null; year: number | null; description: string | null; file_url: string | null }>(
      sb.from('archive_documents').select('id, title, category, year, description, file_url').eq('visibility', 'public').order('year', { ascending: false }).limit(500),
    ),
    rows<{ id: string; question: string; question_en: string | null; answer: string | null }>(
      sb.from('faqs').select('id, question, question_en, answer').eq('is_public', true).limit(300),
    ),
  ]);
  const today = new Date().toISOString().slice(0, 10);
  const out: Doc[] = staticDocs(PUBLIC_PAGES, 'page', lang);
  for (const e of events) {
    if (e.is_member_only) continue;
    const upcoming = !!e.date && e.date.slice(0, 10) >= today;
    out.push({
      id: `event:${e.id}`,
      type: 'event',
      title: pick(lang, e.title, e.title_en),
      subtitle: [fmtDate(e.date, lang), e.location].filter(Boolean).join(' · '),
      href: `/${lang}/akce/${e.id}`,
      keywords: `${e.title} ${e.title_en || ''} ${e.location || ''} ${e.category || ''}`,
      boost: upcoming ? 0.6 : 0,
    });
  }
  for (const p of posts) {
    out.push({
      id: `post:${p.id}`,
      type: 'post',
      title: pick(lang, p.title, p.title_en),
      subtitle: fmtDate(p.published_at, lang),
      href: `/${lang}/novinky/${p.id}`,
      keywords: `${p.title} ${p.title_en || ''} ${p.excerpt || ''} ${p.category || ''} ${(p.tags || []).join(' ')}`,
    });
  }
  for (const s of schedule) {
    const title = pick(lang, s.title, s.title_en);
    const range = s.end_date && s.end_date !== s.start_date ? `${fmtDate(s.start_date, lang)} – ${fmtDate(s.end_date, lang)}` : fmtDate(s.start_date, lang);
    const ended = (s.end_date || s.start_date) < today;
    out.push({
      id: `schedule:${s.id}`,
      type: 'schedule',
      title,
      subtitle: [range, s.scope, s.location].filter(Boolean).join(' · '),
      href: `/${lang}/harmonogram?q=${encodeURIComponent(s.title)}`,
      keywords: `${s.title} ${s.title_en || ''} ${SCHEDULE_CATEGORY_WORDS[s.category || ''] || ''} ${s.scope || ''} ${s.location || ''}`,
      boost: ended ? -0.5 : 0.3,
    });
  }
  for (const d of docs) {
    out.push({
      id: `document:${d.id}`,
      type: 'document',
      title: d.title,
      subtitle: [d.year, d.category].filter(Boolean).join(' · '),
      href: d.file_url || `/${lang}/spolkovy-archiv`,
      external: !!d.file_url,
      keywords: `${d.title} ${d.description || ''} ${d.category || ''} ${d.year || ''}`,
    });
  }
  for (const f of faqs) {
    out.push({
      id: `faq:${f.id}`,
      type: 'faq',
      title: pick(lang, f.question, f.question_en),
      href: `/${lang}/faq`,
      keywords: `${f.question} ${f.question_en || ''} ${String(f.answer || '').replace(/<[^>]+>/g, ' ').slice(0, 400)}`,
    });
  }
  return out;
}

async function loadMemberCorpus(lang: SearchLang, seesBoardWiki: boolean, seesBoardDocs: boolean): Promise<Doc[]> {
  const sb = getServerSupabase();
  const [wiki, docs, assets, tutoring] = await Promise.all([
    rows<{ id: string; title: string; category: string | null; content: string | null; visibility: string }>(
      sb.from('wiki_pages').select('id, title, category, content, visibility').eq('is_published', true).in('visibility', seesBoardWiki ? ['members', 'board'] : ['members']).limit(500),
    ),
    rows<{ id: string; title: string; category: string | null; year: number | null; description: string | null; file_url: string | null }>(
      sb.from('archive_documents').select('id, title, category, year, description, file_url').in('visibility', seesBoardDocs ? ['members', 'board'] : ['members']).limit(800),
    ),
    rows<{ id: string; name: string; category: string | null; location: string | null; note: string | null }>(
      sb.from('inventory_items').select('id, name, category, location, note').in('status', ['ok', 'damaged']).limit(800),
    ),
    rows<{ id: string; subject: string | null; faculty: string | null; kind: string | null; description: string | null; author_name: string | null }>(
      sb.from('tutoring_offers').select('id, subject, faculty, kind, description, author_name').eq('status', 'approved').limit(300),
    ),
  ]);
  const out: Doc[] = staticDocs(MEMBER_TABS, 'member_tab', lang);
  for (const w of wiki) {
    out.push({ id: `wiki:${w.id}`, type: 'wiki', title: w.title, subtitle: w.category || undefined, href: `/${lang}/clen#wiki`, keywords: `${w.title} ${w.category || ''} ${String(w.content || '').replace(/<[^>]+>/g, ' ').slice(0, 600)}` });
  }
  for (const d of docs) {
    out.push({ id: `member_doc:${d.id}`, type: 'member_doc', title: d.title, subtitle: [d.year, d.category].filter(Boolean).join(' · '), href: `/${lang}/clen#archive_docs`, keywords: `${d.title} ${d.description || ''} ${d.category || ''} ${d.year || ''}` });
  }
  for (const a of assets) {
    out.push({ id: `asset:${a.id}`, type: 'asset', title: a.name, subtitle: [a.category, a.location].filter(Boolean).join(' · '), href: `/${lang}/clen#inventory`, keywords: `${a.name} ${a.category || ''} ${a.location || ''} ${a.note || ''} pujcovna` });
  }
  for (const t of tutoring) {
    const title = [t.subject, t.author_name].filter(Boolean).join(' – ') || 'Doučování';
    out.push({ id: `tutoring:${t.id}`, type: 'tutoring', title, subtitle: [t.kind, t.faculty].filter(Boolean).join(' · '), href: `/${lang}/doucovani`, keywords: `${t.subject || ''} ${t.faculty || ''} ${t.description || ''} doucovani` });
  }
  return out;
}

async function loadAdminCorpus(lang: SearchLang, perms: { events: boolean; inventory: boolean; members: boolean }): Promise<Doc[]> {
  const sb = getServerSupabase();
  const base = `/${lang}/admin/dashboard`;
  const [tasks, events, loans, items, people] = await Promise.all([
    perms.events ? rows<{ id: string; event_id: string; title: string; assignee: string | null; due_date: string | null; done: boolean }>(sb.from('event_checklists').select('id, event_id, title, assignee, due_date, done').order('created_at', { ascending: false }).limit(1000)) : Promise.resolve([]),
    perms.events ? rows<{ id: string; title: string }>(sb.from('events').select('id, title').is('deleted_at', null).order('date', { ascending: false }).limit(300)) : Promise.resolve([]),
    perms.inventory ? rows<{ id: string; item_id: string; borrower_name: string | null; status: string; date_from: string; date_to: string; qty: number }>(sb.from('inventory_loans').select('id, item_id, borrower_name, status, date_from, date_to, qty').order('date_from', { ascending: false }).limit(800)) : Promise.resolve([]),
    perms.inventory ? rows<{ id: string; name: string }>(sb.from('inventory_items').select('id, name').limit(1000)) : Promise.resolve([]),
    perms.members ? rows<{ id: string; first_name: string | null; last_name: string | null; email: string | null; member_no: number | null; is_member: boolean | null }>(sb.from('profiles').select('id, first_name, last_name, email, member_no, is_member').limit(5000)) : Promise.resolve([]),
  ]);
  const evTitle = new Map(events.map((e) => [e.id, e.title]));
  const itemName = new Map(items.map((i) => [i.id, i.name]));
  const out: Doc[] = [];
  for (const t of tasks) {
    out.push({
      id: `checklist:${t.id}`,
      type: 'checklist',
      title: `${t.done ? '✓ ' : ''}${t.title}`,
      subtitle: [evTitle.get(t.event_id), t.assignee, t.due_date ? fmtDate(t.due_date, lang) : ''].filter(Boolean).join(' · '),
      href: `${base}#events`,
      keywords: `${t.title} ${t.assignee || ''} ${evTitle.get(t.event_id) || ''} checklist ukol`,
      boost: t.done ? -0.4 : 0,
    });
  }
  for (const l of loans) {
    const name = itemName.get(l.item_id) || '';
    out.push({
      id: `loan:${l.id}`,
      type: 'loan',
      title: `${name}${l.qty > 1 ? ` ×${l.qty}` : ''} → ${l.borrower_name || '?'}`,
      subtitle: [l.status, `${fmtDate(l.date_from, lang)} – ${fmtDate(l.date_to, lang)}`].join(' · '),
      href: `${base}#inventory`,
      keywords: `${name} ${l.borrower_name || ''} ${l.status} vypujcka`,
      boost: ['borrowed', 'overdue', 'requested'].includes(l.status) ? 0.3 : -0.3,
    });
  }
  for (const p of people) {
    const full = [p.first_name, p.last_name].filter(Boolean).join(' ');
    out.push({
      id: `member:${p.id}`,
      type: 'member',
      title: full || p.email || p.id,
      subtitle: [p.email, p.member_no ? `#${p.member_no}` : '', p.is_member ? (lang === 'en' ? 'member' : 'člen') : ''].filter(Boolean).join(' · '),
      href: `${base}#users`,
      keywords: `${full} ${p.email || ''} ${p.member_no || ''}`,
    });
  }
  return out;
}

// ------------------------------------------------------------------ Hledání

function rank(docs: Doc[], query: string, limitPerType: number, limit: number): GlobalSearchItem[] {
  const matcher = createMatcher(query);
  if (!matcher) return [];
  const q = normalize(query);
  const scored: GlobalSearchItem[] = [];
  for (const d of docs) {
    let score = 0;
    const nt = normalize(d.title);
    if (nt === q) score = 6;
    else if (nt.startsWith(q)) score = 4.5;
    else if (matcher(d.title)) score = 3;
    else if (matcher(`${d.title} ${d.keywords}`)) score = 1;
    if (!score) continue;
    const { keywords: _k, boost, ...item } = d;
    void _k;
    scored.push({ ...item, score: score + (boost || 0) });
  }
  scored.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title));
  const perType = new Map<string, number>();
  const out: GlobalSearchItem[] = [];
  for (const it of scored) {
    const n = perType.get(it.type) || 0;
    if (n >= limitPerType) continue;
    perType.set(it.type, n + 1);
    out.push(it);
    if (out.length >= limit) break;
  }
  return out;
}

export type SearchAccess = {
  scope: SearchScope;
  profile: Record<string, unknown> | null;
};

/** Hlavní vstup: vrátí výsledky pro efektivní rozsah (už ověřený volajícím). */
export async function globalSearch(query: string, lang: SearchLang, access: SearchAccess, limit = 24): Promise<GlobalSearchItem[]> {
  const q = query.trim().slice(0, 80);
  if (normalize(q).length < 2) return [];
  const docs: Doc[] = [...(await cached(`public:${lang}`, () => loadPublicCorpus(lang)))];
  const profile = access.profile;
  if (access.scope === 'member' || access.scope === 'admin') {
    const wikiBoard = hasModulePermission(profile, 'wiki', 'view');
    const docsBoard = hasModulePermission(profile, 'archive_docs', 'view');
    docs.push(...(await cached(`member:${lang}:${wikiBoard ? 1 : 0}${docsBoard ? 1 : 0}`, () => loadMemberCorpus(lang, wikiBoard, docsBoard))));
  }
  if (access.scope === 'admin') {
    const perms = {
      events: hasModulePermission(profile, 'events', 'view'),
      inventory: hasModulePermission(profile, 'inventory', 'view'),
      members: profile?.can_manage_admins === true,
    };
    const key = `admin:${lang}:${perms.events ? 1 : 0}${perms.inventory ? 1 : 0}${perms.members ? 1 : 0}`;
    docs.push(...(await cached(key, () => loadAdminCorpus(lang, perms))));
  }
  return rank(docs, q, access.scope === 'public' ? 6 : 5, limit);
}
