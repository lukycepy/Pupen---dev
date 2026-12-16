import React from 'react';
import Link from 'next/link';
import { boardOn } from '@/lib/board-server';
import { getDictionary } from '@/lib/get-dictionary';
import { getServerSupabase } from '@/lib/supabase-server';

/** Odkaz na otevřenou frontu písniček nebo Q&A u akce (EVT-043). */
export default async function SongQueueLink({ eventId, lang }: { eventId: string; lang: string }) {
  if (!(await boardOn())) return null;
  const { data } = await getServerSupabase().from('qa_rooms').select('code, title').eq('event_id', eventId).eq('open', true).limit(3);
  if (!data?.length) return null;
  const t = (await getDictionary(lang)).extrasPage;
  return (
    <p className="flex flex-wrap gap-3">
      {data.map((r) => (
        <Link key={r.code} href={`/${lang}/qa/${r.code}`} className="rounded-xl border-2 border-black px-4 py-2 text-sm font-bold text-black dark:border-white dark:text-white">{t.join}: {r.title}</Link>
      ))}
    </p>
  );
}
