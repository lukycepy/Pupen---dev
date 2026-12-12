/** Rozpoznání sandbox prostředí (env flagy nebo hostname obsahující „sandbox“). Bezpečné pro server i klienta. */
function flag(v: string | undefined) {
  const s = String(v || '').trim().toLowerCase();
  return s === '1' || s === 'true' || s === 'yes' || s === 'on';
}

export function isSandboxEnv(hostname?: string | null): boolean {
  if (flag(process.env.NEXT_PUBLIC_IS_SANDBOX) || flag(process.env.NEXT_PUBLIC_SANDBOX)) return true;
  if (typeof window === 'undefined' && flag(process.env.PUPEN_SANDBOX)) return true;
  const host = hostname ?? (typeof window !== 'undefined' ? window.location.hostname : '');
  return String(host || '').toLowerCase().includes('sandbox');
}
