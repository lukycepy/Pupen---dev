/** Integrace: sdílené typy a čisté funkce (bez 'use client'). */
export const WEBHOOK_EVENTS = ['event.published', 'event.cancelled', 'article.published'] as const;
export const WEBHOOK_KINDS = ['http', 'telegram', 'cloudflare'] as const;
export const API_SCOPES = ['public:read', 'stats:read'] as const;

export type IntegrationsConfig = { youtube_channel: string; czu_verification: boolean; public_api: boolean; meta_publish: boolean };
export const DEFAULT_INTEGRATIONS: IntegrationsConfig = { youtube_channel: '', czu_verification: false, public_api: false, meta_publish: false };

export const isCzuEmail = (email: string) => /^[^@\s]+@(studenti\.czu\.cz|([a-z0-9-]+\.)?czu\.cz)$/.test(email.toLowerCase());

/** Soukromé, lokální a rezervované adresy: na ně webhook nikdy neposílá (SSRF). */
export function isPrivateAddress(ip: string): boolean {
  const v4 = ip.startsWith('::ffff:') ? ip.slice(7) : ip;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(v4)) {
    const [a, b] = v4.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
  }
  return !/^[23][0-9a-f]{3}:/i.test(ip);
}

export type Video = { id: string; title: string; published: string };
export function parseYoutubeFeed(xml: string): Video[] {
  const decode = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
  return [...xml.matchAll(/<entry>[\s\S]*?<\/entry>/g)]
    .map(([e]) => ({ id: e.match(/<yt:videoId>([\w-]{6,20})<\/yt:videoId>/)?.[1] ?? '', title: decode(e.match(/<title>([^<]*)<\/title>/)?.[1] ?? ''), published: e.match(/<published>([^<]+)<\/published>/)?.[1] ?? '' }))
    .filter((v) => v.id)
    .slice(0, 12);
}

export type Rate = { code: string; amount: number; rate: number; country: string; currency: string };
/** Denní kurzovní lístek ČNB: „země|měna|množství|kód|kurz“. */
export function parseCnbRates(text: string): Rate[] {
  return text.split(/\r?\n/).slice(2).flatMap((line) => {
    const [country, currency, amount, code, rate] = line.split('|');
    const value = Number(rate?.replace(',', '.'));
    return code && value > 0 ? [{ country, currency, amount: Number(amount), code, rate: value }] : [];
  });
}
