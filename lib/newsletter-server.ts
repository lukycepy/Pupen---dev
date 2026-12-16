import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import { inBatches } from '@/lib/cron';
import { getDictionary } from '@/lib/get-dictionary';
import { sendMail } from '@/lib/mailer';
import { abWinner, blockLinks, renderHtml, renderText, type Block } from '@/lib/newsletter';
import { getPublicBaseUrl } from '@/lib/public-base-url';
import { getServerSupabase } from '@/lib/supabase-server';

export const TOKEN_RE = /^[a-f0-9]{64}$/;
type Campaign = { id: string; kind: string; subject: string; subject_b: string; ab_percent: number; ab_until: string | null; blocks: Block[]; segments: string[]; recipients: string[]; links: string[]; status: string };

export async function sendConfirmation(email: string, token: string, lang: 'cs' | 'en'): Promise<void> {
  const t = (await getDictionary(lang)).newsletterPage.mail;
  await sendMail({ to: [email], subject: t.confirmSubject, text: `${t.confirmText}\n\n${getPublicBaseUrl()}/${lang}/newsletter/potvrdit/${token}` });
}

/**
 * Přihlášení k odběru s double opt-in (COM-008). Aktivní kontakt se nemění; odhlášený se vrací jen přes nové
 * potvrzení. Volající neprozrazuje, zda adresa existovala.
 */
export async function subscribe(input: { email: string; name?: string; segments?: string[]; lang: 'cs' | 'en'; source: string }): Promise<void> {
  const db = getServerSupabase();
  const email = input.email.trim().toLowerCase();
  const existing = await db.from('nl_subscribers').select('id, status, token').eq('email', email).maybeSingle();
  if (existing.error) throw existing.error;
  let token = existing.data?.token as string | undefined;
  if (existing.data?.status === 'active') return;
  if (!existing.data) {
    const inserted = await db.from('nl_subscribers').insert({ email, name: input.name ?? '', segments: input.segments ?? [], lang: input.lang, source: input.source }).select('token').single();
    if (inserted.error) throw inserted.error;
    token = inserted.data.token as string;
  }
  await sendConfirmation(email, token!, input.lang);
}

/** Zařadí příjemce kampaně do fronty; A/B vzorek dostane variantu a/b, zbytek počká na vítěze. */
export async function enqueueCampaign(id: string): Promise<number> {
  const db = getServerSupabase();
  const { data, error } = await db.from('nl_campaigns').update({ status: 'sending' }).eq('id', id).in('status', ['draft', 'scheduled']).select('*').maybeSingle();
  if (error) throw error;
  if (!data) return 0;
  const campaign = data as unknown as Campaign;
  let people: { id: string | null; email: string }[];
  if (campaign.kind === 'assembly') {
    // Pozvánka na valnou hromadu jde všem členům bez ohledu na newsletter (COM-033).
    const members = await db.from('profiles').select('email').eq('is_member', true).eq('is_active', true).not('email', 'is', null).limit(5000);
    if (members.error) throw members.error;
    people = members.data.map((m) => ({ id: null, email: (m.email as string).toLowerCase() }));
  } else if (campaign.kind === 'outreach') {
    people = campaign.recipients.map((email) => ({ id: null, email: email.toLowerCase() }));
  } else {
    let query = db.from('nl_subscribers').select('id, email').eq('status', 'active').limit(10000);
    if (campaign.segments.length) query = query.overlaps('segments', campaign.segments);
    const subs = await query;
    if (subs.error) throw subs.error;
    people = subs.data.map((s) => ({ id: s.id as string, email: s.email as string }));
  }
  const sample = campaign.subject_b && campaign.ab_percent > 0 ? Math.ceil((people.length * campaign.ab_percent) / 100) : 0;
  const shuffled = people.map((p) => ({ p, r: Math.random() })).sort((a, b) => a.r - b.r).map((x) => x.p);
  const rows = shuffled.map((p, i) => ({ campaign_id: id, subscriber_id: p.id, email: p.email, variant: sample ? (i < sample * 2 ? (i % 2 ? 'b' : 'a') : 'rest') : 'a' }));
  if (rows.length) {
    const inserted = await db.from('nl_sends').upsert(rows, { onConflict: 'campaign_id,email', ignoreDuplicates: true });
    if (inserted.error) throw inserted.error;
  }
  const update = await db.from('nl_campaigns').update({ links: blockLinks(campaign.blocks), ab_until: sample ? new Date(Date.now() + 4 * 3_600_000).toISOString() : null, ...(rows.length ? {} : { status: 'sent', sent_at: new Date().toISOString() }) }).eq('id', id);
  if (update.error) throw update.error;
  return rows.length;
}

/** Sestaví a odešle jednu zprávu. Smluvní adresy (valná hromada, oslovení) nemají odhlašovací odkaz newsletteru. */
export async function deliver(campaign: Pick<Campaign, 'kind' | 'subject' | 'blocks' | 'links'>, to: string, send: { token: string; subscriberToken: string | null; lang: 'cs' | 'en' }): Promise<void> {
  const t = (await getDictionary(send.lang)).newsletterPage.mail;
  const base = getPublicBaseUrl();
  const unsubscribe = send.subscriberToken ? `${base}/${send.lang}/newsletter/odhlasit/${send.subscriberToken}` : '';
  const tracked = campaign.kind !== 'assembly';
  const html = renderHtml(campaign.blocks, {
    link: tracked ? (url) => `${base}/api/newsletter/track?c=${send.token}&l=${campaign.links.indexOf(url)}` : undefined,
    pixel: tracked ? `${base}/api/newsletter/track?o=${send.token}` : undefined,
    footer: t.footer, footerUrl: unsubscribe || undefined, footerLabel: t.unsubscribe,
  });
  await sendMail({
    to: [to],
    subject: campaign.subject,
    text: unsubscribe ? `${renderText(campaign.blocks)}\n\n${t.unsubscribe}: ${unsubscribe}` : renderText(campaign.blocks),
    html,
    headers: send.subscriberToken ? { 'List-Unsubscribe': `<${base}/api/newsletter/unsubscribe?token=${send.subscriberToken}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } : undefined,
  });
}

/** Krok cronu: naplánované kampaně, vyhodnocení A/B a jedna dávka z fronty (COM-012/013/015). */
export async function processQueue(limit: number): Promise<{ sent: number; failed: number }> {
  const db = getServerSupabase();
  const now = new Date().toISOString();
  const due = await db.from('nl_campaigns').select('id').eq('status', 'scheduled').lte('scheduled_at', now);
  if (due.error) throw due.error;
  for (const c of due.data) await enqueueCampaign(c.id as string);

  const tests = await db.from('nl_campaigns').select('id').eq('status', 'sending').lte('ab_until', now);
  if (tests.error) throw tests.error;
  for (const c of tests.data) {
    const sample = await db.from('nl_sends').select('variant, opened_at').eq('campaign_id', c.id).in('variant', ['a', 'b']);
    if (sample.error) throw sample.error;
    if (abWinner(sample.data as { variant: string; opened_at: string | null }[]) === 'b') {
      const full = await db.from('nl_campaigns').select('subject_b').eq('id', c.id).single();
      await db.from('nl_campaigns').update({ subject: full.data!.subject_b as string }).eq('id', c.id);
    }
    await db.from('nl_campaigns').update({ ab_until: null }).eq('id', c.id);
  }

  const batch = await db.rpc('nl_claim_batch', { p_limit: limit });
  if (batch.error) throw batch.error;
  const rows = (batch.data ?? []) as { id: string; campaign_id: string; subscriber_id: string | null; email: string; variant: string; token: string }[];
  const result = { sent: 0, failed: 0 };
  const campaigns = new Map<string, Campaign>();
  await inBatches(rows, 5, 1000, async (row) => {
    try {
      let campaign = campaigns.get(row.campaign_id);
      if (!campaign) {
        const c = await db.from('nl_campaigns').select('*').eq('id', row.campaign_id).single();
        if (c.error) throw c.error;
        campaign = c.data as unknown as Campaign;
        campaigns.set(row.campaign_id, campaign);
      }
      const sub = row.subscriber_id ? (await db.from('nl_subscribers').select('token, lang, status').eq('id', row.subscriber_id).maybeSingle()).data : null;
      // Mezitím odhlášený nebo neplatný kontakt už nic nedostane.
      if (row.subscriber_id && sub?.status !== 'active') throw new Error('unsubscribed');
      await deliver({ ...campaign, subject: row.variant === 'b' ? campaign.subject_b : campaign.subject }, row.email, { token: row.token, subscriberToken: (sub?.token as string) ?? null, lang: (sub?.lang as 'cs' | 'en') ?? 'cs' });
      await db.from('nl_sends').update({ status: 'sent', sent_at: new Date().toISOString() }).eq('id', row.id);
      result.sent++;
    } catch (error) {
      await db.from('nl_sends').update({ status: 'failed', error: (error instanceof Error ? error.message : 'error').slice(0, 300) }).eq('id', row.id);
      result.failed++;
    }
  });

  const running = await db.from('nl_campaigns').select('id').eq('status', 'sending');
  for (const c of running.data ?? []) {
    const left = await db.from('nl_sends').select('id', { count: 'exact', head: true }).eq('campaign_id', c.id).in('status', ['queued', 'sending']);
    if (left.count === 0) await db.from('nl_campaigns').update({ status: 'sent', sent_at: new Date().toISOString() }).eq('id', c.id);
  }
  return result;
}

/** Uvítací série (COM-031): šablony welcome1–3, další krok vždy za tři dny. */
export async function sendWelcome(limit: number): Promise<number> {
  const db = getServerSupabase();
  const due = await db.from('nl_subscribers').select('id, email, token, lang, welcome_step').eq('status', 'active').lte('welcome_next_at', new Date().toISOString()).limit(limit);
  if (due.error) throw due.error;
  let sent = 0;
  for (const s of due.data) {
    const step = Number(s.welcome_step) + 1;
    const template = await db.from('nl_campaigns').select('*').eq('kind', `welcome${step}`).order('created_at', { ascending: false }).limit(1).maybeSingle();
    const next = step >= 3 || !template.data ? null : new Date(Date.now() + 3 * 86_400_000).toISOString();
    const marked = await db.from('nl_subscribers').update({ welcome_step: step, welcome_next_at: next }).eq('id', s.id);
    if (marked.error) throw marked.error;
    if (!template.data) continue;
    const campaign = template.data as unknown as Campaign;
    const row = await db.from('nl_sends').insert({ campaign_id: campaign.id, subscriber_id: s.id, email: s.email, status: 'sent', sent_at: new Date().toISOString() }).select('token').single();
    if (row.error) continue;
    await deliver({ ...campaign, links: blockLinks(campaign.blocks) }, s.email as string, { token: row.data.token as string, subscriberToken: s.token as string, lang: s.lang as 'cs' | 'en' })
      .then(() => sent++)
      .catch((e) => console.error('[newsletter] uvítání:', e instanceof Error ? e.message : e));
    if (campaign.links.length === 0) await db.from('nl_campaigns').update({ links: blockLinks(campaign.blocks) }).eq('id', campaign.id);
  }
  return sent;
}

type ParsedMail = { messageId: string; from: string; fromName: string; subject: string; text: string; date: Date; raw: string };

/** Posledních 30 dní ze schránky; prefix env: INBOX (info@) nebo BOUNCE. Bez nastavení vrací null (CUST-005). */
export async function readMailbox(prefix: 'INBOX' | 'BOUNCE'): Promise<ParsedMail[] | null> {
  const host = process.env[`${prefix}_IMAP_HOST`];
  const user = process.env[`${prefix}_IMAP_USER`];
  const pass = process.env[`${prefix}_IMAP_PASS`];
  if (!host || !user || !pass) return null;
  const client = new ImapFlow({ host, port: Number(process.env[`${prefix}_IMAP_PORT`]) || 993, secure: true, auth: { user, pass }, logger: false });
  await client.connect();
  const out: ParsedMail[] = [];
  const lock = await client.getMailboxLock('INBOX');
  try {
    const uids = (await client.search({ since: new Date(Date.now() - 30 * 86_400_000) }, { uid: true })) || [];
    for (const uid of uids.slice(-200)) {
      const message = await client.fetchOne(String(uid), { source: true }, { uid: true });
      if (!message || !message.source) continue;
      const mail = await simpleParser(message.source);
      const sender = mail.from?.value[0];
      out.push({ messageId: mail.messageId ?? `${prefix}-${uid}`, from: sender?.address?.toLowerCase() ?? '', fromName: sender?.name ?? '', subject: mail.subject ?? '', text: (mail.text ?? '').slice(0, 20_000), date: mail.date ?? new Date(), raw: message.source.toString('utf8').slice(0, 100_000) });
    }
  } finally {
    lock.release();
    await client.logout();
  }
  return out;
}

/** Trvale nedoručitelné adresy z hlášení o nedoručení (COM-014). */
export function hardBounces(raw: string): string[] {
  if (!/^Status:\s*5\./im.test(raw)) return [];
  return [...raw.matchAll(/^Final-Recipient:\s*rfc822;\s*<?([^\s>]+@[^\s>]+)>?/gim)].map((m) => m[1].toLowerCase());
}
