/** AAL z (již ověřeného) Supabase access tokenu. Jen čtení claimu, bez ověřování podpisu. */
export function tokenAal(token: string | null | undefined): string | null {
  if (!token) return null;
  const part = String(token).split('.')[1];
  if (!part) return null;
  try {
    const json = JSON.parse(Buffer.from(part.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8')) as { aal?: unknown };
    return typeof json.aal === 'string' ? json.aal : null;
  } catch {
    return null;
  }
}
