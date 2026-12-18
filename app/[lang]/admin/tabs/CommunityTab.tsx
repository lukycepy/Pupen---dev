'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { inputClass, labelClass, smallButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary } from '@/app/context/DictionaryContext';
import { useToast } from '@/app/context/ToastContext';
import { authFetch, authFetchBlob } from '@/lib/auth-fetch';
import { CERT_KINDS, PAGE_KINDS } from '@/lib/community';
import { fmt } from '@/lib/format';
import { downloadWithAuth } from '@/lib/office-client';
import { TEAM_KEYS } from '@/lib/teams';
import { useAdminErrorMessage } from '../useAdminErrorMessage';
import { EditorCard } from './editor';
import FinForm, { type Field, type Values } from './FinForm';
import { LoadError, Loading } from './shared';

type Row = Record<string, string | number | boolean | null> & { id: string };
type Data = { personal: boolean; applications: Row[]; fees: Row[]; hours: Row[]; certs: Row[]; requests: Row[]; goals: Row[]; pages: Row[]; buddies: { user_id: string; buddy_id: string }[]; people: { id: string; name: string; member: boolean }[] };
type Kind = 'fees' | 'hours' | 'certs' | 'requests' | 'goals' | 'pages';

const SECTIONS = ['applications', 'fees', 'activity', 'content', 'import'] as const;
const box = 'flex flex-wrap items-center justify-between gap-2 rounded-xl border-2 border-black p-3 text-sm font-medium text-black dark:border-white dark:text-white';

export default function CommunityTab({ canEdit }: { canEdit: boolean }) {
  const dict = useDictionary();
  const t = dict.admin.community;
  const teamNames = dict.calendar.teams as Record<string, string>;
  const errorMessage = useAdminErrorMessage();
  const { showToast } = useToast();
  const client = useQueryClient();
  const [section, setSection] = useState<(typeof SECTIONS)[number]>('applications');
  const [note, setNote] = useState('');
  const query = useQuery({ queryKey: ['admin', 'community'], queryFn: () => authFetch<Data>('/api/admin/community') });
  const mutation = useMutation({
    mutationFn: (body: unknown) => authFetch('/api/admin/community', { method: 'POST', body: JSON.stringify(body) }),
    onSuccess: () => {
      showToast(t.saved, 'success');
      void client.invalidateQueries({ queryKey: ['admin', 'community'] });
    },
    onError: (e) => showToast(errorMessage(e), 'error'),
  });
  if (query.isPending) return <Loading />;
  if (query.isError) return <LoadError message={errorMessage(query.error)} onRetry={() => void query.refetch()} />;
  const d = query.data;
  const busy = mutation.isPending;
  const post = (body: unknown) => mutation.mutate(body);
  const name = (id: unknown) => d.people.find((p) => p.id === id)?.name ?? '—';
  const members = d.people.filter((p) => p.member).map((p) => ({ value: p.id, label: p.name })).sort((a, b) => a.label.localeCompare(b.label, 'cs'));
  const options = (values: readonly string[], labels: Record<string, string>) => values.map((v) => ({ value: v, label: labels[v] ?? v }));
  const f = t.fields;
  const member: Field = { key: 'user_id', label: f.user_id, type: 'select', options: members };
  const sections = SECTIONS.filter((s) => d.personal || s === 'activity' || s === 'content');
  const active = sections.includes(section) ? section : sections[0];

  const list = (kind: Kind, fields: Field[], empty: Values, label: (r: Row) => string, create = true) => (
    <Crud key={kind} title={t.kinds[kind]} rows={d[kind]} fields={fields} empty={empty} label={label} create={create && canEdit} canEdit={canEdit} busy={busy} onSave={(id, row) => post({ action: 'save', kind, id, row })} onDelete={(id) => post({ action: 'delete', kind, id })} />
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-2">
        {sections.map((s) => <button key={s} type="button" aria-pressed={active === s} className={`${smallButtonClass} ${active === s ? 'ring-2 ring-green-500' : ''}`} onClick={() => setSection(s)}>{t.sections[s]}</button>)}
      </div>

      {active === 'applications' ? (
        <EditorCard title={t.sections.applications}>
          {d.applications.length ? null : <p className="text-sm text-black dark:text-white">{t.nothing}</p>}
          <label className={labelClass}>{t.decisionNote}<input className={inputClass} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} /></label>
          {d.applications.map((a) => (
            <div key={a.id} className={box}>
              <span><strong>{a.full_name}</strong> · <a className="underline" href={`mailto:${a.email}`}>{a.email}</a>{a.phone ? <> · <a className="underline" href={`tel:${String(a.phone).replace(/[^\d+]/g, '')}`}>{a.phone}</a></> : null} · {t.membershipTypes[(a.membership_type === 'external' ? 'external' : 'regular')]}{a.university_email ? ` · ${a.university_email}` : ''} · {a.study_program} · {t.statuses[a.status as 'new']}{a.duplicate ? ` · ${t.duplicate}` : ''}{a.status === 'approved' && !a.linked_at ? ` · ${t.notLinked}` : ''}<br />{a.motivation}</span>
              {d.personal && a.signature_path ? (
                <button type="button" className={smallButtonClass} onClick={() => void authFetchBlob(`/api/admin/community/signature?id=${a.id}`).then((b) => window.open(URL.createObjectURL(b), '_blank', 'noopener')).catch(() => showToast(t.signatureFailed, 'error'))}>{t.signatureView}</button>
              ) : null}
              {d.personal && a.signature_path ? (
                <button type="button" className={smallButtonClass} onClick={() => void downloadWithAuth(`/api/admin/community/signature?id=${a.id}&format=pdf`, `prihlaska-${String(a.id).slice(0, 8)}.pdf`).catch(() => showToast(t.signatureFailed, 'error'))}>{t.applicationPdf}</button>
              ) : null}
              {canEdit && (a.status === 'new' || a.status === 'info') ? (
                <span className="flex gap-2">
                  {(['approved', 'info', 'rejected'] as const).map((status) => (
                    <button key={status} type="button" className={smallButtonClass} disabled={busy} onClick={() => window.confirm(t.decideConfirm) && post({ action: 'decide', id: a.id, status, note })}>{t.decide[status]}</button>
                  ))}
                </span>
              ) : null}
            </div>
          ))}
        </EditorCard>
      ) : null}

      {active === 'fees' ? (
        <>
          {canEdit ? (
            <EditorCard title={t.feesAll}>
              <FinForm busy={busy} submit={t.create} initial={{ period: '', amount: 0, due_on: null }} fields={[{ key: 'period', label: f.period }, { key: 'amount', label: f.amount, type: 'number' }, { key: 'due_on', label: f.due_on, type: 'date' }]} onSubmit={(v, reset) => { post({ action: 'fees_all', period: v.period, amount: Number(v.amount), due_on: v.due_on }); reset(); }} />
            </EditorCard>
          ) : null}
          {list('fees', [member, { key: 'period', label: f.period }, { key: 'amount', label: f.amount, type: 'number' }, { key: 'status', label: f.status, type: 'select', options: options(['unpaid', 'paid', 'exempt'], t.feeStatus) }, { key: 'due_on', label: f.due_on, type: 'date' }], { user_id: null, period: '', amount: 0, status: 'unpaid', due_on: null }, (r) => `${name(r.user_id)} · ${r.period} · ${Number(r.amount)} Kč · ${t.feeStatus[r.status as 'paid']}`)}
        </>
      ) : null}

      {active === 'activity' ? (
        <>
          {d.personal ? list('hours', [member, { key: 'worked_on', label: f.worked_on, type: 'date' }, { key: 'hours', label: f.hours, type: 'number' }, { key: 'note', label: f.note }, { key: 'approved', label: f.approved, type: 'check' }], { user_id: null, worked_on: null, hours: 1, note: '', approved: true }, (r) => `${r.approved ? '✓' : '⧗'} ${name(r.user_id)} · ${r.worked_on} · ${Number(r.hours)} h · ${r.note}`) : null}
          {d.personal ? list('certs', [member, { key: 'kind', label: f.kind, type: 'select', options: options(CERT_KINDS, dict.communityPage.certKinds) }, { key: 'label', label: f.label }, { key: 'valid_until', label: f.valid_until, type: 'date' }, { key: 'verified', label: f.verified, type: 'check' }], { user_id: null, kind: 'isic', label: '', valid_until: null, verified: false }, (r) => `${r.verified ? '✓' : '⧗'} ${name(r.user_id)} · ${dict.communityPage.certKinds[r.kind as 'isic']} ${r.label}`) : null}
          {list('requests', [{ key: 'status', label: f.status, type: 'select', options: options(['new', 'accepted', 'rejected'], dict.communityPage.requestStatus) }, { key: 'reply', label: f.reply }], { status: 'new', reply: '' }, (r) => `${name(r.user_id)} · ${dict.communityPage.requestKinds[r.kind as 'agenda']}: ${r.title} — ${r.body} (${dict.communityPage.requestStatus[r.status as 'new']})`, false)}
          {d.personal && canEdit ? (
            <EditorCard title={t.buddyTitle}>
              <FinForm busy={busy} submit={t.save} initial={{ user_id: null, buddy_id: null }} fields={[member, { key: 'buddy_id', label: f.buddy_id, type: 'select', options: members }]} onSubmit={(v, reset) => { if (v.user_id) post({ action: 'buddy', user_id: v.user_id, buddy_id: v.buddy_id }); reset(); }} />
              {d.buddies.map((b) => <p key={b.user_id} className="text-sm text-black dark:text-white">{name(b.user_id)} → {name(b.buddy_id)}</p>)}
            </EditorCard>
          ) : null}
        </>
      ) : null}

      {active === 'content' ? (
        <>
          {list('pages', [{ key: 'kind', label: f.kind, type: 'select', options: options(PAGE_KINDS, dict.communityPage.pageKinds) }, { key: 'title', label: f.title }, { key: 'body', label: f.body, type: 'textarea' }, { key: 'position', label: f.position, type: 'number' }], { kind: 'wiki', title: '', body: '', position: 0 }, (r) => `${dict.communityPage.pageKinds[r.kind as 'wiki']} · ${r.title}`)}
          {list('goals', [{ key: 'team', label: f.team, type: 'select', options: options(TEAM_KEYS, teamNames) }, { key: 'title', label: f.title }, { key: 'due_on', label: f.due_on, type: 'date' }, { key: 'done', label: f.done, type: 'check' }], { team: 'leadership', title: '', due_on: null, done: false }, (r) => `${r.done ? '✓ ' : ''}${teamNames[r.team as string]} · ${r.title}`)}
        </>
      ) : null}

      {active === 'import' ? <Import canEdit={canEdit} /> : null}
    </div>
  );
}

function Crud({ title, rows, fields, empty, label, create, canEdit, busy, onSave, onDelete }: { title: string; rows: Row[]; fields: Field[]; empty: Values; label: (r: Row) => string; create: boolean; canEdit: boolean; busy: boolean; onSave: (id: string | undefined, row: Values) => void; onDelete: (id: string) => void }) {
  const t = useDictionary().admin.community;
  const [edit, setEdit] = useState<{ id: string; values: Values } | null>(null);
  return (
    <EditorCard title={title}>
      {create || edit ? (
        <FinForm
          key={edit?.id ?? 'new'}
          busy={busy}
          submit={t.save}
          cancel={t.cancel}
          onCancel={edit ? () => setEdit(null) : undefined}
          initial={edit?.values ?? empty}
          fields={fields}
          onSubmit={(v, reset) => {
            onSave(edit?.id, Object.fromEntries(Object.entries(v).map(([k, x]) => [k, x === null && typeof empty[k] === 'string' && !k.endsWith('_id') ? empty[k] : x])));
            reset();
            setEdit(null);
          }}
        />
      ) : null}
      {rows.length ? null : <p className="text-sm text-black dark:text-white">{t.nothing}</p>}
      {rows.slice(0, 200).map((r) => (
        <div key={r.id} className={box}>
          <span className="whitespace-pre-line">{label(r)}</span>
          {canEdit ? (
            <span className="flex gap-2">
              <button type="button" className={smallButtonClass} onClick={() => setEdit({ id: r.id, values: Object.fromEntries(Object.keys(empty).map((k) => [k, k === 'amount' || k === 'hours' ? Number(r[k]) : (r[k] ?? null)])) })}>{t.edit}</button>
              <button type="button" className={smallButtonClass} disabled={busy} onClick={() => window.confirm(t.deleteConfirm) && onDelete(r.id)}>{t.delete}</button>
            </span>
          ) : null}
        </div>
      ))}
    </EditorCard>
  );
}

function Import({ canEdit }: { canEdit: boolean }) {
  const t = useDictionary().admin.community;
  const errorMessage = useAdminErrorMessage();
  const { showToast } = useToast();
  const [csv, setCsv] = useState('');
  const [result, setResult] = useState<{ valid: number; members: number; invalid: number[]; duplicates: number[] } | null>(null);
  const run = async (apply: boolean) => {
    try {
      const r = await authFetch<{ valid: number; members: number; invalid: number[]; duplicates: number[] }>('/api/admin/community', { method: 'POST', body: JSON.stringify({ action: 'import', csv, apply }) });
      setResult(r);
      if (apply) showToast(t.saved, 'success');
    } catch (e) {
      showToast(errorMessage(e), 'error');
    }
  };
  return (
    <EditorCard title={t.sections.import} hint={t.importHint}>
      <textarea aria-label="CSV" rows={8} className={inputClass} value={csv} onChange={(e) => { setCsv(e.target.value); setResult(null); }} />
      {result ? <p className="text-sm font-bold text-black dark:text-white">{fmt(t.importResult, { valid: result.valid, members: result.members, invalid: result.invalid.join(', ') || '—', duplicates: result.duplicates.join(', ') || '—' })}</p> : null}
      <div className="flex flex-wrap gap-2">
        {canEdit ? <button type="button" className={smallButtonClass} disabled={!csv.trim()} onClick={() => void run(false)}>{t.check}</button> : null}
        {canEdit && result?.valid ? <button type="button" className={smallButtonClass} onClick={() => window.confirm(t.importConfirm) && void run(true)}>{t.importApply}</button> : null}
        <button type="button" className={smallButtonClass} onClick={() => void downloadWithAuth('/api/admin/community?export=stats', 'clenove-statistika.csv')}>{t.exportStats}</button>
      </div>
    </EditorCard>
  );
}
