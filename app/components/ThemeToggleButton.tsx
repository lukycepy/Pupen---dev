'use client';

import React from 'react';
import { Moon, Sun } from 'lucide-react';
import type { AppTheme, ResolvedTheme } from './theme';
import { applyThemeToDom, readStoredTheme, resolveTheme, writeStoredTheme } from './theme';

export default function ThemeToggleButton({
  className,
  testId = 'accessibility-theme-toggle',
  labelToLight = 'Přepnout na světlý režim',
  labelToDark = 'Přepnout na tmavý režim',
}: {
  className?: string;
  testId?: string;
  labelToLight?: string;
  labelToDark?: string;
}) {
  const [, setPreference] = React.useState<AppTheme>('light');
  const [resolved, setResolved] = React.useState<ResolvedTheme>('light');

  React.useEffect(() => {
    const update = () => {
      const pref = (readStoredTheme() || 'light') satisfies AppTheme;
      setPreference(pref);
      // Skutečný stav určuje třída `dark` na <html> (nastavuje applyThemeToDom
      // i inline skript v layoutu); localStorage s ním nemusí být v souladu.
      setResolved(document.documentElement.classList.contains('dark') ? 'dark' : 'light');
    };
    update();
    const obs = new MutationObserver(update);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme-preference'] });
    return () => obs.disconnect();
  }, []);

  const toggle = () => {
    const next: AppTheme = resolved === 'dark' ? 'light' : 'dark';
    applyThemeToDom(next);
    writeStoredTheme(next);
    setPreference(next);
    setResolved(resolveTheme(next));
  };

  const icon = resolved === 'dark' ? <Sun size={18} /> : <Moon size={18} />;
  const title = resolved === 'dark' ? labelToLight : labelToDark;

  return (
    <button
      type="button"
      onClick={toggle}
      className={
        className ||
        'inline-flex h-10 w-10 items-center justify-center rounded-xl border-2 border-black bg-black text-white transition-all hover:border-green-600 hover:bg-green-600 hover:text-white dark:border-white dark:bg-white dark:text-black dark:hover:border-green-500 dark:hover:bg-green-500 dark:hover:text-black'
      }
      aria-label={title}
      title={title}
      data-testid={testId}
    >
      {icon}
    </button>
  );
}
