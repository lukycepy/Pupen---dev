'use client';

/* eslint-disable @next/next/no-img-element -- náhledy nahraných obrázků z vlastního úložiště */
import React, { useId, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, ImagePlus, Trash2, Upload } from 'lucide-react';
import { checkboxClass, dangerButtonClass, inputClass, labelClass, smallButtonClass } from '@/app/components/ui/formStyles';
import { useToast } from '@/app/context/ToastContext';
import { useDictionary } from '@/app/context/DictionaryContext';
import { authFetch } from '@/lib/auth-fetch';
import { fmt } from '@/lib/format';
import type { QualityIssue } from '@/lib/content';
import { useAdminErrorMessage } from '../useAdminErrorMessage';
import { cardClass, cardTitleClass } from './shared';

/** Sdílené prvky editorů Modulu 2 (Aktuality, Akce, Obsah). Všechny mají Light/Dark a popisky přes slovník. */

export function EditorCard({ title, hint, children, actions }: { title: string; hint?: string; children: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <section className={cardClass}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className={cardTitleClass}>{title}</h2>
          {hint ? <p className="mt-2 text-sm font-medium text-stone-600 dark:text-stone-300">{hint}</p> : null}
        </div>
        {actions}
      </div>
      <div className="mt-6 space-y-5">{children}</div>
    </section>
  );
}

export function TextArea({
  label,
  value,
  onChange,
  rows = 4,
  hint,
  maxLength,
  disabled,
  required,
  mono,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  rows?: number;
  hint?: string;
  maxLength?: number;
  disabled?: boolean;
  required?: boolean;
  mono?: boolean;
}) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className={labelClass}>
        {label}
      </label>
      <textarea
        id={id}
        rows={rows}
        value={value}
        maxLength={maxLength}
        disabled={disabled}
        required={required}
        aria-describedby={hint ? `${id}-hint` : undefined}
        onChange={(e) => onChange(e.target.value)}
        className={`${inputClass} ${mono ? 'font-mono' : ''}`}
      />
      {hint ? (
        <p id={`${id}-hint`} className="mt-2 text-xs font-medium text-stone-500 dark:text-stone-400">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export function SelectField<T extends string>({
  label,
  value,
  options,
  onChange,
  disabled,
  hint,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
  disabled?: boolean;
  hint?: string;
}) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className={labelClass}>
        {label}
      </label>
      <select id={id} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value as T)} className={inputClass} aria-describedby={hint ? `${id}-hint` : undefined}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      {hint ? (
        <p id={`${id}-hint`} className="mt-2 text-xs font-medium text-stone-500 dark:text-stone-400">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export function CheckboxField({ label, checked, onChange, disabled, hint }: { label: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; hint?: string }) {
  return (
    <label className="flex items-start gap-3 text-sm font-bold text-black dark:text-white">
      <input type="checkbox" className={`${checkboxClass} mt-0.5`} checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span>
        {label}
        {hint ? <span className="mt-1 block text-xs font-medium text-stone-500 dark:text-stone-400">{hint}</span> : null}
      </span>
    </label>
  );
}

/** Dvojice polí CZ / EN vedle sebe (prázdná angličtina převezme češtinu, WEB-002). */
export function Bilingual({ children }: { children: [React.ReactNode, React.ReactNode] }) {
  const t = useDictionary().admin.editor;
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <div className="space-y-1">
        <p className="text-[10px] font-black uppercase tracking-[0.2em] text-green-700 dark:text-green-400">{t.czech}</p>
        {children[0]}
      </div>
      <div className="space-y-1">
        <p className="text-[10px] font-black uppercase tracking-[0.2em] text-green-700 dark:text-green-400">{t.english}</p>
        {children[1]}
      </div>
    </div>
  );
}

/**
 * Úvodní obrázek: nahrání přes /api/admin/uploads (server ověří typ, max 5 MB a odstraní EXIF), nebo URL https://.
 */
export function ImageField({
  module,
  label,
  value,
  onChange,
  disabled,
}: {
  module: 'news' | 'events' | 'about' | 'polls' | 'partners_logo' | 'shop';
  label: string;
  value: string | null;
  onChange: (url: string | null) => void;
  disabled?: boolean;
}) {
  const t = useDictionary().admin.editor;
  const errorMessage = useAdminErrorMessage();
  const { showToast } = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const urlId = useId();
  const [busy, setBusy] = useState(false);
  const [url, setUrl] = useState(value ?? '');
  const [urlError, setUrlError] = useState<string | null>(null);

  const upload = async (file: File) => {
    setBusy(true);
    try {
      const form = new FormData();
      form.set('file', file);
      const res = await authFetch<{ url: string }>(`/api/admin/uploads?module=${module}`, { method: 'POST', body: form });
      onChange(res.url);
      setUrl(res.url);
    } catch (error) {
      showToast(errorMessage(error), 'error');
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <fieldset className="space-y-4 rounded-2xl border-2 border-black p-5 dark:border-white">
      <legend className="px-2 text-xs font-black uppercase tracking-[0.12em] text-black dark:text-white">{label}</legend>
      {value ? <img src={value} alt={t.coverAlt} className="max-h-56 rounded-xl border-2 border-black object-cover dark:border-white" /> : null}
      <div className="flex flex-wrap gap-2">
        <input
          ref={fileRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void upload(file);
          }}
        />
        <button type="button" className={smallButtonClass} disabled={disabled || busy} onClick={() => fileRef.current?.click()}>
          {busy ? <Upload size={14} aria-hidden="true" /> : <ImagePlus size={14} aria-hidden="true" />}
          {busy ? t.uploading : t.upload}
        </button>
        {value ? (
          <button
            type="button"
            className={dangerButtonClass}
            disabled={disabled}
            onClick={() => {
              onChange(null);
              setUrl('');
            }}
          >
            <Trash2 size={14} aria-hidden="true" />
            {t.removeImage}
          </button>
        ) : null}
      </div>
      <p className="text-xs font-medium text-stone-500 dark:text-stone-400">{t.uploadHint}</p>
      <div>
        <label htmlFor={urlId} className={labelClass}>
          {t.imageUrl}
        </label>
        <input
          id={urlId}
          type="url"
          value={url}
          disabled={disabled}
          onChange={(e) => setUrl(e.target.value)}
          onBlur={() => {
            const v = url.trim();
            if (!v) {
              setUrlError(null);
              if (value) onChange(null);
              return;
            }
            if (!/^https:\/\/\S+$/.test(v)) {
              setUrlError(t.invalidUrl);
              return;
            }
            setUrlError(null);
            if (v !== value) onChange(v);
          }}
          aria-invalid={urlError ? true : undefined}
          className={inputClass}
        />
        {urlError ? <p className="mt-2 text-xs font-bold text-red-600 dark:text-red-400">{urlError}</p> : null}
      </div>
    </fieldset>
  );
}

/** Kontrola kvality před publikací (ADM-051). */
export function QualityPanel({ issues }: { issues: QualityIssue[] }) {
  const t = useDictionary().admin.editor;
  return (
    <div className={`rounded-2xl border-2 p-4 ${issues.length ? 'border-amber-600 bg-amber-50 dark:border-amber-400 dark:bg-amber-950' : 'border-green-600 bg-green-50 dark:border-green-500 dark:bg-green-950'}`}>
      <p className="mb-2 flex items-center gap-2 text-xs font-black uppercase tracking-[0.12em] text-black dark:text-white">
        {issues.length ? <AlertTriangle size={14} aria-hidden="true" /> : <CheckCircle2 size={14} aria-hidden="true" />}
        {t.qualityTitle}
      </p>
      {issues.length ? (
        <ul className="list-disc space-y-1 pl-5 text-sm font-medium text-amber-900 dark:text-amber-100">
          {issues.map((issue) => (
            <li key={issue}>{t.quality[issue]}</li>
          ))}
        </ul>
      ) : (
        <p className="text-sm font-medium text-green-900 dark:text-green-100">{t.qualityOk}</p>
      )}
    </div>
  );
}

/** Přepínač Seznam / Koš (ADM-019). */
export function ListTrashSwitch({ trash, onChange, extra }: { trash: boolean; onChange: (trash: boolean) => void; extra?: React.ReactNode }) {
  const t = useDictionary().admin.editor;
  const pill = (active: boolean) =>
    `inline-flex items-center gap-2 rounded-xl border-2 px-3 py-2 text-[11px] font-black uppercase tracking-[0.1em] transition focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500 ${
      active
        ? 'border-green-600 bg-green-600 text-white dark:border-green-500 dark:bg-green-500 dark:text-black'
        : 'border-black bg-white text-black hover:border-green-600 hover:text-green-700 dark:border-white dark:bg-black dark:text-white dark:hover:border-green-500 dark:hover:text-green-400'
    }`;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" aria-pressed={!trash} onClick={() => onChange(false)} className={pill(!trash)}>
        {t.list}
      </button>
      <button type="button" aria-pressed={trash} onClick={() => onChange(true)} className={pill(trash)}>
        <Trash2 size={12} aria-hidden="true" />
        {t.trash}
      </button>
      {extra}
    </div>
  );
}

export function TrashHint() {
  const t = useDictionary().admin.editor;
  return <p className="text-xs font-medium text-stone-600 dark:text-stone-300">{fmt(t.trashHint, { days: 30 })}</p>;
}

export function StatusPill({ tone = 'neutral', children }: { tone?: 'neutral' | 'green' | 'amber' | 'red'; children: React.ReactNode }) {
  const tones = {
    neutral: 'border-black text-black dark:border-white dark:text-white',
    green: 'border-green-600 bg-green-600 text-white dark:border-green-500 dark:bg-green-500 dark:text-black',
    amber: 'border-amber-600 text-amber-800 dark:border-amber-400 dark:text-amber-300',
    red: 'border-red-600 text-red-700 dark:border-red-500 dark:text-red-400',
  };
  return <span className={`inline-flex items-center rounded-full border-2 px-2.5 py-0.5 text-[10px] font-black uppercase tracking-[0.1em] ${tones[tone]}`}>{children}</span>;
}

/** datetime-local (místní čas prohlížeče) ↔ ISO. */
export function toLocalInput(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function fromLocalInput(value: string): string | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function DateTimeField({ label, value, onChange, disabled, hint, required }: { label: string; value: string | null; onChange: (iso: string | null) => void; disabled?: boolean; hint?: string; required?: boolean }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className={labelClass}>
        {label}
      </label>
      <input
        id={id}
        type="datetime-local"
        value={toLocalInput(value)}
        disabled={disabled}
        required={required}
        onChange={(e) => onChange(fromLocalInput(e.target.value))}
        aria-describedby={hint ? `${id}-hint` : undefined}
        className={inputClass}
      />
      {hint ? (
        <p id={`${id}-hint`} className="mt-2 text-xs font-medium text-stone-500 dark:text-stone-400">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

/** Nový krátký id pro položky seznamů v site_settings (odkazy, výbor, klubovny…). */
export function newItemId() {
  return Math.random().toString(36).slice(2, 10);
}
