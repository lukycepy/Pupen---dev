'use client';

import React from 'react';
import type { AdminMenuItem } from '../adminMenu';

/** Pruh podzáložek hubu v Pupen Control (např. E-maily & automatizace → Nastavení / Šablony / Fronta). */
export default function AdminSubTabs({
  items,
  activeId,
  onChange,
  hiddenLabel,
  ariaLabel,
}: {
  items: AdminMenuItem[];
  activeId: string;
  onChange: (id: string) => void;
  hiddenLabel: string;
  ariaLabel?: string;
}) {
  const refs = React.useRef<Array<HTMLButtonElement | null>>([]);
  const onKeyDown = (e: React.KeyboardEvent, idx: number) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft' && e.key !== 'Home' && e.key !== 'End') return;
    e.preventDefault();
    const last = items.length - 1;
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? last : e.key === 'ArrowRight' ? (idx === last ? 0 : idx + 1) : idx === 0 ? last : idx - 1;
    refs.current[next]?.focus();
    onChange(items[next].id);
  };

  return (
    <div role="tablist" aria-label={ariaLabel} className="mb-6 flex flex-wrap gap-2 border-b border-stone-200 pb-3 dark:border-stone-800">
      {items.map((it, idx) => {
        const active = it.id === activeId;
        const Icon = it.icon;
        return (
          <button
            key={it.id}
            ref={(el) => {
              refs.current[idx] = el;
            }}
            type="button"
            role="tab"
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(it.id)}
            onKeyDown={(e) => onKeyDown(e, idx)}
            className={[
              'inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-bold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500',
              active
                ? 'bg-green-600 text-white shadow-sm dark:bg-green-500 dark:text-black'
                : 'border border-stone-200 bg-white text-stone-700 hover:border-green-600 hover:text-green-700 dark:border-stone-800 dark:bg-stone-950 dark:text-stone-200 dark:hover:border-green-500 dark:hover:text-green-400',
            ].join(' ')}
          >
            {Icon ? <Icon size={14} aria-hidden /> : null}
            <span>{it.label}</span>
            {it.hiddenModule ? (
              <span className={['rounded-full px-1.5 py-0.5 text-[9px] font-black uppercase tracking-widest', active ? 'bg-white/20' : 'border border-stone-300 text-stone-500 dark:border-stone-700 dark:text-stone-400'].join(' ')}>
                {hiddenLabel}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
