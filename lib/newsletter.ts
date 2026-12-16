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

/** Podpis pro e-mailového klienta (COM-023). */
export function signatureHtml(p: { name: string; role: string; email: string; phone: string }): string {
  return `<table style="font-family:Arial,sans-serif;font-size:13px;color:#000"><tr><td style="border-left:4px solid #16a34a;padding-left:12px"><strong style="font-size:15px">${escapeHtml(p.name)}</strong><br>${escapeHtml(p.role)}<br>Pupen, z. s.<br><a href="mailto:${escapeHtml(p.email)}">${escapeHtml(p.email)}</a>${p.phone ? `<br>${escapeHtml(p.phone)}` : ''}<br><a href="https://pupen.org">pupen.org</a></td></tr></table>`;
}
