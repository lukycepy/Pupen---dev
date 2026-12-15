import { cookies } from 'next/headers';
import { requireUser } from '@/lib/auth';
import { canSeeResults, isPollOpen, POLL_DEVICE_COOKIE, type Poll, type PollOption, type PublicPoll } from '@/lib/polls';
import { hasVoted, pollTally, voterKey } from '@/lib/polls-server';

export const POLL_HEADERS = { 'Cache-Control': 'private, no-store, max-age=0' };

/** Klíč hlasujícího pro danou anketu (HMAC), nebo null, když ho zatím nejde určit (nepřihlášený / bez cookie). */
export async function currentVoterKey(req: Request, poll: Pick<Poll, 'id' | 'vote_mode'>): Promise<string | null> {
  if (poll.vote_mode === 'account') {
    try {
      const ctx = await requireUser(req);
      return voterKey(poll.id, 'account', ctx.user.id);
    } catch {
      return null;
    }
  }
  const token = (await cookies()).get(POLL_DEVICE_COOKIE)?.value;
  return token && /^[0-9a-f]{64}$/.test(token) ? voterKey(poll.id, 'device', token) : null;
}

export async function toPublicPoll(req: Request, poll: Poll & { options: PollOption[] }): Promise<PublicPoll> {
  const key = await currentVoterKey(req, poll);
  const voted = key ? await hasVoted(poll.id, key) : false;
  const results = canSeeResults(poll, voted) ? await pollTally(poll.id) : null;
  return { ...poll, open: isPollOpen(poll), hasVoted: voted, results };
}
