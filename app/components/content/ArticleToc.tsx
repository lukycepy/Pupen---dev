import { ListTree } from 'lucide-react';
import type { Heading } from '@/lib/rich-text';

/** Obsah dlouhého článku (WEB-041): odkazy na nadpisy, bez JS. */
export default function ArticleToc({ headings, title }: { headings: Heading[]; title: string }) {
  return (
    <nav aria-label={title} className="rounded-2xl border-2 border-black bg-white p-5 dark:border-white dark:bg-black print:hidden">
      <p className="mb-3 flex items-center gap-2 text-[11px] font-black uppercase tracking-[0.14em] text-green-700 dark:text-green-400">
        <ListTree size={14} aria-hidden="true" />
        {title}
      </p>
      <ol className="list-decimal space-y-1.5 pl-5 text-sm font-bold text-black marker:text-green-600 dark:text-white dark:marker:text-green-400">
        {headings.map((h) => (
          <li key={h.id}>
            <a href={`#${h.id}`} className="underline-offset-4 hover:text-green-700 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500 dark:hover:text-green-400">
              {h.text}
            </a>
          </li>
        ))}
      </ol>
    </nav>
  );
}
