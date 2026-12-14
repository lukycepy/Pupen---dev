'use client';

import React from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { inputClass, labelClass } from './formStyles';

type Props = React.InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  hint?: string;
  error?: string | null;
  /** Texty tlačítka zobrazení hesla (jen pro type="password"). */
  toggleLabels?: { show: string; hide: string };
};

/** Textové pole s popiskem, nápovědou a chybou. Pro hesla umí přepnout zobrazení. */
export default function FormField({ label, hint, error, toggleLabels, id, type = 'text', className = '', ...props }: Props) {
  const autoId = React.useId();
  const inputId = id || autoId;
  const [visible, setVisible] = React.useState(false);
  const isPassword = type === 'password';
  const describedBy = [hint ? `${inputId}-hint` : null, error ? `${inputId}-error` : null].filter(Boolean).join(' ') || undefined;

  return (
    <div className={className}>
      <label htmlFor={inputId} className={labelClass}>
        {label}
      </label>
      <div className="relative">
        <input
          {...props}
          id={inputId}
          type={isPassword && visible ? 'text' : type}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={`${inputClass} ${isPassword && toggleLabels ? 'pr-12' : ''} ${error ? 'border-red-600 dark:border-red-500' : ''}`}
        />
        {isPassword && toggleLabels ? (
          <button
            type="button"
            onClick={() => setVisible((v) => !v)}
            aria-label={visible ? toggleLabels.hide : toggleLabels.show}
            aria-pressed={visible}
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-2 text-stone-500 transition hover:text-green-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500 dark:text-stone-400 dark:hover:text-green-400"
          >
            {visible ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
          </button>
        ) : null}
      </div>
      {hint ? (
        <p id={`${inputId}-hint`} className="mt-2 text-xs font-medium text-stone-500 dark:text-stone-400">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={`${inputId}-error`} className="mt-2 text-xs font-bold text-red-600 dark:text-red-400">
          {error}
        </p>
      ) : null}
    </div>
  );
}
