'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Notice from '@/app/components/ui/Notice';
import { smallButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary } from '@/app/context/DictionaryContext';

const PREFIX = 'pupen_draft:';
const MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;

type Stored<T> = { at: number; value: T };

function read<T>(key: string): Stored<T> | null {
  try {
    const raw = window.localStorage.getItem(PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Stored<T>;
    if (!parsed || typeof parsed.at !== 'number' || Date.now() - parsed.at > MAX_AGE_MS) {
      window.localStorage.removeItem(PREFIX + key);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Autosave konceptu editoru (ADM-043): rozepsaný formulář se po 1,5 s nečinnosti ukládá do localStorage prohlížeče
 * (nic se neposílá na server, takže nevznikají neschválené verze). Při dalším otevření stejného záznamu editor nabídne
 * obnovu. `clear()` se volá po úspěšném uložení. Draft starší 14 dní se zahodí.
 * Vrací `notice` (prvek k vykreslení nad formulářem), `clear` a čas posledního automatického uložení.
 */
export function useDraftAutosave<T>(key: string, form: T, baseline: T, restore: (value: T) => void, enabled: boolean) {
  const t = useDictionary().admin.editor;
  const [pending, setPending] = useState<Stored<T> | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const baselineJson = JSON.stringify(baseline);
  const formJson = JSON.stringify(form);
  const checked = useRef<string | null>(null);

  // Při otevření záznamu zkontroluj, zda existuje rozepsaný koncept lišící se od uložené verze.
  useEffect(() => {
    if (!enabled || checked.current === key) return;
    checked.current = key;
    const stored = read<T>(key);
    setPending(stored && JSON.stringify(stored.value) !== baselineJson ? stored : null);
    setSavedAt(null);
  }, [key, enabled, baselineJson]);

  useEffect(() => {
    if (!enabled || pending) return;
    if (formJson === baselineJson) return;
    const id = window.setTimeout(() => {
      try {
        window.localStorage.setItem(PREFIX + key, JSON.stringify({ at: Date.now(), value: form } satisfies Stored<T>));
        setSavedAt(Date.now());
      } catch {
        /* plné úložiště nebo soukromé okno: autosave tiše vynechán */
      }
    }, 1500);
    return () => window.clearTimeout(id);
    // `form` je pokryt přes formJson
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formJson, baselineJson, key, enabled, pending]);

  const clear = useCallback(() => {
    try {
      window.localStorage.removeItem(PREFIX + key);
    } catch {
      /* nic */
    }
    setPending(null);
    setSavedAt(null);
  }, [key]);

  const notice = pending ? (
    <Notice tone="info">
      <div className="flex flex-wrap items-center gap-3">
        <span>{t.draftFound.replace('{time}', new Date(pending.at).toLocaleString())}</span>
        <button
          type="button"
          className={smallButtonClass}
          onClick={() => {
            restore(pending.value);
            setPending(null);
          }}
        >
          {t.draftRestore}
        </button>
        <button type="button" className={smallButtonClass} onClick={clear}>
          {t.draftDiscard}
        </button>
      </div>
    </Notice>
  ) : savedAt ? (
    <p className="text-[11px] font-bold text-stone-500 dark:text-stone-400" aria-live="polite">
      {t.draftSaved.replace('{time}', new Date(savedAt).toLocaleTimeString())}
    </p>
  ) : null;

  return { notice, clear };
}
