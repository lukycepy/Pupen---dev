'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { smallButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { useToast } from '@/app/context/ToastContext';
import type { Summary } from '@/lib/analytics-server';
import { authFetch } from '@/lib/auth-fetch';
import { fmt } from '@/lib/format';
import { downloadWithAuth } from '@/lib/office-client';
import { useAdminErrorMessage } from '../useAdminErrorMessage';
import { EditorCard, StatusPill } from './editor';
import FinForm, { type Values } from './FinForm';
import { LoadError, Loading, formatDateTime } from './shared';

type Experiment = { enabled: boolean; a_cs: string; a_en: string; a_href: string; b_cs: string; b_en: string; b_href: string };
type RoadmapRow = { id: string; title_cs: string; title_en: string; note_cs: string; note_en: string; phase: 'mvp' | 'v15' | 'v2'; status: 'planned' | 'doing' | 'done'; done_on: string | null; is_public: boolean };
type Data = {
  summary: Summary;
  feedback: { id: string; rating: number; body: string; path: string; created_at: string }[];
  errors: { signature: string; message: string; path: string; hits: number; last_seen: string }[];
  roadmap: RoadmapRow[];
  owners: { module_key: string; user_id: string }[];
  modules: { module_key: string; visibility: string }[];
  people: { id: string; name: string }[];
  config: { experiment: Experiment; share_token: string | null; debug_until: string | null };
  push: boolean;
  system: { node: string; next: string; latency: number; uptime: number; counts: [string, number | null][]; slow: { query: string; calls: number; mean_ms: number }[]; cron: { job: string; last: string | null; ok: boolean | null }[] };
};

const SECTIONS = ['overview', 'people', 'web', 'roadmap', 'system'] as const;
const box = 'space-y-2 rounded-xl border-2 border-black p-3 text-sm font-medium text-black dark:border-white dark:text-white';
const input = 'mt-1 w-full rounded-xl border-2 border-black bg-white px-3 py-2 text-sm font-medium dark:border-white dark:bg-black';

function Bars({ rows, empty }: { rows: [string, number][]; empty: string }) {
  const max = Math.max(1, ...rows.map(([, n]) => n));
  if (!rows.length) return <p className="text-sm text-black dark:text-white">{empty}</p>;
  return (
    <ul className="space-y-1 text-sm font-medium text-black dark:text-white">
      {rows.map(([label, n]) => (
        <li key={label}>
          <div className="flex justify-between gap-2"><span className="break-all">{label}</span><strong>{n}</strong></div>
          <div aria-hidden="true" className="h-2 rounded-full bg-green-600 dark:bg-green-500" style={{ width: `${(n / max) * 100}%` }} />
        </li>
      ))}
    </ul>
  );
}

export default function AnalyticsTab({ canEdit }: { canEdit: boolean }) {
  const t = useDictionary().admin.analytics;
  const moduleNames = useDictionary().admin.moduleNames as Record<string, string>;
  const lang = useLang();
  const errorMessage = useAdminErrorMessage();
  const { showToast } = useToast();
  const client = useQueryClient();
  const [section, setSection] = useState<(typeof SECTIONS)[number]>('overview');
  const [days, setDays] = useState(90);
  const query = useQuery({ queryKey: ['admin', 'analytics', days], queryFn: () => authFetch<Data>(`/api/admin/analytics?days=${days}`) });
  const mutation = useMutation({
    mutationFn: (body: unknown) => authFetch<{ count?: number }>('/api/admin/analytics', { method: 'POST', body: JSON.stringify(body) }),
    onSuccess: (r) => {
      showToast(r.count === undefined ? t.saved : fmt(t.pushed, { n: r.count }), 'success');
      void client.invalidateQueries({ queryKey: ['admin', 'analytics'] });
    },
    onError: (e) => showToast(errorMessage(e), 'error'),
  });
  if (query.isPending) return <Loading />;
  if (query.isError) return <LoadError message={errorMessage(query.error)} onRetry={() => void query.refetch()} />;
  const d = query.data;
  const s = d.summary;
  const busy = mutation.isPending;
  const post = (body: unknown) => mutation.mutate(body);
  const num = (v: number | null) => (v === null ? '—' : String(v));
  const groups = (list: { label: string; count: number }[]): [string, number][] => list.map((g) => [g.label === '*' ? t.other : g.label, g.count]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-2">
        {SECTIONS.map((x) => (
          <button key={x} type="button" aria-pressed={section === x} className={`${smallButtonClass} ${section === x ? 'ring-2 ring-green-500' : ''}`} onClick={() => setSection(x)}>{t.sections[x]}</button>
        ))}
        <select aria-label={t.period} value={days} onChange={(e) => setDays(Number(e.target.value))} className="rounded-xl border-2 border-black bg-white px-2 text-sm font-bold dark:border-white dark:bg-black dark:text-white">
          {[30, 90, 365].map((n) => <option key={n} value={n}>{fmt(t.days, { n })}</option>)}
        </select>
        <button type="button" className={smallButtonClass} onClick={() => void downloadWithAuth(`/api/admin/analytics/pdf?days=${days}`, 'analytika.pdf')}>PDF</button>
      </div>

      {section === 'overview' ? (
        <>
          <EditorCard title={t.funnel}>
            <Bars empty={t.nothing} rows={[[t.funnelSteps.views, s.funnel.eventViews], [t.funnelSteps.clicks, s.funnel.clicks], [t.funnelSteps.registrations, s.funnel.registrations], [t.funnelSteps.attended, s.funnel.attended]]} />
          </EditorCard>
          <EditorCard title={t.recruitment}>
            <p className={box}>{fmt(t.recruitmentRow, { views: s.recruitment.views, accounts: s.recruitment.accounts })}</p>
          </EditorCard>
          <EditorCard title={t.pages}><Bars empty={t.nothing} rows={s.pages} /></EditorCard>
          <EditorCard title={t.sources}><Bars empty={t.nothing} rows={s.sources} /><Bars empty={t.nothing} rows={s.campaigns} /></EditorCard>
        </>
      ) : null}

      {section === 'people' ? (
        <>
          <EditorCard title={t.retention}><Bars empty={t.nothing} rows={[[t.retentionSteps.one, s.retention[0]], [t.retentionSteps.two, s.retention[1]], [t.retentionSteps.three, s.retention[2]]]} /></EditorCard>
          <EditorCard title={t.slots}>
            <Bars empty={t.nothing} rows={s.slots.map((x) => [`${t.weekdays.split(',')[x.day]} ${x.hour}:00 (${x.events}×)`, x.average])} />
          </EditorCard>
          <EditorCard title={t.demography} hint={t.demographyHint}>
            <Bars empty={t.tooFew} rows={groups(s.studyYears)} />
            <Bars empty={t.tooFew} rows={groups(s.programs)} />
          </EditorCard>
        </>
      ) : null}

      {section === 'web' ? (
        <>
          <EditorCard title={t.vitals}>
            <p className={box}>LCP {num(s.vitals.lcp)} ms · CLS {num(s.vitals.cls)} · INP {num(s.vitals.inp)} ms</p>
          </EditorCard>
          <EditorCard title={t.experiment}>
            <Bars empty={t.nothing} rows={s.experiment.map((v) => [fmt(t.experimentRow, { variant: v.variant.toUpperCase(), views: v.views }), v.clicks])} />
            {canEdit ? (
              <FinForm
                key={JSON.stringify(d.config.experiment)}
                busy={busy}
                submit={t.save}
                initial={d.config.experiment as unknown as Values}
                fields={[{ key: 'enabled', label: t.enabled, type: 'check' }, ...(['a_cs', 'a_en', 'a_href', 'b_cs', 'b_en', 'b_href'] as const).map((k) => ({ key: k, label: t.experimentFields[k] }))]}
                onSubmit={(v) => post({ action: 'experiment', experiment: v })}
              />
            ) : null}
          </EditorCard>
          <EditorCard title={t.feedback}>
            {d.feedback.length ? null : <p className="text-sm text-black dark:text-white">{t.nothing}</p>}
            {d.feedback.map((f) => <p key={f.id} className={box}>{f.rating}/5 · {formatDateTime(f.created_at, lang)} · {f.path}<br />{f.body}</p>)}
          </EditorCard>
          <EditorCard title={t.push}>
            {d.push ? null : <p className={box}>{t.pushMissing}</p>}
            {canEdit && d.push ? (
              <FinForm busy={busy} submit={t.pushSend} initial={{ title: '', body: '', url: '', interest: null }} fields={[{ key: 'interest', label: t.pushFields.interest, type: 'select', options: [{ value: '', label: t.pushFields.everyone }, ...(['party', 'lecture', 'charity', 'volunteer'] as const).map((k) => ({ value: k, label: t.pushFields.interests[k] }))] }, { key: 'title', label: t.pushFields.title }, { key: 'body', label: t.pushFields.body }, { key: 'url', label: t.pushFields.url }]} onSubmit={(v, reset) => { if (window.confirm(t.pushConfirm)) { post({ action: 'push', ...v }); reset(); } }} />
            ) : null}
          </EditorCard>
          <EditorCard title={t.share}>
            <p className="text-sm text-black dark:text-white">{t.shareHint}</p>
            {d.config.share_token ? <input readOnly aria-label={t.share} className={input} onFocus={(e) => e.target.select()} value={`https://pupen.org/${lang}/zdravi-spolku/${d.config.share_token}`} /> : null}
            {canEdit ? <button type="button" className={smallButtonClass} disabled={busy} onClick={() => post({ action: 'share', enabled: !d.config.share_token })}>{d.config.share_token ? t.shareOff : t.shareOn}</button> : null}
          </EditorCard>
        </>
      ) : null}

      {section === 'roadmap' ? <Roadmap rows={d.roadmap} canEdit={canEdit} busy={busy} post={post} /> : null}

      {section === 'system' ? (
        <>
          <EditorCard title={t.system}>
            <p className={box}>Node {d.system.node} · Next {d.system.next} · {fmt(t.latency, { n: d.system.latency })} · {fmt(t.uptime, { n: Math.round(d.system.uptime / 3600) })}</p>
            <Bars empty={t.nothing} rows={d.system.counts.map(([k, n]) => [k, n ?? 0])} />
            {d.system.cron.map((c) => (
              <p key={c.job} className="flex flex-wrap items-center gap-2 text-sm text-black dark:text-white">
                <StatusPill tone={c.ok === null ? 'neutral' : c.ok ? 'green' : 'red'}>{c.job}</StatusPill>
                {c.last ? formatDateTime(c.last, lang) : t.never}
              </p>
            ))}
            {canEdit ? <button type="button" className={smallButtonClass} disabled={busy} onClick={() => post({ action: 'debug', enabled: true })}>{t.debug}</button> : null}
            {d.config.debug_until ? <p className="text-sm text-black dark:text-white">{fmt(t.debugUntil, { date: formatDateTime(d.config.debug_until, lang) })}</p> : null}
            <Link href={`/${lang}/admin/komponenty`} className={smallButtonClass}>{t.components}</Link>
          </EditorCard>
          <EditorCard title={t.slowQueries}>
            {d.system.slow.length ? null : <p className="text-sm text-black dark:text-white">{t.nothing}</p>}
            {d.system.slow.map((q, i) => <p key={i} className={box}><span>{q.mean_ms} ms · {q.calls}×</span><code className="block break-all text-xs">{q.query}</code></p>)}
          </EditorCard>
          <EditorCard title={t.errors}>
            {d.errors.length ? null : <p className="text-sm text-black dark:text-white">{t.nothing}</p>}
            {d.errors.map((e) => (
              <div key={e.signature} className={box}>
                <p className="break-all">{e.hits}× · {formatDateTime(e.last_seen, lang)} · {e.path}<br />{e.message}</p>
                {canEdit ? <button type="button" className={smallButtonClass} onClick={() => post({ action: 'error_clear', signature: e.signature })}>{t.resolve}</button> : null}
              </div>
            ))}
          </EditorCard>
          <EditorCard title={t.adoption} hint={t.adoptionHint}>
            <Bars empty={t.nothing} rows={s.adoption} />
            {d.modules.map((m) => (
              <label key={m.module_key} className="flex flex-wrap items-center justify-between gap-2 text-sm font-bold text-black dark:text-white">
                <span>{moduleNames[m.module_key] ?? m.module_key} · {m.visibility}</span>
                <select disabled={!canEdit || busy} value={d.owners.find((o) => o.module_key === m.module_key)?.user_id ?? ''} onChange={(e) => post({ action: 'owner', module_key: m.module_key, user_id: e.target.value || null })} className="rounded-xl border-2 border-black bg-white px-2 py-1 dark:border-white dark:bg-black">
                  <option value="">{t.noOwner}</option>
                  {d.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </label>
            ))}
          </EditorCard>
        </>
      ) : null}
    </div>
  );
}

const EMPTY: Values = { title_cs: '', title_en: '', note_cs: '', note_en: '', phase: 'mvp', status: 'planned', done_on: null, is_public: false };

function Roadmap({ rows, canEdit, busy, post }: { rows: RoadmapRow[]; canEdit: boolean; busy: boolean; post: (b: unknown) => void }) {
  const t = useDictionary().admin.analytics;
  const [edit, setEdit] = useState<{ id?: string; values: Values } | null>(null);
  return (
    <EditorCard title={t.sections.roadmap}>
      {canEdit ? (
        <FinForm
          key={edit?.id ?? 'new'}
          busy={busy}
          submit={t.save}
          cancel={t.cancel}
          onCancel={edit ? () => setEdit(null) : undefined}
          initial={edit?.values ?? EMPTY}
          fields={[
            { key: 'title_cs', label: t.roadmapFields.title_cs },
            { key: 'title_en', label: t.roadmapFields.title_en },
            { key: 'note_cs', label: t.roadmapFields.note_cs, type: 'textarea' },
            { key: 'note_en', label: t.roadmapFields.note_en, type: 'textarea' },
            { key: 'phase', label: t.roadmapFields.phase, type: 'select', options: (['mvp', 'v15', 'v2'] as const).map((v) => ({ value: v, label: t.phases[v] })) },
            { key: 'status', label: t.roadmapFields.status, type: 'select', options: (['planned', 'doing', 'done'] as const).map((v) => ({ value: v, label: t.statuses[v] })) },
            { key: 'done_on', label: t.roadmapFields.done_on, type: 'date' },
            { key: 'is_public', label: t.roadmapFields.is_public, type: 'check' },
          ]}
          onSubmit={(v, reset) => {
            post({ action: 'roadmap', id: edit?.id, row: { ...v, phase: v.phase ?? 'mvp', status: v.status ?? 'planned' } });
            reset();
            setEdit(null);
          }}
        />
      ) : null}
      {rows.map((r) => (
        <div key={r.id} className={`${box} flex flex-wrap items-center justify-between`}>
          <span>{t.phases[r.phase]} · {t.statuses[r.status]} · <strong>{r.title_cs}</strong></span>
          {canEdit ? (
            <span className="flex gap-2">
              <button type="button" className={smallButtonClass} onClick={() => { const { id, ...values } = r; setEdit({ id, values: Object.fromEntries(Object.keys(EMPTY).map((k) => [k, (values as unknown as Values)[k]])) }); }}>{t.edit}</button>
              <button type="button" className={smallButtonClass} onClick={() => window.confirm(t.deleteConfirm) && post({ action: 'roadmap_delete', id: r.id })}>{t.delete}</button>
            </span>
          ) : null}
        </div>
      ))}
    </EditorCard>
  );
}
