'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { inputClass, labelClass, smallButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { useToast } from '@/app/context/ToastContext';
import { authFetch } from '@/lib/auth-fetch';
import { AUTOMATIONS, RULE_ACTIONS, RULE_TRIGGERS, type AutomationConfig, type AutomationKey, type Rule } from '@/lib/automation';
import { downloadWithAuth } from '@/lib/office-client';
import { useAdminErrorMessage } from '../useAdminErrorMessage';
import { EditorCard, StatusPill } from './editor';
import { LoadError, Loading, formatDateTime } from './shared';

type Data = { config: AutomationConfig; cron: { job: string; last: string | null; ok: boolean | null }[]; waiting: number; exports: string[]; canRun: boolean };

const box = 'space-y-2 rounded-xl border-2 border-black p-3 text-sm font-medium text-black dark:border-white dark:text-white';

export default function AutomationTab({ canEdit }: { canEdit: boolean }) {
  const t = useDictionary().admin.automation;
  const lang = useLang();
  const errorMessage = useAdminErrorMessage();
  const { showToast } = useToast();
  const client = useQueryClient();
  const query = useQuery({ queryKey: ['admin', 'automation'], queryFn: () => authFetch<Data>('/api/admin/automation') });
  const mutation = useMutation({
    mutationFn: (body: unknown) => authFetch<{ ok: boolean }>('/api/admin/automation', { method: 'POST', body: JSON.stringify(body) }),
    onSuccess: (r) => {
      showToast(r.ok ? t.saved : t.failed, r.ok ? 'success' : 'error');
      void client.invalidateQueries({ queryKey: ['admin', 'automation'] });
    },
    onError: (e) => showToast(errorMessage(e), 'error'),
  });
  if (query.isPending) return <Loading />;
  if (query.isError) return <LoadError message={errorMessage(query.error)} onRetry={() => void query.refetch()} />;
  const d = query.data;
  const editable = canEdit && d.canRun;
  const busy = mutation.isPending;

  return (
    <div className="space-y-6">
      <EditorCard title={t.jobsTitle} hint={t.jobsHint}>
        {AUTOMATIONS.map((key) => (
          <Job key={`${key}:${JSON.stringify(d.config.jobs[key])}`} name={key} initial={d.config.jobs[key]} editable={editable} busy={busy} onSave={(v) => mutation.mutate({ action: 'job', key, ...v })} />
        ))}
        {d.waiting ? <p className="text-sm font-bold text-black dark:text-white">{t.waiting}: {d.waiting}</p> : null}
      </EditorCard>
      <Rules key={JSON.stringify(d.config.rules)} initial={d.config.rules} editable={editable} busy={busy} onSave={(rules) => mutation.mutate({ action: 'rules', rules })} />
      <EditorCard title={t.cronTitle}>
        {d.cron.map((c) => (
          <p key={c.job} className="flex flex-wrap items-center gap-2 text-sm text-black dark:text-white">
            <StatusPill tone={c.ok === null ? 'neutral' : c.ok ? 'green' : 'red'}>{c.job}</StatusPill>
            {c.last ? formatDateTime(c.last, lang) : t.never}
            {editable ? <button type="button" className={smallButtonClass} disabled={busy} onClick={() => window.confirm(t.runConfirm) && mutation.mutate({ action: 'run', job: c.job })}>{t.run}</button> : null}
          </p>
        ))}
      </EditorCard>
      {d.canRun ? (
        <EditorCard title={t.exportsTitle}>
          {d.exports.length ? null : <p className="text-sm text-black dark:text-white">{t.nothing}</p>}
          {d.exports.map((name) => (
            <button key={name} type="button" className={smallButtonClass} onClick={() => void downloadWithAuth(`/api/admin/automation?file=${encodeURIComponent(name)}`, name)}>{name}</button>
          ))}
        </EditorCard>
      ) : null}
      {canEdit ? <Docx /> : null}
    </div>
  );
}

function Job({ name, initial, editable, busy, onSave }: { name: AutomationKey; initial?: { enabled: boolean; value: string }; editable: boolean; busy: boolean; onSave: (v: { enabled: boolean; value: string }) => void }) {
  const t = useDictionary().admin.automation;
  const [enabled, setEnabled] = useState(initial?.enabled ?? false);
  const [value, setValue] = useState(initial?.value ?? '');
  const param = (t.params as Partial<Record<AutomationKey, string>>)[name];
  return (
    <div className={box}>
      <label className="flex gap-2 font-bold">
        <input type="checkbox" checked={enabled} disabled={!editable} onChange={(e) => setEnabled(e.target.checked)} />
        {t.jobs[name]}
      </label>
      {param ? <label className={labelClass}>{param}<textarea className={inputClass} rows={2} maxLength={4000} disabled={!editable} value={value} onChange={(e) => setValue(e.target.value)} /></label> : null}
      {editable ? <button type="button" className={smallButtonClass} disabled={busy} onClick={() => onSave({ enabled, value })}>{t.save}</button> : null}
    </div>
  );
}

function Rules({ initial, editable, busy, onSave }: { initial: Rule[]; editable: boolean; busy: boolean; onSave: (rules: Rule[]) => void }) {
  const t = useDictionary().admin.automation;
  const [rules, setRules] = useState(initial);
  const change = (i: number, patch: Partial<Rule>) => setRules(rules.map((r, n) => (n === i ? { ...r, ...patch } : r)));
  return (
    <EditorCard title={t.rulesTitle} hint={t.rulesHint}>
      {rules.map((r, i) => (
        <div key={i} className={box}>
          <label className={labelClass}>{t.when}
            <select className={inputClass} disabled={!editable} value={r.trigger} onChange={(e) => change(i, { trigger: e.target.value as Rule['trigger'] })}>
              {RULE_TRIGGERS.map((x) => <option key={x} value={x}>{t.triggers[x]}</option>)}
            </select>
          </label>
          <label className={labelClass}>{t.then}
            <select className={inputClass} disabled={!editable} value={r.action} onChange={(e) => change(i, { action: e.target.value as Rule['action'] })}>
              {RULE_ACTIONS.map((x) => <option key={x} value={x}>{t.actions[x]}</option>)}
            </select>
          </label>
          <label className={labelClass}>{t.text}<input className={inputClass} maxLength={200} disabled={!editable} value={r.text} onChange={(e) => change(i, { text: e.target.value })} /></label>
          {r.action === 'email' ? <label className={labelClass}>{t.to}<input className={inputClass} maxLength={500} disabled={!editable} value={r.to} onChange={(e) => change(i, { to: e.target.value })} /></label> : null}
          {editable ? <button type="button" className={smallButtonClass} onClick={() => setRules(rules.filter((_, n) => n !== i))}>{t.remove}</button> : null}
        </div>
      ))}
      {editable ? (
        <div className="flex gap-2">
          <button type="button" className={smallButtonClass} disabled={rules.length >= 20} onClick={() => setRules([...rules, { trigger: 'event_created', action: 'task', text: '', to: '' }])}>{t.add}</button>
          <button type="button" className={smallButtonClass} disabled={busy || rules.some((r) => !r.text.trim())} onClick={() => onSave(rules)}>{t.save}</button>
        </div>
      ) : null}
    </EditorCard>
  );
}

function Docx() {
  const t = useDictionary().admin.automation;
  const errorMessage = useAdminErrorMessage();
  const { showToast } = useToast();
  const [markdown, setMarkdown] = useState('');
  const convert = async (file: File) => {
    const form = new FormData();
    form.set('file', file);
    try {
      setMarkdown((await authFetch<{ markdown: string }>('/api/admin/automation/docx', { method: 'POST', body: form })).markdown);
    } catch (e) {
      showToast(errorMessage(e), 'error');
    }
  };
  return (
    <EditorCard title={t.docxTitle} hint={t.docxHint}>
      <input type="file" accept=".docx" aria-label={t.docxTitle} className="text-sm text-black dark:text-white" onChange={(e) => e.target.files?.[0] && void convert(e.target.files[0])} />
      {markdown ? <textarea readOnly rows={12} aria-label="Markdown" className={inputClass} value={markdown} onFocus={(e) => e.target.select()} /> : null}
    </EditorCard>
  );
}
