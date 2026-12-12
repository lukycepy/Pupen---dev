import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { getBearerToken, requireMember } from '@/lib/server-auth';
import { getRlsSupabase } from '@/lib/supabase-rls';
import { getServerSupabase } from '@/lib/supabase-server';
import { moduleApiGuard } from '@/lib/site/modules-server';
import { canonicalJwk, type PublicJwk } from './shared';

/**
 * Serverová vrstva E2E chatu. Zprávy a klíče se čtou i zapisují přes RLS klienta uživatele
 * (sender_id / recipient_id = auth.uid()); server pracuje jen s ciphertextem.
 */
export type E2eContext = { userId: string; rls: ReturnType<typeof getRlsSupabase> };

export async function e2eContext(req: Request): Promise<E2eContext | Response> {
  const blocked = await moduleApiGuard(req, 'e2e_chat');
  if (blocked) return blocked;
  try {
    const { user } = await requireMember(req);
    return { userId: user.id, rls: getRlsSupabase(getBearerToken(req) as string) };
  } catch (e) {
    const m = e instanceof Error ? e.message : '';
    return NextResponse.json({ ok: false, error: m === 'Forbidden' ? 'Forbidden' : 'Unauthorized' }, { status: m === 'Forbidden' ? 403 : 401 });
  }
}

export function serverFingerprint(jwk: PublicJwk) {
  return crypto.createHash('sha256').update(canonicalJwk(jwk)).digest('hex').toUpperCase();
}

export const isUuid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v);

export function e2eError(e: unknown) {
  console.error('[e2e]', e instanceof Error ? e.message : e);
  return NextResponse.json({ ok: false, error: 'E2E_ERROR' }, { status: 500 });
}

/** Aktivní členové (is_member a nevypršelé členství) – jen ID a zobrazované jméno. */
export async function listActiveMembers(): Promise<Array<{ id: string; name: string }>> {
  const now = new Date().toISOString();
  const res = await getServerSupabase()
    .from('profiles')
    .select('id, first_name, last_name')
    .eq('is_member', true)
    .or(`member_expires_at.is.null,member_expires_at.gt.${now}`)
    .order('last_name', { ascending: true })
    .limit(1000);
  if (res.error) return [];
  return (res.data || []).map((p: any) => ({ id: String(p.id), name: `${p.first_name || ''} ${p.last_name || ''}`.trim() || 'Člen' }));
}

export async function isActiveMember(userId: string) {
  const res = await getServerSupabase().from('profiles').select('is_member, member_expires_at').eq('id', userId).maybeSingle();
  const p = res.data as { is_member?: boolean; member_expires_at?: string | null } | null;
  return !!p?.is_member && (!p.member_expires_at || new Date(p.member_expires_at).getTime() > Date.now());
}
