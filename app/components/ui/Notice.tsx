import React from 'react';
import { AlertCircle, CheckCircle, Info } from 'lucide-react';

type Tone = 'success' | 'error' | 'info';

const tones: Record<Tone, string> = {
  success: 'border-green-600 bg-green-50 text-green-900 dark:border-green-500 dark:bg-green-950 dark:text-green-100',
  error: 'border-red-600 bg-red-50 text-red-900 dark:border-red-500 dark:bg-red-950 dark:text-red-100',
  info: 'border-black bg-stone-50 text-black dark:border-white dark:bg-stone-950 dark:text-white',
};

/** Hláška formuláře (úspěch / chyba / informace) v designu Pupenu. */
export default function Notice({ tone = 'info', children }: { tone?: Tone; children: React.ReactNode }) {
  const Icon = tone === 'success' ? CheckCircle : tone === 'error' ? AlertCircle : Info;
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={`flex items-start gap-3 rounded-xl border-2 px-4 py-3 text-sm font-bold ${tones[tone]}`}>
      <Icon size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
      <div className="min-w-0">{children}</div>
    </div>
  );
}
