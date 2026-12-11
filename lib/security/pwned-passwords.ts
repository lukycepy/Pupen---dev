import { createHash } from 'node:crypto';

/**
 * Kontrola uniklých hesel přes HIBP (k-anonymity): na server jde jen prvních 5 znaků SHA-1.
 * Fail-open: při timeoutu či chybě sítě vrací null (nevíme) a heslo se nezablokuje.
 * Vrací počet výskytů v únicích, 0 = nenalezeno.
 */
export async function pwnedPasswordCount(password: string, timeoutMs = 2500): Promise<number | null> {
  try {
    const sha1 = createHash('sha1').update(String(password), 'utf8').digest('hex').toUpperCase();
    const prefix = sha1.slice(0, 5);
    const suffix = sha1.slice(5);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(`https://api.pwnedpasswords.com/range/${prefix}`, {
        signal: ctrl.signal,
        headers: { 'Add-Padding': 'true' },
        cache: 'no-store',
      });
      if (!res.ok) return null;
      const text = await res.text();
      for (const line of text.split('\n')) {
        const [hash, count] = line.trim().split(':');
        if (hash === suffix) return Number(count) || 0;
      }
      return 0;
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return null;
  }
}

/** true = heslo je známé z úniků (počet výskytů > 0). */
export async function isPasswordCompromised(password: string) {
  const n = await pwnedPasswordCount(password);
  return n !== null && n > 0;
}
