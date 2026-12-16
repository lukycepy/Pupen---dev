import { NextResponse } from 'next/server';
import { verifyTurnstile } from '@/lib/turnstile';
import { z } from 'zod';
import { NO_STORE_HEADERS, jsonError, logSystemAction } from '@/lib/auth';
import { getClientIp } from '@/lib/client-ip';
import { CONTACT_HONEYPOT, CONTACT_LIMITS as L, CONTACT_TOPICS, CONTENT_KEYS, EMAIL_RE, parseContent } from '@/lib/content';
import { mailMode, sendMail } from '@/lib/mailer';
import { getModuleAccess } from '@/lib/public-content';
import { rateLimit } from '@/lib/rate-limit';
import { SITE_KEYS } from '@/lib/site-settings';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_BODY = 8192;
const MINUTE = 60_000;

const Body = z
  .object({
    topic: z.enum(CONTACT_TOPICS),
    name: z.string().trim().min(L.nameMin).max(L.name),
    email: z.string().trim().max(L.email).regex(EMAIL_RE),
    message: z.string().trim().min(L.messageMin).max(L.message),
    lang: z.enum(['cs', 'en']),
    /** Potvrzení, že se odesílatel seznámil s informacemi o zpracování (čl. 13 GDPR). */
    privacy_ack: z.literal(true),
    [CONTACT_HONEYPOT]: z.string().optional(),
  })
  .strict();

const TOPIC_LABELS = { general: 'Obecný dotaz', membership: 'Členství', pr: 'PR a spolupráce', it: 'IT a web', billing: 'Fakturace' } as const;

function tooMany(retryAfterSec: number) {
  return NextResponse.json({ error: 'rate_limited' }, { status: 429, headers: { ...NO_STORE_HEADERS, 'Retry-After': String(retryAfterSec) } });
}

/**
 * Kontaktní formulář (WEB-026, WEB-027, CUST-002). Bez cookies a služeb třetích stran.
 * Obrana: modul musí být viditelný, jen JSON, limit velikosti, honeypot, rate limit na IP i celkový.
 * Zpráva se uloží (retence 12 měsíců, contact_messages.expires_at) a notifikace odejde přes Mailcow (SMTP)
 * na adresy podle tématu (Admin → Obsah → Směrování). Zápis přes service role bez přihlášeného uživatele
 * je vědomá výjimka z pravidla 7 (stejně jako /api/public/ip-request): endpoint nic nečte ven.
 */
export async function POST(req: Request) {
  if ((await getModuleAccess('contact')) !== 'ok') return jsonError('not_found', 404);

  const ip = getClientIp(req.headers) || 'unknown';
  const flood = rateLimit(`contact:flood:${ip}`, 10, MINUTE);
  if (!flood.ok) return tooMany(flood.retryAfterSec);

  if (!(req.headers.get('content-type') || '').startsWith('application/json')) return jsonError('invalid_input', 415);
  if (Number(req.headers.get('content-length') || 0) > MAX_BODY) return jsonError('invalid_input', 413);
  const raw = await req.text();
  if (raw.length > MAX_BODY) return jsonError('invalid_input', 413);
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return jsonError('invalid_input', 400);
  }

  // Honeypot: robot dostane úspěch, nic se neuloží ani neodešle.
  if ((json as Record<string, unknown> | null)?.[CONTACT_HONEYPOT]) return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });

  const parsed = Body.safeParse(json);
  if (!parsed.success) return jsonError('invalid_input', 400);
  const perIp = rateLimit(`contact:${ip}`, 3, 10 * MINUTE);
  if (!perIp.ok) return tooMany(perIp.retryAfterSec);
  const total = rateLimit('contact:total', 60, 60 * MINUTE);
  if (!total.ok) return tooMany(total.retryAfterSec);

  if (!(await verifyTurnstile((json as { turnstile?: unknown }).turnstile, ip === 'unknown' ? null : ip))) return jsonError('invalid_input', 400);
  const { topic, name, email, message, lang } = parsed.data;
  try {
    const supabase = getServerSupabase();
    const { data: row, error } = await supabase.from('contact_messages').insert({ topic, name, email, message, lang }).select('id').single();
    if (error) throw error;

    const { data: settings, error: settingsError } = await supabase
      .from('site_settings')
      .select('key, value')
      .in('key', [CONTENT_KEYS.routing, SITE_KEYS.contactEmail]);
    if (settingsError) throw settingsError;
    const map = new Map((settings ?? []).map((s) => [s.key as string, s.value]));
    const routing = parseContent('routing', map.get(CONTENT_KEYS.routing));
    const fallback = typeof map.get(SITE_KEYS.contactEmail) === 'string' ? [map.get(SITE_KEYS.contactEmail) as string] : [];
    const recipients = routing[topic].length ? routing[topic] : routing.general.length ? routing.general : fallback;

    let notified = false;
    const mode = mailMode();
    if (recipients.length && mode !== 'none' && (mode === 'smtp' || recipients.length === 1)) {
      try {
        await sendMail({
          to: recipients,
          replyTo: email,
          allowDirect: true,
          subject: `[pupen.org] Kontaktní formulář: ${TOPIC_LABELS[topic]}`,
          text: [
            `Téma: ${TOPIC_LABELS[topic]}`,
            `Jméno: ${name}`,
            `E-mail: ${email}`,
            `Jazyk: ${lang}`,
            '',
            message,
            '',
            '---',
            'Zpráva je uložená v Admin → Obsah & zprávy. Odpovědět lze přímo na tento e-mail.',
            'Osobní údaje se po 12 měsících automaticky mažou.',
          ].join('\n'),
        });
        notified = true;
      } catch (mailError) {
        console.error('[contact] Odeslání notifikace selhalo:', mailError instanceof Error ? mailError.message : mailError);
      }
    }

    await logSystemAction({ action: 'contact_message.received', targetType: 'contact_message', targetId: row.id, details: { topic, notified } });
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    console.error('[contact]', error instanceof Error ? error.message : error);
    return jsonError('server_error', 500);
  }
}
