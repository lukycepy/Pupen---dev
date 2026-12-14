import type { Dictionary } from '@/lib/dictionary-types';

type AuthDict = Dictionary['auth'];

/** Převod chyb Supabase Auth a našich API kódů na text ze slovníku. */
export function authErrorMessage(error: unknown, t: AuthDict): string {
  const e = (error ?? {}) as { code?: string; status?: number; message?: string; name?: string };
  const code = e.code || e.message || '';
  switch (code) {
    case 'invalid_credentials':
      return t.login.invalidCredentials;
    case 'email_not_confirmed':
      return t.login.emailNotConfirmed;
    case 'user_banned':
    case 'inactive':
      return t.login.inactive;
    case 'weak_password':
      return t.register.weakPassword;
    case 'same_password':
      return t.reset.samePassword;
    case 'method_disabled':
      return t.login.methodDisabled;
    case 'not_configured':
      return t.common.notConfigured;
    case 'over_request_rate_limit':
    case 'over_email_send_rate_limit':
    case 'rate_limited':
      return t.common.rateLimited;
    default:
      if (e.status === 429) return t.common.rateLimited;
      if (e.message === 'Missing Supabase env') return t.common.notConfigured;
      return t.common.genericError;
  }
}
