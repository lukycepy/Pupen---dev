import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getClientIp } from '@/lib/client-ip';
import { getModuleAccess, getReaderSupabase } from '@/lib/public-content';
import { rateLimit } from '@/lib/rate-limit';
import { getServerSupabase } from '@/lib/supabase-server';
import { hashCode, isTrustboxConfigured } from '@/lib/trustbox-crypto';
import { anonymousKey } from '@/lib/trustbox-server';
import { CODE_RE, normalizeCode, TRUSTBOX_MODULE } from '@/lib/trustbox';

/** Odpovědi bez cache a bez indexace; nic z požadavku se neloguje (anonymita, ADM-003). */
export const TB_HEADERS = { 'Cache-Control': 'private, no-store, max-age=0', 'X-Robots-Tag': 'noindex', 'Referrer-Policy': 'no-referrer' };

export function tbError(code: string, status: number) {
  return NextResponse.json({ error: code }, { status, headers: TB_HEADERS });
}

/** Modul musí být pro návštěvníka viditelný a šifrovací klíč nastavený. */
export async function trustboxGate(): Promise<NextResponse | null> {
  const access = await getModuleAccess(TRUSTBOX_MODULE, await getReaderSupabase());
  if (access === 'login') return tbError('unauthorized', 401);
  if (access !== 'ok') return tbError('not_found', 404);
  if (!isTrustboxConfigured()) return tbError('not_configured', 503);
  return null;
}

export function limit(req: Request, bucket: string, max: number, windowMs: number): boolean {
  return rateLimit(`trustbox:${bucket}:${anonymousKey(getClientIp(req.headers))}`, max, windowMs).ok;
}

export const codeSchema = z
  .string()
  .max(40)
  .transform(normalizeCode)
  .refine((c) => CODE_RE.test(c));

export type ReportRow = { id: string; status: string; label: string; category: string; created_at: string };

/** Podnět podle kódu (porovnání přes HMAC, kód se nikam neukládá). */
export async function reportByCode(code: string): Promise<ReportRow | null> {
  const { data, error } = await getServerSupabase().from('trustbox_reports').select('id, status, label, category, created_at').eq('code_hash', hashCode(code)).maybeSingle();
  if (error) throw error;
  return (data as ReportRow | null) ?? null;
}

export function logFailure(context: string, error: unknown) {
  // Jen typ chyby, nikdy obsah požadavku.
  console.error(`[trustbox/${context}]`, error instanceof Error ? error.message : 'error');
}
