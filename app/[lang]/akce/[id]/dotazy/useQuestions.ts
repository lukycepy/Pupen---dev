'use client';

import { useCallback, useEffect, useState } from 'react';

export type PublicQuestion = { id: string; question_text: string; author_name: string | null; upvotes: number; status: string; is_pinned: boolean; created_at: string };
type Payload = { enabled: boolean; questions: PublicQuestion[]; projector: PublicQuestion | null; voted: string[] };

const VOTER_KEY = 'pupen_q_voter_v1';

/** Anonymní identifikátor prohlížeče pro hlasování (jeden hlas na dotaz). */
export function getVoterId() {
  try {
    let v = localStorage.getItem(VOTER_KEY);
    if (!v || !/^[A-Za-z0-9_-]{16,64}$/.test(v)) {
      const bytes = new Uint8Array(18);
      crypto.getRandomValues(bytes);
      v = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
      localStorage.setItem(VOTER_KEY, v);
    }
    return v;
  } catch {
    return '';
  }
}

export function useQuestions(eventId: string, pollMs: number) {
  const [data, setData] = useState<Payload | null>(null);
  const load = useCallback(async () => {
    try {
      const voter = getVoterId();
      const r = await fetch(`/api/events/questions?event=${eventId}${voter ? `&voter=${voter}` : ''}`, { cache: 'no-store' });
      if (r.ok) setData(await r.json());
    } catch { /* ponech poslední data */ }
  }, [eventId]);
  useEffect(() => {
    load();
    const t = setInterval(() => { if (document.visibilityState === 'visible') load(); }, pollMs);
    return () => clearInterval(t);
  }, [load, pollMs]);
  return { data, load };
}
