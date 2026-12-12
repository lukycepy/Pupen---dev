import { NextResponse } from 'next/server';
import { getPublishedEvent } from '@/lib/events/live';
import { cleanQuestion, ipHash, isQuestionsEnabled, isVoterId, listPublicQuestions, listVotedIds, pickProjectorQuestion, toggleVote } from '@/lib/events/questions';
import { getClientIp, rateLimit } from '@/lib/rate-limit';
import { isUuid, routeError } from '@/lib/http/route-error';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'no-store' };

/** GET ?event=<uuid>&voter=<id> → schválené dotazy (podle hlasů), dotaz na plátno a moje hlasy. */
export async function GET(req: Request) {
  try {
    const sp = new URL(req.url).searchParams;
    const eventId = sp.get('event') || '';
    if (!isUuid(eventId)) return NextResponse.json({ error: 'INVALID_INPUT' }, { status: 400 });
    const rl = await rateLimit({ bucket: 'event_questions_get', key: getClientIp(req) || 'unknown', windowMs: 60_000, max: 120 });
    if (!rl.ok) return NextResponse.json({ error: 'TOO_MANY' }, { status: 429 });
    if (!(await getPublishedEvent(eventId))) return NextResponse.json({ error: 'NOT_FOUND' }, { status: 404 });
    const enabled = await isQuestionsEnabled(eventId);
    const questions = enabled ? await listPublicQuestions(eventId) : [];
    const voter = sp.get('voter');
    const voted = isVoterId(voter) ? await listVotedIds(eventId, voter, questions.map((q) => q.id)) : [];
    return NextResponse.json({ ok: true, enabled, questions, projector: pickProjectorQuestion(questions), voted }, { headers: NO_STORE });
  } catch (e) {
    return routeError(e);
  }
}

/** POST { event, action: 'ask', text, name? } | { event, action: 'vote', question, voter } */
export async function POST(req: Request) {
  try {
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const eventId = isUuid(b.event) ? b.event : null;
    if (!eventId) return NextResponse.json({ error: 'INVALID_INPUT' }, { status: 400 });
    const ip = getClientIp(req) || 'unknown';
    if (!(await getPublishedEvent(eventId))) return NextResponse.json({ error: 'NOT_FOUND' }, { status: 404 });
    if (!(await isQuestionsEnabled(eventId))) return NextResponse.json({ error: 'QUESTIONS_DISABLED' }, { status: 409 });

    if (b.action === 'ask') {
      const rl = await rateLimit({ bucket: 'event_questions_ask', key: `${ip}:${eventId}`, windowMs: 10 * 60_000, max: 5 });
      if (!rl.ok) return NextResponse.json({ error: 'TOO_MANY' }, { status: 429 });
      const text = cleanQuestion(b.text);
      if (!text) return NextResponse.json({ error: 'INVALID_INPUT' }, { status: 400 });
      const name = String(b.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 60) || null;
      const r = await getServerSupabase().from('event_questions').insert({ event_id: eventId, question_text: text, author_name: name, ip_hash: ipHash(ip) });
      if (r.error) throw r.error;
      return NextResponse.json({ ok: true, status: 'pending' }, { headers: NO_STORE });
    }
    if (b.action === 'vote') {
      const rl = await rateLimit({ bucket: 'event_questions_vote', key: ip, windowMs: 60_000, max: 60 });
      if (!rl.ok) return NextResponse.json({ error: 'TOO_MANY' }, { status: 429 });
      if (!isUuid(b.question) || !isVoterId(b.voter)) return NextResponse.json({ error: 'INVALID_INPUT' }, { status: 400 });
      const voted = await toggleVote(eventId, b.question, b.voter);
      return NextResponse.json({ ok: true, voted }, { headers: NO_STORE });
    }
    return NextResponse.json({ error: 'INVALID_ACTION' }, { status: 400 });
  } catch (e) {
    return routeError(e);
  }
}
