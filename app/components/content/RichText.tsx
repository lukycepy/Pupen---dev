import React from 'react';

/**
 * Bezpečné vykreslení textu z adminu (bez HTML): odstavce oddělené prázdným řádkem, `## ` nadpis,
 * `- ` odrážky a odkazy ve tvaru [text](https://…). React všechno escapuje, takže nejde vložit skript.
 */
const LINK_RE = /\[([^\]]{1,200})\]\(((?:https:\/\/|mailto:|\/)[^\s)]{1,500})\)/g;

function inline(text: string, keyPrefix: string): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  let last = 0;
  let index = 0;
  for (const match of text.matchAll(LINK_RE)) {
    const [whole, label, href] = match;
    const start = match.index ?? 0;
    if (start > last) out.push(text.slice(last, start));
    const external = href.startsWith('https://');
    out.push(
      <a
        key={`${keyPrefix}-l${index++}`}
        href={href}
        {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
        className="font-bold text-green-700 underline underline-offset-4 hover:text-green-600 dark:text-green-400 dark:hover:text-green-300"
      >
        {label}
      </a>,
    );
    last = start + whole.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export default function RichText({ text, className = '' }: { text: string; className?: string }) {
  const blocks = text.replace(/\r\n/g, '\n').split(/\n{2,}/).map((b) => b.trim()).filter(Boolean);
  if (!blocks.length) return null;
  return (
    <div className={`space-y-5 text-base leading-relaxed text-stone-700 dark:text-stone-300 ${className}`}>
      {blocks.map((block, i) => {
        const key = `b${i}`;
        if (block.startsWith('## ')) {
          return (
            <h2 key={key} className="pt-2 text-2xl font-extrabold tracking-tight text-black dark:text-white">
              {inline(block.slice(3), key)}
            </h2>
          );
        }
        const lines = block.split('\n');
        if (lines.every((l) => /^[-*] /.test(l))) {
          return (
            <ul key={key} className="list-disc space-y-2 pl-6 marker:text-green-600 dark:marker:text-green-400">
              {lines.map((l, j) => (
                <li key={`${key}-${j}`}>{inline(l.slice(2), `${key}-${j}`)}</li>
              ))}
            </ul>
          );
        }
        return (
          <p key={key}>
            {lines.map((l, j) => (
              <React.Fragment key={`${key}-${j}`}>
                {j > 0 ? <br /> : null}
                {inline(l, `${key}-${j}`)}
              </React.Fragment>
            ))}
          </p>
        );
      })}
    </div>
  );
}
