import { NextResponse } from 'next/server';
import { jsonError } from '@/lib/auth';
import { POLLS_MODULE } from '@/lib/polls';
import { isPollsConfigured, readPollBySlug } from '@/lib/polls-server';
import { getModuleAccess, getReaderSupabase } from '@/lib/public-content';
import { POLL_HEADERS, toPublicPoll } from '../shared';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ slug: string }> };

/** Detail ankety s možnostmi; výsledky jen podle nastavení `results_visibility`. */
export async function GET(req: Request, { params }: Params) {
  const { slug } = await params;
  if (!/^[a-z0-9-]{1,80}$/.test(slug)) return jsonError('not_found', 404);
  const client = await getReaderSupabase();
  const access = await getModuleAccess(POLLS_MODULE, client);
  if (access === 'login') return jsonError('unauthorized', 401);
  if (access !== 'ok' || !client) return jsonError('not_found', 404);
  if (!isPollsConfigured()) return jsonError('not_configured', 503);
  try {
    const poll = await readPollBySlug(client, slug);
    if (!poll || poll.status === 'draft') return jsonError('not_found', 404);
    return NextResponse.json({ poll: await toPublicPoll(req, poll) }, { headers: POLL_HEADERS });
  } catch (error) {
    console.error('[polls/[slug]]', error instanceof Error ? error.message : error);
    return jsonError('server_error', 500);
  }
}
