'use client';

/* eslint-disable @next/next/no-img-element -- náhledy z úložiště a QR jako data URI */
import { urgencyOf } from '@/lib/ai';
import { displayName } from '@/lib/real-name';
import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import QRCode from 'qrcode';
import { inputClass, smallButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { useToast } from '@/app/context/ToastContext';
import { TEMPLATE_KEYS } from '@/lib/admin-tools';
import { authFetch } from '@/lib/auth-fetch';
import { fmt } from '@/lib/format';
import { downloadWithAuth } from '@/lib/office-client';
import { useAdminErrorMessage } from '../useAdminErrorMessage';
import { EditorCard } from './editor';
import FinForm, { type Field, type Values } from './FinForm';
import { LoadError, Loading, formatDateTime } from './shared';

type Row = Record<string, unknown> & { id: string };
type Data = {
  me: string;
  personal: boolean;
  redirects: (Row & { slug: string; target: string; hits: number })[];
  handover: (Row & { role: string; title: string; done: boolean })[];
  meetings: (Row & { title: string; starts_on: string; place: string; points: string; minutes: string; attendees: string[]; kind: 'committee' | 'general'; decisions: string; absent: string; visibility: 'leadership' | 'members'; published: boolean })[];
  meetingTasks: (Row & { meeting_id: string; text: string; assignee: string | null; due_on: string | null; done: boolean })[];
  votes: { meeting_id: string; point: number; user_id: string; vote: 'yes' | 'no' | 'abstain' }[];
  templates: (Row & { key: string; lang: string; subject: string })[];
  outbox: { id: string; to: string; subject: string; attempts: number; next_at: string; last_error: string }[];
  emails: { id: number; recipient: string; subject: string; ok: boolean; error: string; created_at: string }[];
  texts: (Row & { lang: string; key: string; value: string })[];
  nav: (Row & { label_cs: string; href: string; position: number; active: boolean })[];
  grants: (Row & { title: string; provider: string; deadline: string | null; status: string })[];
  comments: { id: string; entity_type: string; entity_id: string; author_id: string; body: string; created_at: string }[];
  bugs: { id: string; url: string; role: string; agent: string; body: string; screenshot: string | null; resolved: boolean; created_at: string }[];
  roadmap: { id: string; title_cs: string }[];
  rvotes: { item_id: string; user_id: string }[];
  draws: { id: string; title: string; entrants: number; winners: string[]; drawn_at: string }[];
  messages: { id: string; topic: string; name: string; email: string; message: string; status: string; assignee: string | null; internal_note: string; created_at: string }[];
  events: { id: string; title_cs: string }[];
  staff: { id: string; full_name: string | null; username: string | null }[];
  usage: { db_bytes?: number; connections?: number; buckets?: { bucket: string; bytes: number; files: number }[] };
};

const SECTIONS = ['tickets', 'meetings', 'mail', 'web', 'team', 'media', 'system'] as const;
const box = 'space-y-2 rounded-xl border-2 border-black p-3 text-sm font-medium text-black dark:border-white dark:text-white';
const mb = (n = 0) => `${(n / 1_048_576).toFixed(1)} MB`;

export default function ToolsTab({ canEdit }: { canEdit: boolean }) {
  const t = useDictionary().admin.tools;
  const lang = useLang();
  const errorMessage = useAdminErrorMessage();
  const { showToast } = useToast();
  const client = useQueryClient();
  const [section, setSection] = useState<(typeof SECTIONS)[number]>('tickets');
  const [qr, setQr] = useState('');
  const query = useQuery({ queryKey: ['admin', 'tools'], queryFn: () => authFetch<Data>('/api/admin/tools') });
  const media = useQuery({ queryKey: ['admin', 'tools', 'media'], queryFn: () => authFetch<{ media: { path: string; url: string }[] }>('/api/admin/tools?media=1'), enabled: section === 'media' });
  const mutation = useMutation({
    mutationFn: (body: unknown) => authFetch<{ winners?: string[] }>('/api/admin/tools', { method: 'POST', body: JSON.stringify(body) }),
    onSuccess: (r) => {
      showToast(r.winners ? r.winners.join(', ') : t.saved, 'success');
      void client.invalidateQueries({ queryKey: ['admin', 'tools'] });
    },
    onError: (e) => showToast(errorMessage(e), 'error'),
  });
  if (query.isPending) return <Loading />;
  if (query.isError) return <LoadError message={errorMessage(query.error)} onRetry={() => void query.refetch()} />;
  const d = query.data;
  const busy = mutation.isPending;
  const post = (body: unknown) => mutation.mutate(body);
  const f = t.fields;
  const who = (id: string | null) => (() => { const p = d.staff.find((s) => s.id === id); return p ? displayName(p) : '?'; })();
  const opts = (values: readonly string[], labels?: Record<string, string>) => values.map((v) => ({ value: v, label: labels?.[v] ?? v }));
  const staffOptions = d.staff.map((s) => ({ value: s.id, label: s.full_name || s.username || '?' }));
  const crud = (table: string, title: string, rows: Row[], fields: Field[], empty: Values, label: (r: Row) => React.ReactNode, hint?: string) => (
    <Crud key={table} title={title} hint={hint} rows={rows} fields={fields} empty={empty} label={label} canEdit={canEdit} busy={busy} onSave={(id, row) => post({ action: 'save', table, id, row })} onDelete={(id) => post({ action: 'delete', table, id })} />
  );
  const comments = (type: 'event' | 'message' | 'meeting', id: string) => (
    <div className="space-y-1">
      {d.comments.filter((c) => c.entity_type === type && c.entity_id === id).reverse().map((c) => (
        <p key={c.id} className="text-xs">
          <strong>{who(c.author_id)}</strong> {c.body}{' '}
          {canEdit && (c.author_id === d.me || d.personal) ? <button type="button" className="underline" onClick={() => post({ action: 'delete', table: 'admin_comments', id: c.id })}>{t.delete}</button> : null}
        </p>
      ))}
      {canEdit ? (
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); const el = e.currentTarget; post({ action: 'comment', entity_type: type, entity_id: id, body: new FormData(el).get('body') }); el.reset(); }}>
          <input name="body" required maxLength={2000} aria-label={t.comment} placeholder={t.comment} className={inputClass} />
          <button type="submit" className={smallButtonClass} disabled={busy}>{t.send}</button>
        </form>
      ) : null}
    </div>
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-2">
        {SECTIONS.map((s) => <button key={s} type="button" aria-pressed={section === s} className={`${smallButtonClass} ${section === s ? 'ring-2 ring-green-500' : ''}`} onClick={() => setSection(s)}>{t.sections[s]}</button>)}
      </div>

      {section === 'tickets' ? (
        <>
          <EditorCard title={t.tickets}>
            {d.personal ? null : <p className={box}>{t.adminOnly}</p>}
            {d.messages.map((m) => (
              <details key={m.id} className={box}>
                <summary className="cursor-pointer">
                  {m.status !== 'resolved' && urgencyOf(m.message) === 'high' ? <strong className="text-red-600 dark:text-red-400">⚠ {t.urgent} · </strong> : null}
                  <strong>{m.name}</strong> · {t.ticketStatus[m.status as 'new']} · {formatDateTime(m.created_at, lang)} · {who(m.assignee)}
                  {m.status !== 'resolved' && Date.parse(m.created_at) < query.dataUpdatedAt - 3 * 86_400_000 ? <strong className="text-red-600 dark:text-red-400"> · {t.late}</strong> : null}
                </summary>
                <p>{m.email}</p>
                <p className="whitespace-pre-line">{m.message}</p>
                {canEdit ? (
                  <FinForm key={`${m.status}:${m.assignee}:${m.internal_note}`} busy={busy} submit={t.save} initial={{ status: m.status, assignee: m.assignee, internal_note: m.internal_note }} fields={[{ key: 'status', label: f.status, type: 'select', options: opts(['new', 'in_progress', 'resolved'], t.ticketStatus) }, { key: 'assignee', label: f.assignee, type: 'select', options: staffOptions }, { key: 'internal_note', label: f.note, type: 'textarea' }]} onSubmit={(v) => post({ action: 'ticket', id: m.id, ...v, status: v.status ?? 'new' })} />
                ) : null}
                {comments('message', m.id)}
              </details>
            ))}
          </EditorCard>
          <EditorCard title={t.eventComments} hint={t.mentionHint}>
            {d.events.slice(0, 30).map((e) => (
              <details key={e.id} className={box}>
                <summary className="cursor-pointer">{e.title_cs} ({d.comments.filter((c) => c.entity_id === e.id).length})</summary>
                {comments('event', e.id)}
              </details>
            ))}
          </EditorCard>
        </>
      ) : null}

      {section === 'meetings' ? (
        <>
          {crud('meetings', t.meetings, d.meetings.map((m) => ({ ...m, attendees: m.attendees })), [{ key: 'title', label: f.title }, { key: 'starts_on', label: f.date, type: 'date' }, { key: 'place', label: f.place }, { key: 'kind', label: f.kind, type: 'select', options: [{ value: 'committee', label: t.kinds.committee }, { value: 'general', label: t.kinds.general }] }, { key: 'points', label: f.points, type: 'textarea' }, { key: 'minutes', label: f.minutes, type: 'textarea' }, { key: 'decisions', label: f.decisions, type: 'textarea' }, { key: 'absent', label: f.absent }, { key: 'visibility', label: f.visibility, type: 'select', options: [{ value: 'leadership', label: t.visibilities.leadership }, { value: 'members', label: t.visibilities.members }] }, { key: 'published', label: f.published, type: 'check' }], { title: '', starts_on: null, place: '', kind: 'committee', points: '', minutes: '', decisions: '', absent: '', visibility: 'leadership', published: false }, (r) => `${r.starts_on} · ${r.title}`)}
          {d.meetings.slice(0, 10).map((m) => (
            <EditorCard key={m.id} title={`${m.starts_on} · ${m.title}`}>
              {m.points.split('\n').filter(Boolean).map((point, i) => {
                const votes = d.votes.filter((v) => v.meeting_id === m.id && v.point === i);
                return (
                  <div key={i} className={box}>
                    <p>{point}</p>
                    <div className="flex flex-wrap gap-2">
                      {(['yes', 'no', 'abstain'] as const).map((vote) => (
                        <button key={vote} type="button" disabled={!canEdit || busy} aria-pressed={votes.some((v) => v.user_id === d.me && v.vote === vote)} className={`${smallButtonClass} ${votes.some((v) => v.user_id === d.me && v.vote === vote) ? 'ring-2 ring-green-500' : ''}`} onClick={() => post({ action: 'meeting_vote', meeting_id: m.id, point: i, vote })}>
                          {t.votes[vote]} ({votes.filter((v) => v.vote === vote).length})
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
              <fieldset className={box}>
                <legend className="font-bold">{t.attendance}</legend>
                {d.staff.map((s) => (
                  <label key={s.id} className="mr-3 inline-flex gap-1">
                    <input type="checkbox" disabled={!canEdit || busy} checked={m.attendees.includes(s.id)} onChange={(e) => post({ action: 'save', table: 'meetings', id: m.id, row: { title: m.title, starts_on: m.starts_on, place: m.place, points: m.points, minutes: m.minutes, kind: m.kind, decisions: m.decisions, absent: m.absent, visibility: m.visibility, published: m.published, attendees: e.target.checked ? [...m.attendees, s.id] : m.attendees.filter((x) => x !== s.id) } })} />
                    {s.full_name || s.username}
                  </label>
                ))}
              </fieldset>
              <div className={box}>
                <p className="font-bold">{t.nextTasks}</p>
                {d.meetingTasks.filter((x) => x.meeting_id === m.id).map((task) => (
                  <label key={task.id} className="flex flex-wrap items-center gap-2">
                    <input type="checkbox" disabled={!canEdit || busy} checked={task.done} onChange={(e) => post({ action: 'save', table: 'meeting_tasks', id: task.id, row: { meeting_id: m.id, text: task.text, assignee: task.assignee, due_on: task.due_on, done: e.target.checked } })} />
                    <span className={task.done ? 'line-through' : ''}>{task.text}</span>
                    <span className="text-xs">{task.assignee ? who(task.assignee) : ''}{task.due_on ? ` · ${task.due_on}` : ''}</span>
                    {canEdit ? <button type="button" className="underline" disabled={busy} onClick={() => post({ action: 'delete', table: 'meeting_tasks', id: task.id })}>{t.delete}</button> : null}
                  </label>
                ))}
                {canEdit ? (
                  <FinForm busy={busy} submit={t.addTask} initial={{ text: '', assignee: null, due_on: null }} fields={[{ key: 'text', label: f.taskText }, { key: 'assignee', label: f.assignee, type: 'select', options: [{ value: '', label: '—' }, ...d.staff.map((s) => ({ value: s.id, label: s.full_name || s.username || s.id }))] }, { key: 'due_on', label: f.dueOn, type: 'date' }]} onSubmit={(v, reset) => { post({ action: 'save', table: 'meeting_tasks', row: { meeting_id: m.id, text: v.text, assignee: v.assignee, due_on: v.due_on, done: false } }); reset(); }} />
                ) : null}
              </div>
              {comments('meeting', m.id)}
            </EditorCard>
          ))}
        </>
      ) : null}

      {section === 'mail' ? (
        <>
          {crud('email_templates', t.templates, d.templates, [{ key: 'key', label: f.key, type: 'select', options: opts(TEMPLATE_KEYS, t.templateNames) }, { key: 'lang', label: f.lang, type: 'select', options: opts(['cs', 'en']) }, { key: 'subject', label: f.subject }, { key: 'body', label: f.body, type: 'textarea' }], { key: 'ticket.registered', lang: 'cs', subject: '', body: '' }, (r) => `${(t.templateNames as Record<string, string>)[r.key as string]} (${r.lang}) · ${r.subject}`, t.templatesHint)}
          {canEdit ? (
            <EditorCard title={t.testMail}>
              <FinForm busy={busy} submit={t.sendTest} initial={{ key: 'ticket.registered', lang: 'cs' }} fields={[{ key: 'key', label: f.key, type: 'select', options: opts(TEMPLATE_KEYS, t.templateNames) }, { key: 'lang', label: f.lang, type: 'select', options: opts(['cs', 'en']) }]} onSubmit={(v) => post({ action: 'test_mail', key: v.key, lang: v.lang })} />
            </EditorCard>
          ) : null}
          {d.outbox.length ? (
            <EditorCard title={t.outbox} hint={t.outboxHint}>
              {d.outbox.map((o) => (
                <p key={o.id} className="text-xs text-black dark:text-white">
                  {o.to} · {o.subject} · {fmt(t.outboxAttempts, { n: o.attempts })} · {formatDateTime(o.next_at, lang)} {o.last_error}{' '}
                  {canEdit ? (
                    <>
                      <button type="button" className="underline" disabled={busy} onClick={() => post({ action: 'outbox_retry', id: o.id })}>{t.resend}</button>{' '}
                      <button type="button" className="underline" disabled={busy} onClick={() => post({ action: 'outbox_delete', id: o.id })}>{t.delete}</button>
                    </>
                  ) : null}
                </p>
              ))}
            </EditorCard>
          ) : null}
          <EditorCard title={t.emailLog}>
            {d.emails.length ? null : <p className={box}>{t.nothing}</p>}
            {d.emails.map((e) => <p key={e.id} className="text-xs text-black dark:text-white">{e.ok ? '✓' : '✗'} {formatDateTime(e.created_at, lang)} · {e.recipient} · {e.subject} {e.error}</p>)}
          </EditorCard>
        </>
      ) : null}

      {section === 'web' ? (
        <>
          {crud('redirects', t.redirects, d.redirects, [{ key: 'slug', label: f.slug }, { key: 'target', label: f.target }, { key: 'active', label: f.active, type: 'check' }], { slug: '', target: '', active: true }, (r) => (
            <span>/go/{String(r.slug)} → {String(r.target)} · {Number(r.hits)}× <button type="button" className="underline" onClick={() => void QRCode.toDataURL(`https://pupen.org/go/${r.slug}`, { width: 512 }).then(setQr)}>QR</button></span>
          ))}
          {qr ? <img src={qr} alt="QR" className="w-56 rounded-xl border-2 border-black bg-white p-2 dark:border-white" /> : null}
          {crud('nav_links', t.nav, d.nav, [{ key: 'label_cs', label: f.label_cs }, { key: 'label_en', label: f.label_en }, { key: 'href', label: f.href }, { key: 'position', label: f.position, type: 'number' }, { key: 'active', label: f.active, type: 'check' }], { label_cs: '', label_en: '', href: '', position: 0, active: true }, (r) => `${r.position}. ${r.label_cs} → ${r.href}`)}
          {crud('ui_texts', t.texts, d.texts, [{ key: 'lang', label: f.lang, type: 'select', options: opts(['cs', 'en']) }, { key: 'key', label: f.textKey }, { key: 'value', label: f.value, type: 'textarea' }], { lang: 'cs', key: '', value: '' }, (r) => `${r.lang} · ${r.key}: ${r.value}`, t.textsHint)}
        </>
      ) : null}

      {section === 'team' ? (
        <>
          {crud('handover_items', t.handover, d.handover, [{ key: 'role', label: f.role }, { key: 'title', label: f.title }, { key: 'position', label: f.position, type: 'number' }, { key: 'done', label: f.done, type: 'check' }], { role: '', title: '', position: 0, done: false }, (r) => `${r.done ? '✓' : '○'} ${r.role}: ${r.title}`)}
          {crud('grant_applications', t.grants, d.grants, [{ key: 'title', label: f.title }, { key: 'provider', label: f.provider }, { key: 'deadline', label: f.deadline, type: 'date' }, { key: 'amount', label: f.amount, type: 'number' }, { key: 'status', label: f.status, type: 'select', options: opts(['idea', 'writing', 'submitted', 'granted', 'rejected', 'settled'], t.grantStatus) }, { key: 'note', label: f.note, type: 'textarea' }], { title: '', provider: '', deadline: null, amount: 0, status: 'idea', note: '' }, (r) => `${r.deadline ?? '—'} · ${r.title} · ${(t.grantStatus as Record<string, string>)[r.status as string]}`)}
          <EditorCard title={t.priorities}>
            {d.roadmap.map((r) => ({ ...r, n: d.rvotes.filter((v) => v.item_id === r.id).length, mine: d.rvotes.some((v) => v.item_id === r.id && v.user_id === d.me) })).sort((a, b) => b.n - a.n).map((r) => (
              <label key={r.id} className="flex gap-2 text-sm font-medium text-black dark:text-white"><input type="checkbox" checked={r.mine} disabled={!canEdit || busy} onChange={(e) => post({ action: 'roadmap_vote', item_id: r.id, on: e.target.checked })} />{r.title_cs} ({r.n})</label>
            ))}
            {d.roadmap.length ? null : <p className={box}>{t.nothing}</p>}
          </EditorCard>
          <EditorCard title={t.draws}>
            {canEdit && d.personal ? (
              <FinForm busy={busy} submit={t.draw} initial={{ title: '', source: 'members', event_id: null, count: 1 }} fields={[{ key: 'title', label: f.title }, { key: 'source', label: f.source, type: 'select', options: opts(['members', 'event'], t.sources) }, { key: 'event_id', label: f.event, type: 'select', options: d.events.map((e) => ({ value: e.id, label: e.title_cs })) }, { key: 'count', label: f.count, type: 'number' }]} onSubmit={(v) => post({ action: 'draw', title: v.title, source: v.source ?? 'members', event_id: v.event_id ?? undefined, count: Number(v.count) })} />
            ) : null}
            {d.draws.map((x) => <p key={x.id} className={box}>{formatDateTime(x.drawn_at, lang)} · {x.title} ({x.entrants}): <strong>{x.winners.join(', ')}</strong></p>)}
          </EditorCard>
        </>
      ) : null}

      {section === 'media' ? (
        <EditorCard title={t.sections.media} hint={t.mediaHint}>
          {media.isPending ? <Loading /> : null}
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {media.data?.media.map((m) => (
              <li key={m.path} className={box}>
                <img src={m.url} alt={m.path} loading="lazy" className="aspect-video w-full rounded-lg object-cover" />
                <button type="button" className={smallButtonClass} onClick={() => void navigator.clipboard.writeText(m.url).then(() => showToast(t.copied, 'success'))}>{t.copy}</button>
                {canEdit ? (['1:1', '16:9', '4:5'] as const).map((ratio) => <button key={ratio} type="button" className={smallButtonClass} disabled={busy} onClick={() => post({ action: 'crop', path: m.path, ratio })}>{ratio}</button>) : null}
              </li>
            ))}
          </ul>
        </EditorCard>
      ) : null}

      {section === 'system' ? (
        <>
          <EditorCard title={t.usage}>
            <p className={box}>{fmt(t.usageRow, { db: mb(d.usage.db_bytes), connections: d.usage.connections ?? 0 })}</p>
            {d.usage.buckets?.map((b) => <p key={b.bucket} className="text-sm text-black dark:text-white">{b.bucket}: {mb(b.bytes)} ({b.files})</p>)}
            {d.personal ? <button type="button" className={smallButtonClass} onClick={() => void downloadWithAuth('/api/admin/tools?export=archive', 'pupen-archiv.zip')}>{t.archive}</button> : null}
          </EditorCard>
          <EditorCard title={t.bugs}>
            {d.bugs.length ? null : <p className={box}>{t.nothing}</p>}
            {d.bugs.map((b) => (
              <div key={b.id} className={box}>
                <p>{b.resolved ? '✓ ' : ''}{formatDateTime(b.created_at, lang)} · {b.role} · {b.url}</p>
                <p className="whitespace-pre-line">{b.body}</p>
                <p className="text-xs break-all">{b.agent}</p>
                {b.screenshot ? <button type="button" className={smallButtonClass} onClick={() => void downloadWithAuth(`/api/admin/tools?screenshot=${b.screenshot}`, 'screenshot.png')}>{t.screenshot}</button> : null}
                {canEdit && !b.resolved ? <button type="button" className={smallButtonClass} disabled={busy} onClick={() => post({ action: 'bug_resolve', id: b.id })}>{t.resolve}</button> : null}
              </div>
            ))}
          </EditorCard>
        </>
      ) : null}
    </div>
  );
}

function Crud({ title, hint, rows, fields, empty, label, canEdit, busy, onSave, onDelete }: { title: string; hint?: string; rows: Row[]; fields: Field[]; empty: Values; label: (r: Row) => React.ReactNode; canEdit: boolean; busy: boolean; onSave: (id: string | undefined, row: Record<string, unknown>) => void; onDelete: (id: string) => void }) {
  const t = useDictionary().admin.tools;
  const [edit, setEdit] = useState<{ id: string; row: Row } | null>(null);
  // Pole, která formulář neukazuje (účast na schůzi), se při úpravě zachovají.
  const initial = edit ? (Object.fromEntries(Object.keys(empty).map((k) => [k, k === 'amount' ? Number(edit.row[k]) : (edit.row[k] as Values[string])])) as Values) : empty;
  return (
    <EditorCard title={title} hint={hint}>
      {canEdit ? (
        <FinForm
          key={edit?.id ?? 'new'}
          busy={busy}
          submit={t.save}
          cancel={t.cancel}
          onCancel={edit ? () => setEdit(null) : undefined}
          initial={initial}
          fields={fields}
          onSubmit={(v, reset) => {
            const values = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, x === null && typeof empty[k] === 'string' ? empty[k] : x]));
            onSave(edit?.id, 'attendees' in (edit?.row ?? {}) || 'minutes' in empty ? { ...values, attendees: (edit?.row.attendees as string[]) ?? [] } : values);
            reset();
            setEdit(null);
          }}
        />
      ) : null}
      {rows.length ? null : <p className="text-sm text-black dark:text-white">{t.nothing}</p>}
      {rows.map((r) => (
        <div key={r.id} className={`${box} flex flex-wrap items-center justify-between gap-2`}>
          <span className="break-all">{label(r)}</span>
          {canEdit ? (
            <span className="flex gap-2">
              <button type="button" className={smallButtonClass} onClick={() => setEdit({ id: r.id, row: r })}>{t.edit}</button>
              <button type="button" className={smallButtonClass} disabled={busy} onClick={() => window.confirm(t.deleteConfirm) && onDelete(r.id)}>{t.delete}</button>
            </span>
          ) : null}
        </div>
      ))}
    </EditorCard>
  );
}
