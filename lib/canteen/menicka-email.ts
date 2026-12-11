import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import { getServerSupabase } from '@/lib/supabase-server';
import { isAllowedSender, isAuthenticatedSender } from '@/lib/bank-transactions/notification-parser';
import { normalizeDishes, type CanteenDish, type CanteenVenue } from '@/lib/canteen/types';

const MAX_MESSAGES = 20;
const MAX_MESSAGE_BYTES = 512 * 1024;
const PRICE_RE = /(\d{2,4}(?:[.,]\d{1,2})?)\s*(?:Kč|CZK|,-)/i;
const CATEGORY_RE = /^(pol[ée]vk[ay]?|hlavn[íi]\s+j[ií]dl[ao]?|hlavn[íi]\s+chody|j[ií]dl[ao]|hotov[áa]\s+j[ií]dla|minutky|saláty?|dezerty?)\s*:?$/i;
const NOISE_RE = /(@|https?:\/\/|www\.|tel\.?|telefon|\+420|odhlásit|unsubscribe|kontakt|adresa)/i;

export type MenickaResult = { skipped?: string; scanned: number; matched: number; synced: string[]; error?: string };

function imapEnv() {
  const host = String(process.env.MENICKA_IMAP_HOST || '').trim();
  const user = String(process.env.MENICKA_IMAP_USER || '').trim();
  const pass = String(process.env.MENICKA_IMAP_PASS || '');
  if (!host || !user || !pass) return null;
  const port = Number(process.env.MENICKA_IMAP_PORT || 993) || 993;
  return {
    host,
    user,
    pass,
    port,
    secure: port === 993,
    folder: String(process.env.MENICKA_IMAP_FOLDER || 'INBOX').trim() || 'INBOX',
    senders: String(process.env.MENICKA_IMAP_SENDERS || 'menicka.cz').split(',').map((s) => s.trim()).filter(Boolean),
  };
}

/** Z textu e-mailu vytáhne jen kategorie, názvy jídel a ceny. Kontakty, podpisy a odkazy se zahazují. */
export function parseMenickaText(text: string): CanteenDish[] {
  const dishes: CanteenDish[] = [];
  let category = 'Hlavní jídlo';
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.replace(/\s+/g, ' ').trim();
    if (!line || line.length > 240) continue;
    if (CATEGORY_RE.test(line)) {
      category = /pol[ée]v/i.test(line) ? 'Polévka' : 'Hlavní jídlo';
      continue;
    }
    const m = line.match(PRICE_RE);
    if (!m || NOISE_RE.test(line)) continue;
    const price = Number(m[1].replace(',', '.'));
    const name = line
      .replace(PRICE_RE, '')
      .replace(/^[\s\-–•*\d.)]+/, '')
      .replace(/[\s\-–:|]+$/, '')
      .trim();
    if (name.length < 3 || !Number.isFinite(price)) continue;
    dishes.push({ category: /pol[ée]vk/i.test(name.split(' ')[0]) ? 'Polévka' : category, name: name.slice(0, 200), price_regular: price, price_student: null });
  }
  return normalizeDishes(dishes).slice(0, 40);
}

/** Část B – menicka.cz přes IMAP (stejná knihovna a TLS vzor jako bankovní párování). Mailbox se nemění. */
export async function runMenickaEmailSync(): Promise<MenickaResult> {
  const sb = getServerSupabase();
  const out: MenickaResult = { scanned: 0, matched: 0, synced: [] };
  const st = await sb.from('canteen_sync_state').select('menicka_email_enabled').eq('id', 1).maybeSingle();
  if (!st.data?.menicka_email_enabled) return { ...out, skipped: 'DISABLED' };
  const env = imapEnv();
  if (!env) return { ...out, skipped: 'NOT_CONFIGURED' };
  const vr = await sb.from('canteen_venues').select('*').eq('source_type', 'menicka_email').eq('is_active', true).eq('consent_status', 'approved');
  const venues = ((vr.data || []) as CanteenVenue[]).filter((v) => String(v.match_name || '').trim());
  if (!venues.length) return { ...out, skipped: 'NO_APPROVED_VENUES' };

  const client = new ImapFlow({
    host: env.host,
    port: env.port,
    secure: env.secure,
    auth: { user: env.user, pass: env.pass },
    logger: false,
    tls: { rejectUnauthorized: true, minVersion: 'TLSv1.2' },
    socketTimeout: 60_000,
  });

  try {
    await client.connect();
    const lock = await client.getMailboxLock(env.folder);
    try {
      const since = new Date(Date.now() - 2 * 86400_000);
      const found = await client.search({ since }, { uid: true });
      const uids = Array.isArray(found) ? found.slice(-MAX_MESSAGES * 5) : [];
      out.scanned = uids.length;
      const wanted: number[] = [];
      if (uids.length) {
        for await (const msg of client.fetch(uids, { uid: true, envelope: true, size: true }, { uid: true })) {
          const from = String(msg.envelope?.from?.[0]?.address || '').toLowerCase();
          if (isAllowedSender(from, env.senders) && Number(msg.size || 0) <= MAX_MESSAGE_BYTES) wanted.push(msg.uid);
        }
      }
      const sources: Buffer[] = [];
      const batch = wanted.slice(-MAX_MESSAGES);
      if (batch.length) {
        for await (const msg of client.fetch(batch, { uid: true, source: true }, { uid: true })) if (msg.source) sources.push(msg.source);
      }
      for (const source of sources) {
        const parsed = await simpleParser(source, { skipHtmlToText: false, skipTextToHtml: true, skipImageLinks: true });
        const from = String(parsed.from?.value?.[0]?.address || '').toLowerCase();
        const authHeaders = parsed.headerLines.filter((h) => h.key === 'authentication-results').map((h) => h.line);
        if (!isAuthenticatedSender(authHeaders, from)) continue;
        const text = parsed.text || '';
        const hay = `${parsed.subject || ''}\n${text}`.toLowerCase();
        const venue = venues.find((v) => hay.includes(String(v.match_name).toLowerCase()));
        if (!venue) continue;
        out.matched += 1;
        const dishes = parseMenickaText(text);
        if (!dishes.length) continue;
        const date = (parsed.date || new Date()).toLocaleDateString('sv-SE', { timeZone: 'Europe/Prague' });
        const now = new Date().toISOString();
        const up = await sb.from('canteen_menu_cache').upsert(
          { menu_date: date, venue: venue.name, venue_id: venue.id, items: dishes, source: 'menicka_email', source_label: `${venue.operator_name || venue.name} (menicka.cz)`, fetched_at: now, updated_at: now },
          { onConflict: 'menu_date,venue' },
        );
        if (!up.error && !out.synced.includes(venue.id)) out.synced.push(venue.id);
      }
    } finally {
      lock.release();
    }
    await client.logout().catch(() => undefined);
  } catch (e) {
    out.error = e instanceof Error ? e.message : 'IMAP_ERROR';
    await sb.from('canteen_sync_state').update({ last_error: `IMAP: ${out.error}`.slice(0, 300), updated_at: new Date().toISOString() }).eq('id', 1);
    try { client.close(); } catch { /* ignore */ }
  }
  if (out.synced.length) await sb.from('canteen_sync_state').update({ last_synced_at: new Date().toISOString() }).eq('id', 1);
  return out;
}
