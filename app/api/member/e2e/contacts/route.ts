import { NextResponse } from 'next/server';
import { e2eContext, e2eError, listActiveMembers } from '@/lib/e2e/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET – aktivní členové pro chat (jméno, zda mají klíč, čas poslední vlastní konverzace). Bez e-mailů. */
export async function GET(req: Request) {
  const ctx = await e2eContext(req);
  if (ctx instanceof Response) return ctx;
  try {
    const members = (await listActiveMembers()).filter((m) => m.id !== ctx.userId);
    const keys = await ctx.rls.from('user_e2e_keys').select('user_id, fingerprint').in('user_id', members.map((m) => m.id).slice(0, 1000));
    const fp = new Map(((keys.data || []) as Array<{ user_id: string; fingerprint: string }>).map((k) => [k.user_id, k.fingerprint]));
    const recent = await ctx.rls
      .from('e2e_chat_messages')
      .select('sender_id, recipient_id, created_at')
      .or(`sender_id.eq.${ctx.userId},recipient_id.eq.${ctx.userId}`)
      .order('created_at', { ascending: false })
      .limit(500);
    const last = new Map<string, string>();
    for (const r of (recent.data || []) as Array<{ sender_id: string; recipient_id: string; created_at: string }>) {
      const peer = r.sender_id === ctx.userId ? r.recipient_id : r.sender_id;
      if (!last.has(peer)) last.set(peer, r.created_at);
    }
    const contacts = members
      .map((m) => ({ id: m.id, name: m.name, fingerprint: fp.get(m.id) || null, lastMessageAt: last.get(m.id) || null }))
      .sort((a, b) => (b.lastMessageAt || '').localeCompare(a.lastMessageAt || '') || a.name.localeCompare(b.name, 'cs'));
    return NextResponse.json({ ok: true, contacts }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    return e2eError(e);
  }
}
