/** Nástěnka a interakce: sdílené typy a čisté funkce (bez 'use client'). */
export const USER_KINDS = ['flat', 'tutoring', 'ride', 'book', 'lost', 'found', 'idea', 'petition', 'review'] as const;
export const CURATED_KINDS = ['club', 'scholarship', 'playlist'] as const;
export const ALL_KINDS = [...USER_KINDS, ...CURATED_KINDS] as const;
export type Kind = (typeof ALL_KINDS)[number];

/** Druhy, kterým jde vyjádřit podporu: nápad (hlas) a petice (podpis). */
export const SUPPORTABLE: readonly Kind[] = ['idea', 'petition'];
/** Inzeráty po čase zmizí samy. */
export const EXPIRY_DAYS: Partial<Record<Kind, number>> = { flat: 60, tutoring: 90, ride: 30, book: 90, lost: 60, found: 60 };

export type BoardItem = { id: string; kind: Kind; title: string; body: string; contact: string; url: string; rating: number | null; created_at: string; support: number; supported: boolean; mine: boolean; status: string };

export type QuizQuestion = { q: string; options: string[]; correct: number };

/** Bloky oddělené prázdným řádkem: otázka a 2–6 možností, správná začíná hvězdičkou. */
export function parseQuiz(text: string): QuizQuestion[] | null {
  const blocks = text.replace(/\r/g, '').split(/\n\s*\n/).map((b) => b.split('\n').map((l) => l.trim()).filter(Boolean)).filter((b) => b.length);
  const out: QuizQuestion[] = [];
  for (const [q, ...lines] of blocks) {
    const marked = lines.map((l, i) => (l.startsWith('*') ? i : -1)).filter((i) => i >= 0);
    if (lines.length < 2 || lines.length > 6 || marked.length !== 1) return null;
    out.push({ q: q.slice(0, 300), options: lines.map((l) => l.replace(/^\*\s*/, '').slice(0, 160)), correct: marked[0] });
  }
  return out.length && out.length <= 50 ? out : null;
}

/** Počet správných odpovědí; otázka se počítá až po odhalení. */
export function quizScores(questions: QuizQuestion[], current: number, revealed: boolean, players: { id: string; name: string }[], answers: { player_id: string; question: number; choice: number }[]) {
  const counted = revealed ? current : current - 1;
  return players
    .map((p) => ({ id: p.id, name: p.name, score: answers.filter((a) => a.player_id === p.id && a.question <= counted && questions[a.question]?.correct === a.choice).length }))
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
}

export type PhoneContact = { name: string; department: string; room: string; extension: string; phone: string; email: string };

const HEADERS: Record<string, keyof PhoneContact> = { jmeno: 'name', name: 'name', oddeleni: 'department', pracoviste: 'department', katedra: 'department', department: 'department', mistnost: 'room', room: 'room', klapka: 'extension', linka: 'extension', extension: 'extension', telefon: 'phone', phone: 'phone', mobil: 'phone', email: 'email', mail: 'email' };
const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z]/g, '');

/** Import telefonního seznamu z CSV (oddělovač středník, čárka nebo tabulátor, podporuje uvozovky). */
export function parsePhoneCsv(text: string): PhoneContact[] | null {
  const src = text.replace(/^\uFEFF/, '').replace(/\r/g, '');
  const first = src.split('\n')[0] ?? '';
  const delimiter = [';', '\t', ','].sort((a, b) => first.split(b).length - first.split(a).length)[0];
  const rows: string[][] = [[]];
  let field = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c !== '"') field += c;
      else if (src[i + 1] === '"') field += src[++i];
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === delimiter || c === '\n') {
      rows[rows.length - 1].push(field);
      field = '';
      if (c === '\n') rows.push([]);
    } else field += c;
  }
  rows[rows.length - 1].push(field);
  const columns = rows[0].map((h) => HEADERS[plain(h)]);
  if (!columns.includes('name')) return null;
  const out: PhoneContact[] = [];
  for (const row of rows.slice(1)) {
    const c: PhoneContact = { name: '', department: '', room: '', extension: '', phone: '', email: '' };
    columns.forEach((key, i) => {
      if (key) c[key] = (row[i] ?? '').trim().slice(0, key === 'extension' ? 10 : key === 'phone' ? 40 : 100);
    });
    if (c.name) out.push(c);
  }
  return out.length && out.length <= 5000 ? out : null;
}
