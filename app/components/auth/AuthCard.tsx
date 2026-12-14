import React from 'react';

/** Rám auth stránek (přihlášení, registrace, obnova hesla) v designu Pupenu. */
export default function AuthCard({
  badge,
  title,
  subtitle,
  children,
  footer,
}: {
  badge: string;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  return (
    <div className="min-h-[calc(100vh-4rem)] bg-white px-4 py-12 text-black sm:py-20 dark:bg-black dark:text-white">
      <div className="mx-auto w-full max-w-md">
        <div className="rounded-[2.5rem] border-2 border-black bg-white p-7 sm:p-10 dark:border-white dark:bg-black">
          <span className="mb-3 block text-xs font-bold uppercase tracking-widest text-green-600 dark:text-green-400">{badge}</span>
          <h1 className="text-3xl font-extrabold tracking-tight text-black sm:text-4xl dark:text-white">{title}</h1>
          {subtitle ? <p className="mt-3 text-sm font-medium text-stone-500 dark:text-stone-400">{subtitle}</p> : null}
          <div className="mt-8">{children}</div>
        </div>
        {footer ? <div className="mt-6 text-center text-sm font-medium text-stone-600 dark:text-stone-300">{footer}</div> : null}
      </div>
    </div>
  );
}
