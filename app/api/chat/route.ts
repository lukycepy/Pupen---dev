import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, requireUser, type AuthContext } from '@/lib/auth';
import { readJson, uuidSchema } from '@/lib/admin-content-server';
import type { SiteModule } from '@/lib/content';
import { getModuleAccess } from '@/lib/public-content';
import { rateLimit } from '@/lib/rate-limit';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ok = (body: unknown) => NextResponse.json(body, { headers: NO_STORE_HEADERS });
const db = () => getServerSupabase();

/** Jen aktivní člen při viditelném modulu; správce nemá žádnou zvláštní cestu dovnitř. */
async function member(ctx: AuthContext): Promise<boolean> {
  if ((await getModuleAccess('chat' as SiteModule)) !== 'ok') return false;
  const { data } = await db().from('profiles').select('is_member, is_active').eq('id', ctx.user.id).maybeSingle();
  return !!data?.is_member && !!data.is_active;
}
const inRoom = async (room: string, user: string) => !!(await db().from('chat_members').select('room_id').eq('room_id', room).eq('user_id', user).maybeSingle()).data;

async function people() {
  const keys = (await db().from('chat_keys').select('user_id, public_key').limit(2000)).data ?? [];
  if (!keys.length) return [];
  const profiles = (await db().from('profiles').select('id, full_name, username').in('id', keys.map((k) => k.user_id)).eq('is_member', true).eq('is_active', true)).data ?? [];
  return keys.flatMap((k) => {
    const p = profiles.find((x) => x.id === k.user_id);
    return p ? [{ id: k.user_id as string, name: (p.full_name || p.username || '?') as string, publicKey: k.public_key as string }] : [];
  });
}

export async function GET(req: Request) {
  try {
    const ctx = await requireUser(req);
    if (!(await member(ctx))) return jsonError('not_found', 404);
    const url = new URL(req.url);
    const room = url.searchParams.get('room');
    if (room) {
      if (!uuidSchema.safeParse(room).success || !(await inRoom(room, ctx.user.id))) return jsonError('not_found', 404);
      const after = Math.max(0, Number(url.searchParams.get('after')) || 0);
      // Poslední zprávy po daném id, vrácené od nejstarší.
      const { data, error } = await db().from('chat_messages').select('id, sender_id, iv, cipher, created_at').eq('room_id', room).gt('id', after).order('id', { ascending: false }).limit(200);
      if (error) throw error;
      return ok({ messages: (data ?? []).reverse() });
    }
    const mine = (await db().from('chat_members').select('room_id, wrapped_key, wrap_iv, wrapper_key, for_key').eq('user_id', ctx.user.id)).data ?? [];
    const ids = mine.map((m) => m.room_id);
    const [rooms, members, everyone, key] = await Promise.all([
      ids.length ? db().from('chat_rooms').select('id, name_iv, name_cipher').in('id', ids).order('created_at', { ascending: false }) : Promise.resolve({ data: [] as { id: string; name_iv: string; name_cipher: string }[] }),
      ids.length ? db().from('chat_members').select('room_id, user_id, for_key').in('room_id', ids) : Promise.resolve({ data: [] as { room_id: string; user_id: string; for_key: string }[] }),
      people(),
      db().from('chat_keys').select('public_key').eq('user_id', ctx.user.id).maybeSingle(),
    ]);
    return ok({
      me: ctx.user.id,
      publicKey: key.data?.public_key ?? null,
      people: everyone,
      rooms: (rooms.data ?? []).map((r) => {
        const m = mine.find((x) => x.room_id === r.id)!;
        return { id: r.id, nameIv: r.name_iv, nameCipher: r.name_cipher, wrapped: m.wrapped_key, wrapIv: m.wrap_iv, wrapperKey: m.wrapper_key, forKey: m.for_key, members: (members.data ?? []).filter((x) => x.room_id === r.id).map((x) => ({ id: x.user_id, forKey: x.for_key })) };
      }),
    });
  } catch (error) {
    return authErrorResponse(error, 'chat');
  }
}

const b64 = (max: number) => z.string().regex(/^[A-Za-z0-9+/]+=*$/).max(max);
const envelope = z.object({ user_id: uuidSchema, wrapped: b64(200), iv: b64(32) });
const schema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('key'), public_key: b64(200).min(80) }),
  z.object({ action: z.literal('create'), id: uuidSchema, name_iv: b64(32), name_cipher: b64(600), members: z.array(envelope).min(1).max(50) }),
  z.object({ action: z.literal('send'), room: uuidSchema, iv: b64(32), cipher: b64(12000) }),
  z.object({ action: z.literal('share'), room: uuidSchema, member: envelope }),
  z.object({ action: z.literal('leave'), room: uuidSchema }),
  z.object({ action: z.literal('delete'), message: z.number().int().positive() }),
]);

export async function POST(req: Request) {
  try {
    const ctx = await requireUser(req);
    if (!(await member(ctx))) return jsonError('not_found', 404);
    const parsed = schema.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid', 400);
    const b = parsed.data;
    const me = ctx.user.id;
    if (!rateLimit(`chat:${me}`, 120, 60_000).ok) return jsonError('rate_limited', 429);
    const run = async (p: PromiseLike<{ error: unknown }>) => {
      const { error } = await p;
      if (error) throw error;
    };

    if (b.action === 'key') await run(db().from('chat_keys').upsert({ user_id: me, public_key: b.public_key, updated_at: new Date().toISOString() }));
    else if (b.action === 'send') {
      if (!(await inRoom(b.room, me))) return jsonError('not_found', 404);
      await run(db().from('chat_messages').insert({ room_id: b.room, sender_id: me, iv: b.iv, cipher: b.cipher }));
    } else if (b.action === 'delete') await run(db().from('chat_messages').delete().eq('id', b.message).eq('sender_id', me));
    else if (b.action === 'leave') {
      await run(db().from('chat_members').delete().eq('room_id', b.room).eq('user_id', me));
      const left = (await db().from('chat_members').select('user_id', { count: 'exact', head: true }).eq('room_id', b.room)).count;
      if (left === 0) await run(db().from('chat_rooms').delete().eq('id', b.room));
    } else {
      // Zabalený klíč zapisuje server vždy s veřejnými klíči, které sám zná: kdo balil a pro koho.
      const envelopes = b.action === 'create' ? b.members : [b.member];
      const keys = (await db().from('chat_keys').select('user_id, public_key').in('user_id', [me, ...envelopes.map((e) => e.user_id)])).data ?? [];
      const keyOf = (id: string) => keys.find((k) => k.user_id === id)?.public_key as string | undefined;
      if (!keyOf(me) || envelopes.some((e) => !keyOf(e.user_id))) return jsonError('conflict', 409);
      const rows = (room: string) => envelopes.map((e) => ({ room_id: room, user_id: e.user_id, wrapped_key: e.wrapped, wrap_iv: e.iv, wrapper_key: keyOf(me)!, for_key: keyOf(e.user_id)! }));
      if (b.action === 'create') {
        if (!envelopes.some((e) => e.user_id === me)) return jsonError('invalid', 400);
        const { error } = await db().from('chat_rooms').insert({ id: b.id, name_iv: b.name_iv, name_cipher: b.name_cipher, created_by: me });
        if (error) return jsonError('conflict', 409);
        await run(db().from('chat_members').insert(rows(b.id)));
      } else {
        if (!(await inRoom(b.room, me))) return jsonError('not_found', 404);
        // Existující funkční záznam nejde přepsat; jen přidat člena nebo obnovit po změně jeho klíče.
        const current = (await db().from('chat_members').select('for_key').eq('room_id', b.room).eq('user_id', b.member.user_id).maybeSingle()).data;
        if (current && current.for_key === keyOf(b.member.user_id)) return jsonError('conflict', 409);
        await run(db().from('chat_members').upsert(rows(b.room)));
      }
    }
    return ok({ ok: true });
  } catch (error) {
    return authErrorResponse(error, 'chat');
  }
}
