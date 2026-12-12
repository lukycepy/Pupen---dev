import sanitizeHtml from 'sanitize-html';

/** Parametry, které z odkazů v archivu odstraníme (UTM, e-mail příjemce, varianta). */
const TRACKING_PARAMS = /^(utm_[a-z]+|e|email|v|variant|n|nid|mc_[a-z]+|fbclid|gclid)$/i;

function cleanUrl(raw: string): string | null {
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:' && u.protocol !== 'http:' && u.protocol !== 'mailto:') return null;
    // Odkazy přes trackovací přesměrování rozbalíme na cíl.
    if (/\/api\/newsletter\/track/.test(u.pathname)) {
      const target = u.searchParams.get('url') || u.searchParams.get('u');
      return target ? cleanUrl(target) : null;
    }
    for (const k of Array.from(u.searchParams.keys())) if (TRACKING_PARAMS.test(k)) u.searchParams.delete(k);
    return u.toString();
  } catch {
    return null;
  }
}

/**
 * Čistý veřejný náhled vydání: povolené jen bezpečné tagy, bez skriptů/stylů/iframe,
 * bez trackovacích pixelů (1×1 / track URL) a bez osobních parametrů v odkazech.
 */
export function sanitizeArchiveHtml(html: string) {
  return sanitizeHtml(String(html || ''), {
    allowedTags: ['p', 'br', 'b', 'strong', 'i', 'em', 'u', 'a', 'ul', 'ol', 'li', 'h1', 'h2', 'h3', 'h4', 'blockquote', 'img', 'hr', 'table', 'thead', 'tbody', 'tr', 'td', 'th', 'span', 'div'],
    allowedAttributes: { a: ['href', 'title', 'rel', 'target'], img: ['src', 'alt', 'width', 'height'], td: ['colspan', 'rowspan'], th: ['colspan', 'rowspan'] },
    allowedSchemes: ['https', 'http', 'mailto'],
    allowedSchemesByTag: { img: ['https'] },
    transformTags: {
      a: (tagName, attribs) => {
        const href = attribs.href ? cleanUrl(attribs.href) : null;
        const out: Record<string, string> = href ? { href, title: attribs.title || '', rel: 'noopener noreferrer', target: '_blank' } : {};
        return { tagName, attribs: out };
      },
    },
    exclusiveFilter: (frame) => {
      if (frame.tag !== 'img') return false;
      const src = String(frame.attribs.src || '');
      const w = Number(frame.attribs.width);
      const h = Number(frame.attribs.height);
      return /\/api\/newsletter\/track|open=1|pixel|beacon/i.test(src) || (w > 0 && w <= 2) || (h > 0 && h <= 2);
    },
  });
}

export type ArchiveIssue = { id: string; subject: string; sent_at: string };
