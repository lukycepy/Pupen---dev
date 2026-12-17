import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { readJson, uuidSchema } from '@/lib/admin-content-server';
import { CURATED_KINDS, parsePhoneCsv, parseQuiz } from '@/lib/board';
import { BOARD_KEY, commentsEnabled, roomCode } from '@/lib/board-server';
import { CZU_KEY, czuImportEnabled, syncCzuContacts } from '@/lib/czu-contacts-server';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    await requireModulePermission(req, 'board', 'view');
    const db = getServerSupabase();
    const [items, comments, rooms, questions, quizzes, phones, support, events] = await Promise.all([
      db.from('board_items').select('*').order('created_at', { ascending: false }).limit(300),
      db.from('content_comments').select('*').order('created_at', { ascending: false }).limit(100),
      db.from('qa_rooms').select('*').order('created_at', { ascending: false }).limit(30),
      db.from('qa_questions').select('*').order('created_at', { ascending: false }).limit(300),
      db.from('quiz_games').select('id, code, title, questions, current, revealed').order('created_at', { ascending: false }).limit(30),
      db.from('phone_contacts').select('id', { count: 'exact', head: true }),
      db.from('board_support').select('item_id, user_id').limit(5000),
      db.from('events').select('id, title_cs').is('deleted_at', null).order('starts_at', { ascending: false }).limit(50),
    ]);
    for (const r of [items, comments, rooms, questions, quizzes, phones, support]) if (r.error) throw r.error;
    const ids = [...new Set([...(items.data ?? []).map((i) => i.author_id), ...(comments.data ?? []).map((c) => c.user_id), ...(support.data ?? []).map((s) => s.user_id)].filter(Boolean))];
    const people = ids.length ? ((await db.from('profiles').select('id, full_name, username').in('id', ids.slice(0, 500))).data ?? []) : [];
    const names = Object.fromEntries(people.map((p) => [p.id, p.full_name || p.username || '']));
    const czuChanges = (await db.from('czu_contact_changes').select('*').order('created_at', { ascending: false }).limit(5)).data ?? [];
    const czuPages = (await db.from('czu_contact_pages').select('letter', { count: 'exact', head: true }).neq('letter', '_')).count ?? 0;
    return NextResponse.json(
      { czu: { enabled: await czuImportEnabled(), pages: czuPages, changes: czuChanges }, comments_enabled: await commentsEnabled(), items: items.data, comments: comments.data, rooms: rooms.data, questions: questions.data, quizzes: quizzes.data, phoneCount: phones.count ?? 0, events: events.data ?? [], support: support.data, names },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    return authErrorResponse(error, 'admin/board');
  }
}

const title = z.string().trim().min(1).max(160);
const schema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('config'), comments: z.boolean() }),
  z.object({ action: z.literal('curated'), kind: z.enum(CURATED_KINDS), title: title.min(3), body: z.string().trim().max(4000), url: z.string().trim().max(500).regex(/^(https:\/\/\S+)?$/) }),
  z.object({ action: z.literal('status'), id: uuidSchema, status: z.enum(['published', 'rejected', 'closed']) }),
  z.object({ action: z.literal('delete'), table: z.enum(['board_items', 'content_comments', 'qa_rooms', 'quiz_games']), id: uuidSchema }),
  z.object({ action: z.literal('room'), title, kind: z.enum(['qa', 'songs']).default('qa'), event_id: uuidSchema.nullish() }),
  z.object({ action: z.literal('room_open'), id: uuidSchema, open: z.boolean() }),
  z.object({ action: z.literal('question'), id: uuidSchema, status: z.enum(['approved', 'answered', 'rejected']) }),
  z.object({ action: z.literal('quiz'), title, text: z.string().max(30000) }),
  z.object({ action: z.literal('quiz_step'), id: uuidSchema, step: z.enum(['reveal', 'next', 'reset']) }),
  z.object({ action: z.literal('czu_config'), enabled: z.boolean() }),
  z.object({ action: z.literal('czu_sync') }),
  z.object({ action: z.literal('phones'), csv: z.string().max(1_500_000) }),
]);

export async function POST(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'board', 'edit');
    const parsed = schema.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid', 400);
    const b = parsed.data;
    const db = getServerSupabase();
    const run = async (p: PromiseLike<{ error: unknown }>) => {
      const { error } = await p;
      if (error) throw error;
    };

    if (b.action === 'config') await run(db.from('site_settings').upsert({ key: BOARD_KEY, value: { comments: b.comments }, is_public: false }, { onConflict: 'key' }));
    else if (b.action === 'curated') await run(db.from('board_items').insert({ kind: b.kind, title: b.title, body: b.body, url: b.url, status: 'published' }));
    else if (b.action === 'status') await run(db.from('board_items').update({ status: b.status }).eq('id', b.id));
    else if (b.action === 'delete') await run(db.from(b.table).delete().eq('id', b.id));
    else if (b.action === 'room') await run(db.from('qa_rooms').insert({ title: b.title, code: roomCode(), kind: b.kind, event_id: b.event_id ?? null }));
    else if (b.action === 'room_open') await run(db.from('qa_rooms').update({ open: b.open }).eq('id', b.id));
    else if (b.action === 'question') await run(db.from('qa_questions').update({ status: b.status }).eq('id', b.id));
    else if (b.action === 'quiz') {
      const questions = parseQuiz(b.text);
      if (!questions) return jsonError('invalid', 400);
      await run(db.from('quiz_games').insert({ title: b.title, questions, code: roomCode() }));
    } else if (b.action === 'quiz_step') {
      const { data } = await db.from('quiz_games').select('current, revealed, questions').eq('id', b.id).maybeSingle();
      if (!data) return jsonError('not_found', 404);
      const total = (data.questions as unknown[]).length;
      if (b.step === 'reset') {
        await run(db.from('quiz_players').delete().eq('game_id', b.id));
        await run(db.from('quiz_games').update({ current: -1, revealed: false }).eq('id', b.id));
      } else if (b.step === 'reveal') await run(db.from('quiz_games').update({ revealed: true }).eq('id', b.id).gte('current', 0));
      else await run(db.from('quiz_games').update({ current: Math.min(data.current + 1, total), revealed: false }).eq('id', b.id));
    } else if (b.action === 'czu_config') await run(db.from('site_settings').upsert({ key: CZU_KEY, value: { enabled: b.enabled }, is_public: false }, { onConflict: 'key' }));
    else if (b.action === 'czu_sync') {
      const result = await syncCzuContacts();
      await logAdminAction(ctx, { action: 'board.czu_sync', targetType: 'board', details: result });
      return NextResponse.json({ ok: true, result }, { headers: NO_STORE_HEADERS });
    } else {
      const contacts = parsePhoneCsv(b.csv);
      if (!contacts) return jsonError('invalid', 400);
      // Import nahrazuje celý ručně nahraný seznam (kontakty z ČZU zůstávají): nejdřív se vloží nové řádky, staré se smažou až po úspěchu.
      const old = ((await db.from('phone_contacts').select('id').eq('source', 'csv').limit(10000)).data ?? []).map((r) => r.id as string);
      for (let i = 0; i < contacts.length; i += 500) await run(db.from('phone_contacts').insert(contacts.slice(i, i + 500)));
      for (let i = 0; i < old.length; i += 200) await run(db.from('phone_contacts').delete().in('id', old.slice(i, i + 200)));
    }
    await logAdminAction(ctx, { action: `board.${b.action}`, targetType: 'board', details: 'table' in b ? { table: b.table } : {} });
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/board');
  }
}
