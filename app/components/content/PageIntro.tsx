import React from 'react';
import type { LucideIcon } from 'lucide-react';

/** Úvodní hlavička veřejné stránky v grafice Pupenu (2px rámeček, zelený štítek). */
export default function PageIntro({
  icon: Icon,
  badge,
  title,
  subtitle,
  children,
  compact = false,
}: {
  icon?: LucideIcon;
  badge: string;
  title: string;
  subtitle?: string;
  children?: React.ReactNode;
  /** Kompaktní hlavička pracovních stránek (kalendář, schránka důvěry): bez velkého boxu. */
  compact?: boolean;
}) {
  if (compact) {
    return (
      <header className="flex flex-col gap-2 border-b-2 border-black pb-5 dark:border-white">
        <p className="flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.22em] text-green-700 dark:text-green-400">
          {Icon ? <Icon size={14} aria-hidden="true" /> : null}
          {badge}
        </p>
        <h1 className="text-2xl font-extrabold tracking-tight text-black sm:text-3xl dark:text-white">{title}</h1>
        {subtitle ? <p className="max-w-3xl text-sm font-medium text-stone-600 dark:text-stone-300">{subtitle}</p> : null}
        {children ? <div className="mt-2">{children}</div> : null}
      </header>
    );
  }
  return (
    <header className="rounded-[2.5rem] border-2 border-black bg-white p-7 sm:p-10 dark:border-white dark:bg-black">
      <div className="mb-3 flex items-center gap-3">
        {Icon ? (
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-green-600 text-white dark:bg-green-500 dark:text-black">
            <Icon size={18} aria-hidden="true" />
          </span>
        ) : null}
        <span className="text-xs font-bold uppercase tracking-widest text-green-700 dark:text-green-400">{badge}</span>
      </div>
      <h1 className="text-3xl font-extrabold tracking-tight text-black sm:text-5xl dark:text-white">{title}</h1>
      {subtitle ? <p className="mt-3 max-w-3xl text-base font-medium text-stone-600 dark:text-stone-300">{subtitle}</p> : null}
      {children ? <div className="mt-6">{children}</div> : null}
    </header>
  );
}

export function PageShell({ children, narrow = false }: { children: React.ReactNode; narrow?: boolean }) {
  return (
    <div className="min-h-screen bg-white px-4 py-10 text-black sm:px-6 sm:py-14 dark:bg-black dark:text-white">
      <div className={`mx-auto space-y-8 ${narrow ? 'max-w-3xl' : 'max-w-6xl'}`}>{children}</div>
    </div>
  );
}

export function EmptyBox({ icon: Icon, text }: { icon: LucideIcon; text: string }) {
  return (
    <div className="rounded-[2.5rem] border-2 border-dashed border-black/30 px-6 py-12 text-center dark:border-white/30">
      <Icon className="mx-auto mb-4 text-green-600 dark:text-green-400" size={32} aria-hidden="true" />
      <p className="font-medium text-stone-600 dark:text-stone-300">{text}</p>
    </div>
  );
}

export const pillClass =
  'inline-flex items-center gap-1 rounded-full border-2 border-black px-3 py-1 text-[11px] font-black uppercase tracking-[0.12em] text-black dark:border-white dark:text-white';
export const activePillClass =
  'inline-flex items-center gap-1 rounded-full border-2 border-green-600 bg-green-600 px-3 py-1 text-[11px] font-black uppercase tracking-[0.12em] text-white dark:border-green-500 dark:bg-green-500 dark:text-black';
