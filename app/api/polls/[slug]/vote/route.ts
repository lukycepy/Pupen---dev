import { NextResponse } from 'next/server';
import { z } from 'zod';
import { jsonError } from '@/lib/auth';
import { getClientIp } from '@/lib/client-ip';
import { canSeeResults, POLL_DEVICE_COOKIE, POLLS_MODULE } from '@/lib/polls';
import { isPollsConfigured, newDeviceToken, pollTally, readPollBySlug, voterKey } from '@/lib/polls-server';
import { getModuleAccess, getReaderSupabase } from '@/lib/public-content';
import { rateLimit } from '@/lib/rate-limit';
import { getServerSupabase } from '@/lib/supabase-server';
import { POLL_HEADERS, currentVoterKey, toPublicPoll } from '../../shared';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ slug: string }> };

const bodySchema = z.object({ options: z.array(z.string().uuid()).min(1).max(20), website: z.string().max(0).optional() }).strict();

/**
 * Hlas v anketě (VOT-011). Režim `account`: jeden hlas na přihlášený účet. Režim `device`: cookie zařízení
 * (httpOnly, 1 rok) + limit na IP (5 hlasů / 10 min na anketu, 30 / h celkem). V DB je jen HMAC klíč hlasujícího,
 * který se s volbou nespojuje.
 */
export async function POST(req: Request, { params }: Params) {
  const { slug } = await params;
  if (!/^[a-z0-9-]{1,80}$/.test(slug)) return jsonError('not_found', 404);
  const client = await getReaderSupabase();
  const access = await getModuleAccess(POLLS_MODULE, client);
  if (access === 'login') return jsonError('unauthorized', 401);
  if (access !== 'ok' || !client) return jsonError('not_found', 404);
  if (!isPollsConfigured()) return jsonError('not_configured', 503);

  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return jsonError('invalid_input', 400);

  try {
    const poll = await readPollBySlug(client, slug);
    if (!poll || poll.status === 'draft') return jsonError('not_found', 404);

    const ip = getClientIp(req.headers) ?? 'unknown';
    if (!rateLimit(`poll-vote:${poll.id}:${ip}`, 5, 10 * 60_000).ok || !rateLimit(`poll-vote:${ip}`, 30, 60 * 60_000).ok) return jsonError('rate_limited', 429);

    let key = await currentVoterKey(req, poll);
    let newToken: string | null = null;
    if (!key) {
      if (poll.vote_mode === 'account') return jsonError('unauthorized', 401);
      newToken = newDeviceToken();
      key = voterKey(poll.id, 'device', newToken);
    }

    const { error } = await getServerSupabase().rpc('cast_poll_vote', { p_poll_id: poll.id, p_voter_key: key, p_option_ids: [...new Set(parsed.data.options)] });
    if (error) {
      const code = ['poll_closed', 'poll_already_voted', 'poll_invalid_choice', 'poll_not_found'].find((c) => error.message.includes(c));
      if (code === 'poll_already_voted') return jsonError('already_voted', 409);
      if (code === 'poll_closed') return jsonError('closed', 409);
      if (code === 'poll_invalid_choice') return jsonError('invalid_input', 400);
      if (code === 'poll_not_found') return jsonError('not_found', 404);
      throw error;
    }

    const res = NextResponse.json({ poll: await toPublicPollAfterVote(req, poll, newToken) }, { headers: POLL_HEADERS });
    if (newToken) {
      res.cookies.set(POLL_DEVICE_COOKIE, newToken, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: 365 * 86_400 });
    }
    return res;
  } catch (error) {
    console.error('[polls/vote]', error instanceof Error ? error.message : error);
    return jsonError('server_error', 500);
  }
}

/** Po hlasování už víme, že hlasující hlasoval (nová cookie ještě není v požadavku). */
async function toPublicPollAfterVote(req: Request, poll: Parameters<typeof toPublicPoll>[1], newToken: string | null) {
  const view = await toPublicPoll(req, poll);
  if (!newToken || view.hasVoted) return view;
  return { ...view, hasVoted: true, results: canSeeResults(poll, true) ? await pollTally(poll.id) : null };
}
