/** Newsletter & PR: sdílené typy a vykreslení zprávy (bez 'use client'). */
export const SEGMENTS = ['members', 'freshmen', 'fappz', 'alumni', 'partners'] as const;
export const BLOCK_TYPES = ['heading', 'text', 'button', 'image', 'divider'] as const;
export const POST_STAGES = ['brief', 'design', 'copy', 'approval', 'published'] as const;
export const CHANNELS = ['instagram', 'facebook', 'linkedin', 'web', 'board'] as const;

export type Block = { type: (typeof BLOCK_TYPES)[number]; text: string; url: string };

export const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const safeUrl = (u: string) => /^https?:\/\//i.test(u);

/** Odkazy zprávy v pořadí; měření prokliků přesměrovává jen na ně (žádné otevřené přesměrování). */
export const blockLinks = (blocks: Block[]) => [...new Set(blocks.filter((b) => b.type === 'button' && safeUrl(b.url)).map((b) => b.url))];

export function renderText(blocks: Block[]): string {
  return blocks.map((b) => (b.type === 'divider' ? '---' : b.type === 'button' ? `${b.text}: ${b.url}` : b.type === 'image' ? b.text : b.text)).join('\n\n');
}

export function renderHtml(blocks: Block[], opts: { link?: (url: string) => string; footer?: string; footerUrl?: string; footerLabel?: string; pixel?: string } = {}): string {
  const body = blocks
    .map((b) => {
      if (b.type === 'heading') return `<h2 style="margin:24px 0 8px;font-size:20px">${escapeHtml(b.text)}</h2>`;
      if (b.type === 'text') return `<p style="margin:0 0 12px;line-height:1.6">${escapeHtml(b.text).replace(/\n/g, '<br>')}</p>`;
      if (b.type === 'divider') return '<hr style="border:0;border-top:2px solid #000;margin:20px 0">';
      if (!safeUrl(b.url)) return '';
      if (b.type === 'image') return `<img src="${escapeHtml(b.url)}" alt="${escapeHtml(b.text)}" style="max-width:100%;border-radius:12px;margin:0 0 12px">`;
      return `<p style="margin:16px 0"><a href="${escapeHtml(opts.link ? opts.link(b.url) : b.url)}" style="background:#16a34a;color:#fff;padding:12px 22px;border-radius:12px;font-weight:bold;text-decoration:none;display:inline-block">${escapeHtml(b.text || b.url)}</a></p>`;
    })
    .join('');
  const footer = opts.footerUrl ? `<p style="font-size:12px;color:#555;border-top:1px solid #ccc;padding-top:12px">${escapeHtml(opts.footer ?? '')} <a href="${escapeHtml(opts.footerUrl)}">${escapeHtml(opts.footerLabel ?? '')}</a></p>` : '';
  const pixel = opts.pixel ? `<img src="${escapeHtml(opts.pixel)}" width="1" height="1" alt="">` : '';
  return `<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;color:#000">${body}${footer}${pixel}</div>`;
}

/** UTM odkaz pro měření zdroje návštěv (COM-019). Neplatná adresa = prázdný řetězec. */
export function utmUrl(url: string, source: string, medium: string, campaign: string): string {
  try {
    const u = new URL(url);
    for (const [k, v] of [['utm_source', source], ['utm_medium', medium], ['utm_campaign', campaign]]) if (v) u.searchParams.set(k, v);
    return u.toString();
  } catch {
    return '';
  }
}

/** Vítěz A/B testu podle podílu otevření; při shodě A (COM-012). */
export function abWinner(sends: { variant: string; opened_at: string | null }[]): 'a' | 'b' {
  const rate = (v: string) => {
    const list = sends.filter((s) => s.variant === v);
    return list.length ? list.filter((s) => s.opened_at).length / list.length : 0;
  };
  return rate('b') > rate('a') ? 'b' : 'a';
}

/** Oficiální název spolku (přesný tvar, bez mezery v „z.s.“). */
export const OFFICIAL_NAME = 'Studentský spolek Pupen, z.s.';
export const SIGNATURE_ADDRESS = 'Kamýcká 129, 165 00 Praha - Suchdol';
/** Adresa veřejně dostupných obrázků podpisu; přepsatelná přes NEXT_PUBLIC_SITE_URL (např. sandbox), jinak produkce. */
const SIGNATURE_BASE = (process.env.NEXT_PUBLIC_SITE_URL || 'https://www.pupen.org').replace(/\/+$/, '');

/** Hodnota pro `tel:`: bez mezer, pomlček, teček a závorek, případné úvodní + zůstane. Prázdné = null. */
export function telHref(phone: string): string | null {
  const compact = phone.replace(/[\s().-]/g, '');
  const digits = compact.replace(/\D/g, '');
  if (!digits) return null;
  if (compact.startsWith('00')) return `+${digits.slice(2)}`;
  return `${compact.startsWith('+') || compact.startsWith('(+') ? '+' : ''}${digits}`;
}
const SIGNATURE_YELLOW = '#d89b00';
const SIGNATURE_SOCIALS = [
  { key: 'facebook', label: 'Facebook', url: 'https://www.facebook.com/pupenfappz' },
  { key: 'instagram', label: 'Instagram', url: 'https://instagram.com/pupenfappz' },
  { key: 'threads', label: 'Threads', url: 'https://www.threads.net/@pupenfappz' },
] as const;

/**
 * Podpis pro e-mailového klienta (COM-023): dvousloupcový, vlevo logo a sítě, svislá linka, vpravo jméno, funkce,
 * název spolku, kontakty M / E / A, odkaz a tlačítko. Jen tabulky a inline styly, obrázky z absolutních adres (e-mailové klienty).
 */
export function signatureHtml(p: { name: string; role: string; email: string; phone: string }): string {
  const e = escapeHtml;
  const font = 'font-family:Arial,Helvetica,sans-serif';
  const socials = SIGNATURE_SOCIALS.map((s) => `<a href="${s.url}" style="text-decoration:none"><img src="${SIGNATURE_BASE}/img/social/${s.key}.png" width="20" height="20" alt="${s.label}" style="display:inline-block;width:20px;height:20px;border:0;margin-right:6px;vertical-align:middle"></a>`).join('');
  const line = (prefix: string, value: string) => `<tr><td style="${font};font-size:13px;color:#111;padding:1px 0"><strong>${prefix}</strong> ${value}</td></tr>`;
  return `<table cellpadding="0" cellspacing="0" style="${font};font-size:13px;color:#111;border-collapse:collapse"><tr>`
    + `<td valign="top" style="padding-right:16px"><img src="${SIGNATURE_BASE}/logo.png" width="84" alt="Pupen" style="display:block;border:0;margin-bottom:10px">${socials}</td>`
    + `<td style="border-left:1px solid #bdbdbd;width:1px;font-size:0">&nbsp;</td>`
    + `<td valign="top" style="padding-left:16px"><table cellpadding="0" cellspacing="0" style="border-collapse:collapse">`
    + `<tr><td style="${font};font-size:17px;font-weight:bold;color:#111">${e(p.name)}</td></tr>`
    + (p.role ? `<tr><td style="${font};font-size:12px;font-weight:bold;letter-spacing:1px;color:${SIGNATURE_YELLOW};padding-bottom:4px">${e(p.role.toLocaleUpperCase('cs-CZ'))}</td></tr>` : '')
    + `<tr><td style="${font};font-size:13px;font-weight:bold;color:#111;padding-bottom:4px">${e(OFFICIAL_NAME)}</td></tr>`
    + (telHref(p.phone) ? line('T:', `<a href="tel:${telHref(p.phone)}" style="color:#111;text-decoration:none">${e(p.phone.trim())}</a>`) : '')
    + line('E:', `<a href="mailto:${e(p.email)}" style="color:#111;text-decoration:none">${e(p.email)}</a>`)
    + line('A:', e(SIGNATURE_ADDRESS))
    + `<tr><td style="padding:3px 0 8px"><a href="${SIGNATURE_BASE}" style="${font};font-size:13px;font-weight:bold;color:${SIGNATURE_YELLOW};text-decoration:none">www.pupen.org</a></td></tr>`
    + `<tr><td><a href="${SIGNATURE_BASE}/" style="${font};display:inline-block;background:#f5b800;color:#111;font-size:12px;font-weight:bold;text-decoration:none;padding:8px 14px;border-radius:4px">PŘIDEJ SE K NÁM DO PUPENU! →</a></td></tr>`
    + `</table></td></tr></table>`;
}
