/**
 * Převod HTML e-mailu na čitelnou `text/plain` verzi (multipart/alternative).
 *
 * E-maily jen s HTML částí dostávají ve spamových filtrech body navíc (rspamd `MIME_HTML_ONLY`)
 * a klienti bez HTML zobrazí prázdnou zprávu. Převod je záměrně bez závislostí:
 * - vynechá <head>/<style>/<script>, skrytý preheader a podmíněné komentáře pro Outlook (VML tlačítka),
 * - odkazy převede na „text: URL“ (nebo jen URL, když je text shodný),
 * - řádky tabulky „popisek | hodnota“ (třída em-kv-label) převede na „Popisek: hodnota“,
 * - zachová odstavce, odrážky a oddělovače; dekóduje HTML entity.
 */

const NAMED_ENTITIES: Record<string, string> = {
  nbsp: ' ',
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  rarr: '→',
  larr: '←',
  bull: '•',
  middot: '·',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  copy: '©',
  zwnj: '',
  zwj: '',
};

export function decodeHtmlEntities(input: string) {
  return input.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, ent: string) => {
    if (ent[0] === '#') {
      const code = ent[1] === 'x' || ent[1] === 'X' ? parseInt(ent.slice(2), 16) : parseInt(ent.slice(1), 10);
      if (!Number.isFinite(code) || code === 847) return ''; // &#847; = výplň preheaderu
      try {
        return String.fromCodePoint(code);
      } catch {
        return '';
      }
    }
    const v = NAMED_ENTITIES[ent.toLowerCase()];
    return v === undefined ? m : v;
  });
}

function stripTags(s: string) {
  return s.replace(/<[^>]+>/g, '');
}

export function emailHtmlToText(html: string): string {
  let s = String(html || '');
  if (!s.trim()) return '';

  s = s.replace(/\r\n?/g, '\n');
  // Zalomení v obsahu s `white-space:pre*` (např. text zprávy) zachovat jako <br>, ostatní zalomení
  // ve zdrojovém HTML jsou nevýznamná (jinak by mezi řádky údajů vznikaly prázdné řádky).
  s = s.replace(/(<(div|td|p|span|pre)\b[^>]*white-space:\s*pre[^>]*>)([\s\S]*?)(<\/\2>)/gi, (_m, open: string, _tag: string, inner: string, close: string) =>
    `${open}${inner.replace(/\n/g, '<br>')}${close}`,
  );
  s = s.replace(/<pre\b[^>]*>([\s\S]*?)<\/pre>/gi, (_m, inner: string) => `<div>${inner.replace(/\n/g, '<br>')}</div>`);
  s = s.replace(/\n+/g, ' ');
  // Outlook podmíněné bloky (<!--[if mso]>…<![endif]-->) – obsah je duplikát tlačítka.
  s = s.replace(/<!--\[if mso\]>[\s\S]*?<!\[endif\]-->/gi, '');
  s = s.replace(/<!--[\s\S]*?-->/g, '');
  s = s.replace(/<head[\s\S]*?<\/head>/gi, '');
  s = s.replace(/<(style|script|title|noscript)[\s\S]*?<\/\1>/gi, '');
  // Skrytý preheader.
  s = s.replace(/<div[^>]*class="[^"]*em-preheader[^"]*"[^>]*>[\s\S]*?<\/div>/gi, '');
  s = s.replace(/<div[^>]*style="[^"]*display:\s*none[^"]*"[^>]*>[\s\S]*?<\/div>/gi, '');

  // Záložní „zkopírujte odkaz“ pod tlačítkem – v textu je odkaz už u tlačítka.
  s = s.replace(/<td[^>]*class="[^"]*em-fallback[^"]*"[^>]*>[\s\S]*?<\/td>/gi, '');
  // Řádky údajů (každý je samostatná tabulka) bez prázdných řádků mezi sebou.
  s = s.replace(/<\/tr>\s*<\/table>/gi, '</tr>');
  s = s.replace(/<\/table>/gi, '\n');

  // Popisek v tabulce „popisek | hodnota“.
  s = s.replace(/<td[^>]*class="[^"]*em-kv-label[^"]*"[^>]*>([\s\S]*?)<\/td>/gi, (_m, inner: string) => `${stripTags(inner).trim()}: `);

  // Obrázky → alt text (logo vynecháme, je jen dekorativní).
  s = s.replace(/<img[^>]*>/gi, (tag) => {
    const alt = (tag.match(/\salt="([^"]*)"/i)?.[1] || '').trim();
    if (!alt || /^pupen$/i.test(alt)) return '';
    return `[${alt}]`;
  });

  // Odkazy.
  s = s.replace(/<a\b[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, (_m, href: string, inner: string) => {
    const url = decodeHtmlEntities(href).trim();
    const text = decodeHtmlEntities(stripTags(inner)).replace(/\s+/g, ' ').replace(/\s*→\s*$/, '').trim();
    if (!url || /^(#|javascript:)/i.test(url)) return text;
    // Odkaz jen s obrázkem (logo) → v textu vynechat.
    if (!text) return '';
    const bareUrl = url.replace(/^mailto:/i, '');
    const norm = (v: string) => v.replace(/^https?:\/\//i, '').replace(/\/+$/, '').toLowerCase();
    if (text === url || text === bareUrl || norm(text) === norm(bareUrl)) return bareUrl;
    return `${text}: ${bareUrl}`;
  });

  s = s.replace(/<br\s*\/?>/gi, '\n');
  s = s.replace(/<hr[^>]*>/gi, '\n----------------------------------------\n');
  s = s.replace(/<li[^>]*>/gi, '\n• ');
  s = s.replace(/<h[1-6][^>]*>/gi, '\n\n');
  s = s.replace(/<\/h[1-6]>/gi, '\n\n');
  s = s.replace(/<\/(p|div|tr|ul|ol|li|blockquote|section|center)>/gi, '\n');
  s = s.replace(/<(p|blockquote)[^>]*>/gi, '\n');
  s = s.replace(/<\/td>/gi, ' ');
  s = stripTags(s);
  s = decodeHtmlEntities(s);

  const lines = s
    .split('\n')
    .map((l) => l.replace(/[ \t ]+/g, ' ').trim());
  const out: string[] = [];
  for (const l of lines) {
    if (!l && (!out.length || out[out.length - 1] === '')) continue;
    out.push(l);
  }
  while (out.length && out[out.length - 1] === '') out.pop();
  return out.join('\n').trim() + '\n';
}

/** Vrátí `text`, pokud je neprázdný; jinak ho vygeneruje z HTML. */
export function ensurePlainText(text: string | null | undefined, html: string | null | undefined) {
  const t = String(text || '').trim();
  if (t) return String(text);
  return emailHtmlToText(String(html || ''));
}
