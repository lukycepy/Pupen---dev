'use client';
import { useState } from 'react';

export default function CopyHex({ hex, label }: { hex: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={() => { navigator.clipboard?.writeText(hex).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); }).catch(() => {}); }}
      className="flex items-center gap-3 rounded-2xl border-2 border-black dark:border-white p-3 text-left hover:bg-stone-50 dark:hover:bg-stone-900"
      aria-label={`${label} ${hex}`}
    >
      <span className="h-10 w-10 rounded-xl border border-stone-300" style={{ background: hex }} />
      <span>
        <span className="block text-xs font-black uppercase tracking-widest">{label}</span>
        <span className="block text-sm font-mono">{done ? '✓ copied' : hex}</span>
      </span>
    </button>
  );
}
