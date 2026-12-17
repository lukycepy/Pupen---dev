import { createHash } from 'node:crypto';
import { notify } from '@/lib/admin-tools-server';
import { CZU_LETTERS, CZU_PAGE_SIZE, czuPageUrl, czuRowCount, czuTotal, diffContacts, parseCzuPage, type CzuContact } from '@/lib/czu-contacts';
import { fmt } from '@/lib/format';
import { getDictionary } from '@/lib/get-dictionary';
import { getServerSupabase } from '@/lib/supabase-server';

/**
 * Import z veřejného adresáře ČZU. Volat jen po guardu nebo z cronu.
 * Šetrnost ke zdroji: 1 požadavek za 2,5 s, asi 20 požadavků na běh (písmeno se vždy dočte celé),
 * znovu se stahuje až po 7 dnech,
 * souběžné běhy blokuje zámek v DB a po chybě serveru se hodinu nezkouší nic. Výchozí stav je vypnuto.
 */
export const CZU_KEY = 'board.czu_import';
const DELAY_MS = 2500;
const REQUESTS_PER_RUN = 20;
const MAX_PAGES_PER_LETTER = 60;
const FRESH_MS = 7 * 86_400_000;

export type CzuSyncResult = { status: 'disabled' | 'busy' | 'done' | 'backoff'; pages: number; added: number; changed: number; removed: number; suspicious: number };

export async function czuImportEnabled(): Promise<boolean> {
  const { data } = await getServerSupabase().from('site_settings').select('value').eq('key', CZU_KEY).maybeSingle();
  return (data?.value as { enabled?: boolean } | undefined)?.enabled === true;
}

async function lockUntil(ms: number) {
  await getServerSupabase().from('czu_contact_pages').update({ locked_until: new Date(Date.now() + ms).toISOString() }).eq('letter', '_');
}

export async function syncCzuContacts(): Promise<CzuSyncResult> {
  const result: CzuSyncResult = { status: 'done', pages: 0, added: 0, changed: 0, removed: 0, suspicious: 0 };
  if (!(await czuImportEnabled())) return { ...result, status: 'disabled' };
  const db = getServerSupabase();
  const lock = await db.from('czu_contact_pages').update({ locked_until: new Date(Date.now() + 120_000).toISOString() }).eq('letter', '_').lt('locked_until', new Date().toISOString()).select('letter');
  if (lock.error) throw lock.error;
  if (!lock.data.length) return { ...result, status: 'busy' };

  let release = DELAY_MS;
  const names: string[] = [];
  try {
    const known = await db.from('czu_contact_pages').select('letter, hash, fetched_at, entries').neq('letter', '_');
    if (known.error) throw known.error;
    const pages = new Map(known.data.map((p) => [p.letter as string, p]));
    const time = (l: string) => (pages.get(l)?.fetched_at ? Date.parse(pages.get(l)!.fetched_at as string) : 0);
    const stale = CZU_LETTERS.filter((l) => Date.now() - time(l) > FRESH_MS).sort((a, b) => time(a) - time(b));

    let requests = 0;
    const load = async (url: string): Promise<string | null> => {
      if (requests++) await new Promise((resolve) => setTimeout(resolve, DELAY_MS));
      const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; ContactImport/1.0)' }, cache: 'no-store', signal: AbortSignal.timeout(20_000) }).catch(() => null);
      return res?.ok ? res.text() : null;
    };

    for (const letter of stale) {
      if (requests >= REQUESTS_PER_RUN) break;
      // Porovnává se vždy celé písmeno: po přidání člověka se ostatní posouvají mezi stránkami.
      const first = await load(czuPageUrl(letter));
      const total = first === null ? null : czuTotal(first);
      const html = [first];
      for (let p = 2; p <= Math.min(MAX_PAGES_PER_LETTER, Math.ceil((total ?? 0) / CZU_PAGE_SIZE)) && html.at(-1) !== null; p += 1) html.push(await load(czuPageUrl(letter, p)));
      if (html.includes(null)) {
        release = 3_600_000;
        result.status = 'backoff';
        break;
      }
      const joined = html.join('\n');
      const contacts = parseCzuPage(joined);
      const rows = czuRowCount(joined);
      const page = pages.get(letter);
      const previous = Number(page?.entries ?? 0);
      const hash = createHash('sha256').update(JSON.stringify(contacts)).digest('hex');
      result.pages += 1;
      // Náhlý úbytek nejspíš znamená jinou podobu stránky: nic se nemaže, jen se to nahlásí.
      const suspicious = (previous > 0 && contacts.length < previous / 2) || (total === null ? rows >= CZU_PAGE_SIZE : rows < total * 0.9);
      if (suspicious) result.suspicious += 1;
      else if (hash !== page?.hash) {
        const before = await db.from('phone_contacts').select('source_key, name, department, extension, phone, email').eq('czu_page', letter).limit(5000);
        if (before.error) throw before.error;
        const diff = diffContacts(before.data as CzuContact[], contacts);
        const write = [...diff.added, ...diff.changed].map((c) => ({ ...c, source: 'czu', czu_page: letter }));
        for (let i = 0; i < write.length; i += 500) {
          const { error } = await db.from('phone_contacts').upsert(write.slice(i, i + 500), { onConflict: 'source_key' });
          if (error) throw error;
        }
        for (let i = 0; i < diff.removed.length; i += 100) {
          const { error } = await db.from('phone_contacts').delete().eq('czu_page', letter).in('source_key', diff.removed.slice(i, i + 100).map((c) => c.source_key));
          if (error) throw error;
        }
        // První naplnění stránky není „změna seznamu“ (AUT-035).
        if (page?.hash) {
          result.added += diff.added.length;
          result.changed += diff.changed.length;
          result.removed += diff.removed.length;
          names.push(...[...diff.added, ...diff.changed, ...diff.removed].map((c) => c.name));
        }
      }
      const saved = await db.from('czu_contact_pages').upsert({ letter, fetched_at: new Date().toISOString(), ...(suspicious ? {} : { hash, entries: contacts.length }) }, { onConflict: 'letter' });
      if (saved.error) throw saved.error;
    }

    if (result.added + result.changed + result.removed + result.suspicious > 0) {
      const { error } = await db.from('czu_contact_changes').insert({ added: result.added, changed: result.changed, removed: result.removed, suspicious: result.suspicious, names: names.slice(0, 30) });
      if (error) throw error;
      const t = (await getDictionary('cs')).admin.board;
      const admins = await db.from('profiles').select('id').eq('role', 'superadmin').eq('is_active', true);
      await notify((admins.data ?? []).map((p) => p.id as string), fmt(t.czuNotify, { added: result.added, changed: result.changed, removed: result.removed }), '/cs/admin');
    }
    return result;
  } finally {
    await lockUntil(release);
  }
}
