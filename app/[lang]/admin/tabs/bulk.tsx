'use client';

import React, { useState } from 'react';
import { smallButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary } from '@/app/context/DictionaryContext';
import { useToast } from '@/app/context/ToastContext';
import { fmt } from '@/lib/format';

/** Hromadné akce (ADM-020): každá položka jde přes stejné API jako jednotlivá akce, takže platí guardy i audit. */
export function useSelection() {
  const [selected, setSelected] = useState<string[]>([]);
  return {
    selected,
    clear: () => setSelected([]),
    toggle: (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id])),
    setAll: (ids: string[], on: boolean) => setSelected(on ? ids : []),
  };
}

/** Nejvyšší počet položek jedné hromadné akce a práh, od kterého se vždy vyžaduje potvrzení. */
export const BULK_MAX = 100;
export const BULK_CONFIRM_FROM = 10;

export function BulkBar({ count, actions, onDone }: { count: number; actions: { label: string; confirm?: string; run: () => Promise<unknown>[] | void }[]; onDone: () => void }) {
  const t = useDictionary().admin.bulk;
  const { showToast } = useToast();
  const [busy, setBusy] = useState(false);
  if (!count) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl border-2 border-green-600 p-3 dark:border-green-500" role="toolbar" aria-label={t.title}>
      <span className="text-xs font-black uppercase tracking-[0.12em] text-black dark:text-white">{fmt(t.selected, { count })}</span>
      {actions.map((a) => (
        <button
          key={a.label}
          type="button"
          className={smallButtonClass}
          disabled={busy}
          onClick={async () => {
            if (count > BULK_MAX) {
              showToast(fmt(t.limit, { max: BULK_MAX }), 'error');
              return;
            }
            const question = a.confirm ?? (count >= BULK_CONFIRM_FROM ? fmt(t.confirm, { action: a.label, count }) : null);
            if (question && !window.confirm(question)) return;
            const tasks = a.run();
            if (!tasks) return;
            setBusy(true);
            const results = await Promise.allSettled(tasks);
            const failed = results.filter((r) => r.status === 'rejected').length;
            showToast(fmt(t.result, { ok: results.length - failed, failed }), failed ? 'error' : 'success');
            setBusy(false);
            onDone();
          }}
        >
          {a.label}
        </button>
      ))}
    </div>
  );
}

/** CSV vybraných řádků; buňky začínající vzorcem se zneškodní. */
export function downloadCsv(filename: string, rows: string[][]) {
  const cell = (v: string) => `"${(/^[=+\-@\t\r]/.test(v) ? `'${v}` : v).replace(/"/g, '""')}"`;
  const url = URL.createObjectURL(new Blob(['﻿' + rows.map((r) => r.map(cell).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
