'use client';

import React, { useState } from 'react';
import FormField from '@/app/components/ui/FormField';
import { smallButtonClass } from '@/app/components/ui/formStyles';
import { CheckboxField, SelectField, TextArea } from './editor';

export type Field = { key: string; label: string; type?: 'text' | 'number' | 'date' | 'month' | 'check' | 'textarea' | 'select' | 'file'; options?: { value: string; label: string }[] };
export type Values = Record<string, string | number | boolean | null>;

/** Jednoduchý formulář popsaný seznamem polí (finance mají mnoho drobných evidencí). Prázdný select = null. */
export default function FinForm({ fields, initial, submit, busy, onSubmit, onCancel, cancel }: { fields: Field[]; initial: Values; submit: string; busy?: boolean; onSubmit: (v: Values, reset: () => void) => void; onCancel?: () => void; cancel?: string }) {
  const [values, setValues] = useState<Values>(initial);
  const set = (k: string, v: string | number | boolean | null) => setValues((s) => ({ ...s, [k]: v }));
  return (
    <form
      className="grid gap-3 rounded-xl border-2 border-black p-3 sm:grid-cols-2 dark:border-white"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(values, () => setValues(initial));
      }}
    >
      {fields.map((f) => {
        const value = values[f.key];
        if (f.type === 'check') return <CheckboxField key={f.key} label={f.label} checked={!!value} onChange={(v) => set(f.key, v)} />;
        if (f.type === 'select') return <SelectField key={f.key} label={f.label} value={String(value ?? '')} options={f.options ?? []} onChange={(v) => set(f.key, v || null)} />;
        if (f.type === 'textarea') return <TextArea key={f.key} label={f.label} value={String(value ?? '')} onChange={(v) => set(f.key, v)} />;
        return (
          <FormField
            key={f.key}
            label={f.label}
            type={f.type ?? 'text'}
            step={f.type === 'number' ? '0.01' : undefined}
            value={value === null || value === undefined ? '' : String(value)}
            onChange={(e) => set(f.key, f.type === 'number' ? (e.target.value === '' ? '' : Number(e.target.value)) : f.type === 'date' ? e.target.value || null : e.target.value)}
          />
        );
      })}
      <div className="flex gap-2 sm:col-span-2">
        <button type="submit" className={smallButtonClass} disabled={busy}>{submit}</button>
        {onCancel ? <button type="button" className={smallButtonClass} onClick={onCancel}>{cancel}</button> : null}
      </div>
    </form>
  );
}
