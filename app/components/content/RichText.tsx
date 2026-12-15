import React from 'react';
import { AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import { parseBlocks, type Block, type Inline } from '@/lib/rich-text';

/**
 * Bezpečné vykreslení textu z adminu (WEB-042): žádné HTML, jen strom z `lib/rich-text.ts`. React vše escapuje,
 * odkazy smí být jen https:, mailto: a relativní. Nadpisy mají `id` pro obsah (TOC).
 */
const LINK_CLASS = 'font-bold text-green-700 underline underline-offset-4 hover:text-green-600 dark:text-green-400 dark:hover:text-green-300';

function renderInline(parts: Inline[], keyPrefix: string): React.ReactNode[] {
  return parts.map((p, i) => {
    const key = `${keyPrefix}-${i}`;
    switch (p.t) {
      case 'bold':
        return <strong key={key} className="font-extrabold text-black dark:text-white">{p.v}</strong>;
      case 'italic':
        return <em key={key}>{p.v}</em>;
      case 'code':
        return <code key={key} className="rounded-md border border-black/20 bg-stone-100 px-1.5 py-0.5 font-mono text-[0.9em] text-black dark:border-white/30 dark:bg-stone-900 dark:text-white">{p.v}</code>;
      case 'link': {
        const external = p.href.startsWith('https://');
        return (
          <a key={key} href={p.href} {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})} className={LINK_CLASS}>
            {p.v}
          </a>
        );
      }
      default:
        return <React.Fragment key={key}>{p.v}</React.Fragment>;
    }
  });
}

function lines(list: Inline[][], key: string): React.ReactNode[] {
  return list.map((l, j) => (
    <React.Fragment key={`${key}-${j}`}>
      {j > 0 ? <br /> : null}
      {renderInline(l, `${key}-${j}`)}
    </React.Fragment>
  ));
}

const CALLOUT: Record<'info' | 'warning' | 'success', { cls: string; Icon: typeof Info }> = {
  info: { cls: 'border-black bg-stone-50 dark:border-white dark:bg-stone-950', Icon: Info },
  warning: { cls: 'border-amber-500 bg-amber-50 dark:border-amber-400 dark:bg-amber-950', Icon: AlertTriangle },
  success: { cls: 'border-green-600 bg-green-50 dark:border-green-500 dark:bg-green-950', Icon: CheckCircle2 },
};

function renderBlock(block: Block, key: string): React.ReactNode {
  switch (block.t) {
    case 'h2':
      return (
        <h2 key={key} id={block.id} className="scroll-mt-24 pt-2 text-2xl font-extrabold tracking-tight text-black dark:text-white">
          {renderInline(block.inline, key)}
        </h2>
      );
    case 'h3':
      return (
        <h3 key={key} id={block.id} className="scroll-mt-24 pt-1 text-xl font-extrabold tracking-tight text-black dark:text-white">
          {renderInline(block.inline, key)}
        </h3>
      );
    case 'ul':
      return (
        <ul key={key} className="list-disc space-y-2 pl-6 marker:text-green-600 dark:marker:text-green-400">
          {block.items.map((item, j) => (
            <li key={`${key}-${j}`}>{renderInline(item, `${key}-${j}`)}</li>
          ))}
        </ul>
      );
    case 'ol':
      return (
        <ol key={key} className="list-decimal space-y-2 pl-6 marker:font-black marker:text-green-600 dark:marker:text-green-400">
          {block.items.map((item, j) => (
            <li key={`${key}-${j}`}>{renderInline(item, `${key}-${j}`)}</li>
          ))}
        </ol>
      );
    case 'quote':
      return (
        <blockquote key={key} className="border-l-4 border-green-600 pl-4 italic text-stone-700 dark:border-green-500 dark:text-stone-300">
          {lines(block.lines, key)}
        </blockquote>
      );
    case 'hr':
      return <hr key={key} className="border-t-2 border-black dark:border-white" />;
    case 'button':
      return (
        <p key={key}>
          <a
            href={block.href}
            {...(block.href.startsWith('https://') ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
            className="inline-flex items-center rounded-xl border-2 border-green-600 bg-green-600 px-5 py-2.5 text-xs font-black uppercase tracking-[0.1em] text-white no-underline transition hover:bg-green-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500 dark:border-green-500 dark:bg-green-500 dark:text-black dark:hover:bg-green-400 print:border-black print:bg-white print:text-black"
          >
            {block.label}
          </a>
        </p>
      );
    case 'gallery':
      return (
        <div key={key} className={`grid gap-3 ${block.images.length > 1 ? 'sm:grid-cols-2' : ''}`}>
          {block.images.map((img, j) => (
            // eslint-disable-next-line @next/next/no-img-element -- obrázky z textu článku, rozměry řídí CSS
            <img key={`${key}-${j}`} src={img.src} alt={img.alt} loading="lazy" referrerPolicy="no-referrer" className="w-full rounded-2xl border-2 border-black object-cover dark:border-white" />
          ))}
        </div>
      );
    case 'callout': {
      const { cls, Icon } = CALLOUT[block.tone];
      return (
        <aside key={key} className={`flex gap-3 rounded-2xl border-2 p-4 text-black dark:text-white ${cls}`}>
          <Icon size={20} className="mt-0.5 shrink-0" aria-hidden="true" />
          <div className="min-w-0 flex-1 space-y-3">{block.blocks.map((b, j) => renderBlock(b, `${key}-${j}`))}</div>
        </aside>
      );
    }
    default:
      return <p key={key}>{lines(block.lines, key)}</p>;
  }
}

export default function RichText({ text, className = '' }: { text: string; className?: string }) {
  const blocks = parseBlocks(text);
  if (!blocks.length) return null;
  return <div className={`space-y-5 text-base leading-relaxed text-stone-700 dark:text-stone-300 ${className}`}>{blocks.map((b, i) => renderBlock(b, `b${i}`))}</div>;
}
