'use client';

import AiMedia from './AiMedia';
import React, { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Notice from '@/app/components/ui/Notice';
import { inputClass, labelClass, primaryButtonClass, smallButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { useToast } from '@/app/context/ToastContext';
import { FEATURES, type AiConfig, type Feature } from '@/lib/ai';
import { authFetch } from '@/lib/auth-fetch';
import { fmt } from '@/lib/format';
import { useAdminErrorMessage } from '../useAdminErrorMessage';
import { EditorCard } from './editor';
import FinForm, { type Values } from './FinForm';
import { LoadError, Loading, formatDateTime } from './shared';

type Knowledge = { id: string; title: string; body: string; url: string; audience: 'public' | 'members' };
type Data = { config: AiConfig; models: string[]; configured: boolean; killed: boolean; admin: boolean; knowledge: Knowledge[]; usage: { feature: string; model: string; count: number; tokens: number; ms: number }[]; chats: { question: string; answer: string; at: string }[] };
type Insights = {
  calendar: { duplicates: { day: string; a: string; b: string }[]; dates: { day: string; conflicts: number }[]; predictions: { title: string; day: string; expected: number; basis: number }[] } | null;
  finance: { anomalies: { day: string; kind: 'large' | 'duplicate' | 'budget'; text: string }[]; budgets: { type: string; median: number; count: number }[] } | null;
  volunteers: { event: string; role: string; people: string[] }[] | null;
};

const SECTIONS = ['assistant', 'insights', 'knowledge', 'settings'] as const;
const box = 'space-y-1 rounded-xl border-2 border-black p-3 text-sm font-medium text-black dark:border-white dark:text-white';
const EMPTY: Values = { title: '', body: '', url: '', audience: 'public' };

export default function AiTab({ canEdit }: { canEdit: boolean }) {
  const t = useDictionary().admin.ai;
  const lang = useLang();
  const errorMessage = useAdminErrorMessage();
  const { showToast } = useToast();
  const client = useQueryClient();
  const [section, setSection] = useState<(typeof SECTIONS)[number]>('assistant');
  const [edit, setEdit] = useState<{ id?: string; values: Values } | null>(null);
  const query = useQuery({ queryKey: ['admin', 'ai'], queryFn: () => authFetch<Data>('/api/admin/ai') });
  const insights = useQuery({ queryKey: ['admin', 'ai', 'insights'], queryFn: () => authFetch<Insights>('/api/admin/ai?insights=1'), enabled: section === 'insights' });
  const mutation = useMutation({
    mutationFn: (body: unknown) => authFetch('/api/admin/ai', { method: 'POST', body: JSON.stringify(body) }),
    onSuccess: () => {
      showToast(t.saved, 'success');
      void client.invalidateQueries({ queryKey: ['admin', 'ai'] });
    },
    onError: (e) => showToast(errorMessage(e), 'error'),
  });
  if (query.isPending) return <Loading />;
  if (query.isError) return <LoadError message={errorMessage(query.error)} onRetry={() => void query.refetch()} />;
  const d = query.data;
  const busy = mutation.isPending;
  const post = (body: unknown) => mutation.mutate(body);
  const saveConfig = (patch: Partial<AiConfig>) => post({ action: 'config', ...d.config, ...patch });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-2">
        {SECTIONS.map((s) => <button key={s} type="button" aria-pressed={section === s} className={`${smallButtonClass} ${section === s ? 'ring-2 ring-green-500' : ''}`} onClick={() => setSection(s)}>{t.sections[s]}</button>)}
        <Link href={`/${lang}/pomocnik`} className={smallButtonClass}>{t.openChat}</Link>
      </div>
      {d.killed ? <Notice tone="error">{t.killed}</Notice> : null}
      {!d.configured ? <Notice tone="info">{t.notConfigured}</Notice> : null}
      {d.configured && !d.config.enabled ? <Notice tone="info">{t.off}</Notice> : null}

      {section === 'assistant' ? <Assistant canRun={canEdit && d.configured && d.config.enabled && !d.killed} /> : null}
      {section === 'assistant' ? <AiMedia canRun={canEdit && d.config.enabled && !d.killed} /> : null}

      {section === 'insights' ? (
        insights.data ? (
          <>
            {insights.data.calendar ? (
              <EditorCard title={t.calendarInsights}>
                <div className={box}>
                  <strong>{t.duplicates}</strong>
                  {insights.data.calendar.duplicates.map((x, i) => <p key={i}>{x.day}: {x.a} ↔ {x.b}</p>)}
                  {insights.data.calendar.duplicates.length ? null : <p>{t.nothing}</p>}
                </div>
                <div className={box}>
                  <strong>{t.freeDates}</strong>
                  {insights.data.calendar.dates.map((x) => <p key={x.day}>{x.day} · {fmt(t.conflicts, { n: x.conflicts })}</p>)}
                </div>
                <div className={box}>
                  <strong>{t.predictions}</strong>
                  {insights.data.calendar.predictions.map((x, i) => <p key={i}>{x.day} · {x.title}: {fmt(t.expected, { n: x.expected, basis: x.basis })}</p>)}
                  {insights.data.calendar.predictions.length ? null : <p>{t.nothing}</p>}
                </div>
              </EditorCard>
            ) : null}
            {insights.data.finance ? (
              <EditorCard title={t.financeInsights}>
                <div className={box}>
                  <strong>{t.anomalies}</strong>
                  {insights.data.finance.anomalies.map((x, i) => <p key={i}>{t.anomaly[x.kind]} {x.day} · {x.text}</p>)}
                  {insights.data.finance.anomalies.length ? null : <p>{t.nothing}</p>}
                </div>
                <div className={box}>
                  <strong>{t.budgetHint}</strong>
                  {insights.data.finance.budgets.map((x) => <p key={x.type}>{x.type}: {x.median} Kč ({x.count}×)</p>)}
                  {insights.data.finance.budgets.length ? null : <p>{t.nothing}</p>}
                </div>
              </EditorCard>
            ) : null}
            {insights.data.volunteers ? (
              <EditorCard title={t.volunteers}>
                {insights.data.volunteers.map((x, i) => <p key={i} className={box}>{x.event} · {x.role}: {x.people.join(', ')}</p>)}
                {insights.data.volunteers.length ? null : <p className={box}>{t.nothing}</p>}
              </EditorCard>
            ) : null}
          </>
        ) : insights.isError ? <LoadError message={errorMessage(insights.error)} onRetry={() => void insights.refetch()} /> : <Loading />
      ) : null}

      {section === 'knowledge' ? (
        <EditorCard title={t.sections.knowledge} hint={t.knowledgeHint}>
          {canEdit ? (
            <FinForm key={edit?.id ?? 'new'} busy={busy} submit={t.save} cancel={t.cancel} onCancel={edit ? () => setEdit(null) : undefined} initial={edit?.values ?? EMPTY}
              fields={[{ key: 'title', label: t.fields.title }, { key: 'body', label: t.fields.body, type: 'textarea' }, { key: 'url', label: t.fields.url }, { key: 'audience', label: t.fields.audience, type: 'select', options: [{ value: 'public', label: t.audience.public }, { value: 'members', label: t.audience.members }] }]}
              onSubmit={(v, reset) => { post({ action: 'knowledge', id: edit?.id, title: v.title, body: v.body, url: v.url ?? '', audience: v.audience ?? 'public' }); reset(); setEdit(null); }} />
          ) : null}
          {d.knowledge.map((k) => (
            <div key={k.id} className={`${box} flex flex-wrap items-center justify-between gap-2`}>
              <span>{k.title} · {t.audience[k.audience]}</span>
              {canEdit ? (
                <span className="flex gap-2">
                  <button type="button" className={smallButtonClass} onClick={() => setEdit({ id: k.id, values: { title: k.title, body: k.body, url: k.url, audience: k.audience } })}>{t.edit}</button>
                  <button type="button" className={smallButtonClass} disabled={busy} onClick={() => window.confirm(t.deleteConfirm) && post({ action: 'delete', id: k.id })}>{t.delete}</button>
                </span>
              ) : null}
            </div>
          ))}
        </EditorCard>
      ) : null}

      {section === 'settings' ? (
        <>
          <EditorCard title={t.sections.settings} hint={t.settingsHint}>
            {(['enabled', 'chat_public'] as const).map((key) => (
              <label key={key} className="flex gap-2 text-sm font-bold text-black dark:text-white"><input type="checkbox" checked={d.config[key]} disabled={busy || !d.admin} onChange={(e) => saveConfig({ [key]: e.target.checked })} />{t.fields[key]}</label>
            ))}
            {d.admin ? (
              <FinForm key={`${d.config.daily_limit}:${d.config.user_limit}`} busy={busy} submit={t.save} initial={{ daily_limit: d.config.daily_limit, user_limit: d.config.user_limit }} fields={[{ key: 'daily_limit', label: t.fields.daily_limit, type: 'number' }, { key: 'user_limit', label: t.fields.user_limit, type: 'number' }]} onSubmit={(v) => saveConfig({ daily_limit: Number(v.daily_limit), user_limit: Number(v.user_limit) })} />
            ) : null}
            {d.admin && d.models.length > 1 ? [...Object.keys(FEATURES), 'chat'].map((f) => (
              <label key={f} className={labelClass}>{(t.features as Record<string, string>)[f]}
                <select className={inputClass} value={d.config.models[f] ?? ''} onChange={(e) => saveConfig({ models: { ...d.config.models, [f]: e.target.value } })}>
                  <option value="">{t.defaultModel}</option>
                  {d.models.map((m) => <option key={m} value={m}>{m}</option>)}
                </select>
              </label>
            )) : null}
          </EditorCard>
          <EditorCard title={t.usage}>
            {d.usage.map((u) => <p key={`${u.feature}${u.model}`} className="text-sm text-black dark:text-white">{(t.features as Record<string, string>)[u.feature]} · {u.model}: {fmt(t.usageRow, { n: u.count, tokens: u.tokens, s: Math.round(u.ms / 1000 / Math.max(1, u.count)) })}</p>)}
            {d.usage.length ? null : <p className={box}>{t.nothing}</p>}
          </EditorCard>
          {d.admin ? (
            <EditorCard title={t.chatLog}>
              {d.chats.map((c, i) => <div key={i} className={box}><p>{formatDateTime(c.at, lang)} · <strong>{c.question}</strong></p><p>{c.answer}</p></div>)}
              {d.chats.length ? null : <p className={box}>{t.nothing}</p>}
            </EditorCard>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

function Assistant({ canRun }: { canRun: boolean }) {
  const t = useDictionary().admin.ai;
  const errorMessage = useAdminErrorMessage();
  const { showToast } = useToast();
  const [feature, setFeature] = useState<Feature>('improve');
  const [input, setInput] = useState('');
  const [sourceType, setSourceType] = useState('');
  const [sourceId, setSourceId] = useState('');
  const [output, setOutput] = useState('');
  const [busy, setBusy] = useState(false);
  const sources = FEATURES[feature].sources as readonly string[];
  const needsRecord = !!sourceType && sourceType !== 'history' && sourceType !== 'news';
  const records = useQuery({ queryKey: ['admin', 'ai', 'source', sourceType], queryFn: () => authFetch<{ records: { id: string; label: string }[] }>(`/api/admin/ai?source=${sourceType}`), enabled: needsRecord, retry: false });

  const run = async () => {
    setBusy(true);
    setOutput('');
    try {
      const source = sourceType ? { type: sourceType, id: sourceId || null } : null;
      const { id } = await authFetch<{ id: string }>('/api/admin/ai', { method: 'POST', body: JSON.stringify({ action: 'run', feature, input, source }) });
      for (let i = 0; i < 120; i++) {
        const job = await authFetch<{ status: string; output: string }>(`/api/admin/ai?job=${id}`);
        if (job.status === 'done') return setOutput(job.output);
        if (job.status === 'error') break;
        await new Promise((r) => setTimeout(r, 2500));
      }
      showToast(t.failed, 'error');
    } catch (e) {
      showToast(errorMessage(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  const readPdf = async (file: File) => {
    const form = new FormData();
    form.set('file', file);
    try {
      const { text } = await authFetch<{ text: string }>('/api/admin/ai', { method: 'POST', body: form });
      setInput((old) => (old ? `${old}\n=====\n${text}` : text));
    } catch (e) {
      showToast(errorMessage(e), 'error');
    }
  };

  return (
    <EditorCard title={t.sections.assistant} hint={t.assistantHint}>
      <label className={labelClass}>{t.feature}
        <select className={inputClass} value={feature} onChange={(e) => { setFeature(e.target.value as Feature); setSourceType(''); setSourceId(''); setOutput(''); }}>
          {(Object.keys(FEATURES) as Feature[]).map((f) => <option key={f} value={f}>{t.features[f]}</option>)}
        </select>
      </label>
      {sources.length ? (
        <div className="grid gap-2 sm:grid-cols-2">
          <label className={labelClass}>{t.source}
            <select className={inputClass} value={sourceType} onChange={(e) => { setSourceType(e.target.value); setSourceId(''); }}>
              <option value="">{t.noSource}</option>
              {sources.map((s) => <option key={s} value={s}>{(t.sources as Record<string, string>)[s]}</option>)}
            </select>
          </label>
          {needsRecord ? (
            <label className={labelClass}>{t.record}
              <select className={inputClass} value={sourceId} onChange={(e) => setSourceId(e.target.value)}>
                <option value="">—</option>
                {records.data?.records.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
              </select>
            </label>
          ) : null}
        </div>
      ) : null}
      <label className={labelClass}>{t.input}<textarea rows={6} maxLength={24000} value={input} onChange={(e) => setInput(e.target.value)} className={inputClass} /></label>
      <label className={labelClass}>{t.pdf}<input type="file" accept="application/pdf" className="block text-sm" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void readPdf(f); }} /></label>
      <button type="button" className={primaryButtonClass} disabled={!canRun || busy || (needsRecord && !sourceId) || (!input.trim() && !sourceType)} onClick={() => void run()}>{busy ? t.working : t.run}</button>
      {output ? (
        <div className="space-y-2 rounded-xl border-2 border-green-600 p-3">
          <p className="text-xs font-extrabold text-black dark:text-white">{t.generated}</p>
          <textarea rows={14} value={output} onChange={(e) => setOutput(e.target.value)} aria-label={t.generated} className={inputClass} />
          <button type="button" className={smallButtonClass} onClick={() => void navigator.clipboard.writeText(output).then(() => showToast(t.copied, 'success'))}>{t.copy}</button>
        </div>
      ) : null}
    </EditorCard>
  );
}
