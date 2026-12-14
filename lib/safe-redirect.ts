/**
 * Bezpečný cíl přesměrování po přihlášení / z auth callbacku: jen relativní cesta na stejném webu.
 * Odmítne absolutní URL, `//host`, `/\host` a podobné triky (open redirect).
 */
export function safeNextPath(raw: string | null | undefined, fallback: string): string {
  if (!raw) return fallback;
  const value = raw.trim();
  if (!value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return fallback;
  try {
    const base = 'http://pupen.invalid';
    const url = new URL(value, base);
    if (url.origin !== base) return fallback;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return fallback;
  }
}
