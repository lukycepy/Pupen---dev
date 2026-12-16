/** Mailcow API vlastního serveru (COM-005/006). Bez MAILCOW_API_URL a MAILCOW_API_KEY je správa vypnutá. */
export const mailcowConfigured = () => !!process.env.MAILCOW_API_URL && !!process.env.MAILCOW_API_KEY;

export async function mailcow<T = unknown>(path: string, body?: unknown): Promise<T> {
  if (!mailcowConfigured()) throw new Error('mailcow_not_configured');
  const res = await fetch(`${process.env.MAILCOW_API_URL!.replace(/\/$/, '')}/api/v1/${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'X-API-Key': process.env.MAILCOW_API_KEY!, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`mailcow ${res.status}`);
  const data = (await res.json()) as unknown;
  // Zápisy vracejí pole zpráv; chyba nemá HTTP stav, jen type.
  if (body !== undefined && Array.isArray(data) && data.some((r) => (r as { type?: string }).type !== 'success')) throw new Error('mailcow_rejected');
  return data as T;
}
