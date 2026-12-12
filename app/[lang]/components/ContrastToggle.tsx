'use client';

import React from 'react';
import { Contrast } from 'lucide-react';

/** Přepínač režimu vysokého kontrastu (data-contrast="high" na <html>). Stav drží AccessibilityPanel. */
export default function ContrastToggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return <A11ySwitch icon={<Contrast size={16} aria-hidden="true" />} checked={checked} onChange={onChange} label={label} hint={hint} id="a11y-contrast" />;
}

/** Přístupný přepínač (role="switch"), sdílený prvky panelu. */
export function A11ySwitch({ id, icon, checked, onChange, label, hint, disabled }: { id: string; icon?: React.ReactNode; checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string; disabled?: boolean }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <span className="min-w-0">
        <span id={`${id}-label`} className="flex items-center gap-2 text-sm font-black text-stone-900 dark:text-white">{icon}{label}</span>
        {hint ? <span id={`${id}-hint`} className="mt-0.5 block text-xs text-stone-600 dark:text-stone-300">{hint}</span> : null}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={`${id}-label`}
        aria-describedby={hint ? `${id}-hint` : undefined}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`relative h-7 w-12 shrink-0 rounded-full border-2 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-600 disabled:opacity-50 ${checked ? 'border-green-700 bg-green-600' : 'border-stone-400 bg-stone-200 dark:border-stone-500 dark:bg-stone-700'}`}
      >
        <span aria-hidden="true" className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${checked ? 'translate-x-5' : 'translate-x-0.5'}`} />
      </button>
    </div>
  );
}
