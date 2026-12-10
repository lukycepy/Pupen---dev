import { NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { mapVoteError } from '@/lib/voting/votes';

export function votingErrorResponse(error: unknown) {
  const mapped = mapVoteError(error);
  if (mapped) return NextResponse.json({ error: mapped.code }, { status: mapped.status });
  const message = error instanceof Error ? error.message : String((error as { message?: unknown })?.message || 'Error');
  const status = message === 'Unauthorized' ? 401 : message === 'Forbidden' ? 403 : 500;
  return NextResponse.json({ error: message }, { status });
}

/** Člen musí být v snapshotu oprávněných voličů daného hlasování. */
export async function assertEligible(supabase: SupabaseClient, voteId: string, userId: string) {
  const res = await supabase.from('formal_vote_eligible').select('user_id').eq('vote_id', voteId).eq('user_id', userId).maybeSingle();
  if (res.error) throw res.error;
  if (!res.data) throw new Error('VOTE_NOT_ELIGIBLE');
}
