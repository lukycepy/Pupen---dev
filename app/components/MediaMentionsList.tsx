import type { MediaMention } from '@/lib/pr/media-mentions';

/** Seznam zmínek v médiích (serverová komponenta). */
export default function MediaMentionsList({ mentions, lang, t }: { mentions: MediaMention[]; lang: 'cs' | 'en'; t: Record<string, string> }) {
  if (!mentions.length) return <p className="font-medium text-stone-500">{t.empty}</p>;
  return (
    <ul className="space-y-3">
      {mentions.map((m) => {
        const inner = (
          <>
            <div className="flex flex-wrap items-center gap-2 text-[10px] font-black uppercase tracking-widest">
              <span className="rounded-full bg-green-600 px-2 py-0.5 text-white">{t[`kind_${m.kind}`] || m.kind}</span>
              <span>{m.outlet}</span>
              <time dateTime={m.published_on} className="text-stone-500">{new Date(m.published_on).toLocaleDateString(lang === 'en' ? 'en-GB' : 'cs-CZ')}</time>
            </div>
            <p className="mt-1 font-black">{m.title}</p>
            {m.excerpt ? <p className="mt-1 text-sm italic text-stone-600 dark:text-stone-300">„{m.excerpt}“</p> : null}
          </>
        );
        return (
          <li key={m.id}>
            {m.url ? (
              <a href={m.url} target="_blank" rel="noopener noreferrer" className="block rounded-2xl border-2 border-black p-4 transition hover:border-green-600 dark:border-white">
                {inner}
              </a>
            ) : (
              <div className="rounded-2xl border-2 border-black p-4 dark:border-white">{inner}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
