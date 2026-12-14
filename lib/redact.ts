/**
 * Maskování citlivých hodnot před zápisem do audit logu (ADM-008).
 * Klíče obsahující heslo, token, secret, klíč apod. se nahradí '[redacted]', a to rekurzivně.
 */
const SENSITIVE_KEY = /(pass(word)?|pwd|token|secret|api[_-]?key|private[_-]?key|authorization|cookie|otp|code_verifier|refresh)/i;

export function redactSensitive(value: unknown, depth = 0): unknown {
  if (depth > 8) return '[truncated]';
  if (Array.isArray(value)) return value.map((item) => redactSensitive(item, depth + 1));
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, inner] of Object.entries(value as Record<string, unknown>)) {
      out[key] = SENSITIVE_KEY.test(key) ? '[redacted]' : redactSensitive(inner, depth + 1);
    }
    return out;
  }
  return value;
}
