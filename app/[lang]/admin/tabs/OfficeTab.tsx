'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { smallButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { useToast } from '@/app/context/ToastContext';
import { authFetch } from '@/lib/auth-fetch';
import { fmt } from '@/lib/format';
import { DOC_VISIBILITIES, placeholders, type Issued, type MinuteItem, type Minutes, type Template } from '@/lib/office';
import { downloadWithAuth } from '@/lib/office-client';
import { getSupabase } from '@/lib/supabase';
import { useAdminErrorMessage } from '../useAdminErrorMessage';
import { EditorCard, StatusPill } from './editor';
import FinForm, { type Values } from './FinForm';
import SignaturePad from './SignaturePad';
import { LoadError, Loading, formatDateTime } from './shared';

type DocFile = { id: string; title: string; folder: string; tags: string[]; visibility: (typeof DOC_VISIBILITIES)[number]; version: number; valid_until: string | null; responsible_id: string | null; event_id: string | null; checklist: { text: string; done: boolean }[]; search_text: string };
type Data = {
  me: string; templates: Template[]; issued: Issued[]; files: DocFile[];
  versions: { file_id: string; version: number; filename: string; note: string; created_at: string }[];
  comments: { id: string; file_id: string; author_id: string | null; body: string; created_at: string }[];
  approvals: { file_id: string; version: number; user_id: string; status: 'pending' | 'approved' | 'rejected'; decided_at: string | null }[];
  shares: { id: string; file_id: string; note: string; expires_at: string }[];
  mail: { id: string; received_on: string; sender: string; subject: string; status: 'new' | 'in_progress' | 'done'; note: string; file_id: string | null }[];
  minutes: Minutes[]; people: { id: string; name: string; staff: boolean; member: boolean }[];
  events: { id: string; title_cs: string }[]; loans: { id: string; borrower_name: string; starts_at: string }[]; gifts: { code: string; value: number }[];
  downloads: { file_id: string | null; issued_id: string | null; user_id: string | null; via: string; created_at: string }[];
  signer: { name: string; role: string; signature_path: string | null; allowed: string[] };
};
type Props = { data: Data; canEdit: boolean; busy: boolean; post: (body: unknown, done?: (res: { url?: string; count?: number }) => void) => void; pdf: (body: unknown, preview?: boolean) => Promise<void>; refresh: () => void };

const SECTIONS = ['issue', 'issued', 'files', 'minutes', 'mail', 'print', 'templates'] as const;
const box = 'space-y-2 rounded-xl border-2 border-black p-3 text-sm font-medium text-black dark:border-white dark:text-white';
const input = 'mt-1 w-full rounded-xl border-2 border-black bg-white px-3 py-2 text-sm font-medium normal-case dark:border-white dark:bg-black';
const label = 'block text-xs font-black uppercase text-black dark:text-white';
const AUTO = ['datum', 'cislo'];

export default function OfficeTab({ canEdit }: { canEdit: boolean }) {
  const t = useDictionary().admin.office;
  const errorMessage = useAdminErrorMessage();
  const { showToast } = useToast();
  const client = useQueryClient();
  const [section, setSection] = useState<(typeof SECTIONS)[number]>('issue');
  const [password, setPassword] = useState('');
  const query = useQuery({ queryKey: ['admin', 'office'], queryFn: () => authFetch<Data>('/api/admin/office') });
  const refresh = () => void client.invalidateQueries({ queryKey: ['admin', 'office'] });
  const mutation = useMutation({
    mutationFn: (body: unknown) => authFetch<{ url?: string; count?: number }>('/api/admin/office', { method: 'POST', body: JSON.stringify(body) }),
    onSuccess: () => {
      showToast(t.saved, 'success');
      refresh();
    },
    onError: (e) => showToast(errorMessage(e), 'error'),
  });
  if (query.isPending) return <Loading />;
  if (query.isError) return <LoadError message={errorMessage(query.error)} onRetry={() => void query.refetch()} />;
  const props: Props = {
    data: query.data,
    canEdit,
    busy: mutation.isPending,
    refresh,
    post: (body, done) => mutation.mutate(body, { onSuccess: (res) => done?.(res) }),
    pdf: async (body, preview) => {
      if (!(await downloadWithAuth('/api/admin/office/pdf', 'dokument.pdf', password ? { ...(body as object), password } : body, preview))) showToast(t.pdfError, 'error');
      else if (!preview) refresh();
    },
  };
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-2">
        {SECTIONS.map((s) => (
          <button key={s} type="button" aria-pressed={section === s} className={`${smallButtonClass} ${section === s ? 'ring-2 ring-green-500' : ''}`} onClick={() => setSection(s)}>{t.sections[s]}</button>
        ))}
      </div>
      <label className={label}>{t.pdfPassword}
        <input type="password" autoComplete="new-password" minLength={4} maxLength={64} value={password} onChange={(e) => setPassword(e.target.value)} className={input} />
        <span className="block text-xs">{t.pdfPasswordHint}</span>
      </label>
      {section === 'issue' ? <Issue {...props} /> : null}
      {section === 'issued' ? <IssuedList {...props} /> : null}
      {section === 'files' ? <Files {...props} /> : null}
      {section === 'minutes' ? <MinutesSection {...props} /> : null}
      {section === 'mail' ? <Mail {...props} /> : null}
      {section === 'print' ? <Print {...props} /> : null}
      {section === 'templates' ? <Templates {...props} /> : null}
    </div>
  );
}

function Select({ text, value, onChange, options }: { text: string; value: string; onChange: (v: string) => void; options: [string, string][] }) {
  return (
    <label className={label}>{text}
      <select value={value} onChange={(e) => onChange(e.target.value)} className={input}>
        <option value="">—</option>
        {options.map(([v, name]) => <option key={v} value={v}>{name}</option>)}
      </select>
    </label>
  );
}

function Issue({ data, canEdit, pdf }: Props) {
  const t = useDictionary().admin.office;
  const [key, setKey] = useState('');
  const [lang, setLang] = useState<'cs' | 'en'>('cs');
  const [values, setValues] = useState<Record<string, string>>({});
  const [person, setPerson] = useState('');
  const [event, setEvent] = useState('');
  const [stamp, setStamp] = useState(false);
  const [send, setSend] = useState(false);
  const [signature, setSignature] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const tpl = data.templates.find((x) => x.key === key);
  const names = tpl ? placeholders(tpl.title_cs, tpl.body_cs, tpl.title_en, tpl.body_en).filter((n) => !AUTO.includes(n)) : [];
  const run = async (body: Record<string, unknown>, preview = false) => {
    setBusy(true);
    await pdf({ template: key, lang, values, stamp, ...body }, preview);
    setBusy(false);
  };
  return (
    <EditorCard title={t.sections.issue}>
      <Select text={t.template} value={key} onChange={(v) => { setKey(v); setValues({}); }} options={data.templates.map((x) => [x.key, x.name_cs])} />
      {tpl ? (
        <>
          <Select text={t.language} value={lang} onChange={(v) => setLang(v === 'en' ? 'en' : 'cs')} options={[['cs', 'Čeština'], ['en', 'English']]} />
          <Select text={t.person} value={person} onChange={(v) => { setPerson(v); const found = data.people.find((p) => p.id === v); if (found) setValues((s) => ({ ...s, jmeno: found.name })); }} options={data.people.map((p) => [p.id, p.name])} />
          {names.map((n) => (
            <label key={n} className={label}>{(t.fields as Record<string, string>)[n] ?? n}
              <input value={values[n] ?? ''} maxLength={2000} onChange={(e) => setValues({ ...values, [n]: e.target.value })} className={input} />
            </label>
          ))}
          {tpl.checklist.length ? <p className="text-sm font-bold text-black dark:text-white">{t.attachments}: {tpl.checklist.join(', ')}</p> : null}
          <label className="flex items-center gap-2 text-sm font-bold text-black dark:text-white"><input type="checkbox" checked={stamp} onChange={(e) => setStamp(e.target.checked)} className="h-5 w-5" />{t.stamp}</label>
          {canEdit ? <SignaturePad key={key} label={t.signature} clear={t.clear} onChange={setSignature} /> : null}
          <div className="flex flex-wrap gap-2">
            <button type="button" className={smallButtonClass} disabled={busy} onClick={() => void run({ type: 'preview' }, true)}>{t.preview}</button>
            {canEdit ? <button type="button" className={smallButtonClass} disabled={busy} onClick={() => void run({ type: 'issue', user_id: person || null, signature })}>{t.issue}</button> : null}
          </div>
          {canEdit ? (
            <fieldset className={box}>
              <legend className="font-extrabold">{t.bulk}</legend>
              <Select text={t.event} value={event} onChange={setEvent} options={data.events.map((e) => [e.id, e.title_cs])} />
              <label className="flex items-center gap-2"><input type="checkbox" checked={send} onChange={(e) => setSend(e.target.checked)} />{t.sendMail}</label>
              <button type="button" className={smallButtonClass} disabled={busy || !event} onClick={() => window.confirm(t.bulkConfirm) && void run({ type: 'bulk', event_id: event, send })}>{t.bulkRun}</button>
            </fieldset>
          ) : null}
        </>
      ) : null}
    </EditorCard>
  );
}

function IssuedList({ data, canEdit, busy, post }: Props) {
  const t = useDictionary().admin.office;
  const lang = useLang();
  const [year, setYear] = useState('');
  const [search, setSearch] = useState('');
  const years = [...new Set(data.issued.map((d) => d.created_at.slice(0, 4)))];
  const rows = data.issued.filter((d) => (!year || d.created_at.startsWith(year)) && `${d.recipient_name} ${d.number} ${d.title}`.toLowerCase().includes(search.toLowerCase()));
  return (
    <EditorCard title={t.sections.issued}>
      <Select text={t.year} value={year} onChange={setYear} options={years.map((y) => [y, y])} />
      <input aria-label={t.search} placeholder={t.search} value={search} onChange={(e) => setSearch(e.target.value)} className={input} />
      {rows.length ? null : <p className="text-sm">{t.nothing}</p>}
      {rows.slice(0, 200).map((d) => (
        <div key={d.id} className={box}>
          <p className="font-extrabold">{d.number} · {d.title} · {d.recipient_name}</p>
          <p>{formatDateTime(d.created_at, lang)} · {d.code}</p>
          {d.revoked_at ? <StatusPill tone="red">{fmt(t.revoked, { reason: d.revoke_reason })}</StatusPill> : null}
          <div className="flex flex-wrap gap-2">
            <button type="button" className={smallButtonClass} onClick={() => void downloadWithAuth(`/api/admin/office/file?issued=${d.id}`, `${d.number}.pdf`)}>PDF</button>
            <Link href={`/${lang}/overeni/${d.code}`} className={smallButtonClass}>{t.verify}</Link>
            {canEdit && !d.revoked_at ? (
              <button type="button" className={smallButtonClass} disabled={busy} onClick={() => { const reason = window.prompt(t.revokeReason); if (reason?.trim()) post({ action: 'revoke', id: d.id, reason }); }}>{t.revoke}</button>
            ) : null}
          </div>
        </div>
      ))}
    </EditorCard>
  );
}

function Files({ data, canEdit, busy, post, refresh }: Props) {
  const t = useDictionary().admin.office;
  const lang = useLang();
  const { showToast } = useToast();
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState('');
  const [edit, setEdit] = useState<{ id?: string; values: Values } | null>(null);
  const [shareUrl, setShareUrl] = useState('');
  const [approvers, setApprovers] = useState<string[]>([]);
  const name = (id: string | null) => data.people.find((p) => p.id === id)?.name ?? '—';
  const term = search.toLowerCase();
  const rows = data.files.filter((f) => !term || `${f.title} ${f.folder} ${f.tags.join(' ')} ${f.search_text}`.toLowerCase().includes(term));
  const upload = async (id: string, file?: File) => {
    if (!file) return;
    const body = new FormData();
    body.set('file_id', id);
    body.set('file', file);
    body.set('note', window.prompt(t.versionNote) ?? '');
    const { data: auth } = await getSupabase().auth.getSession();
    const res = await fetch('/api/admin/office/upload', { method: 'POST', headers: { Authorization: `Bearer ${auth.session?.access_token ?? ''}` }, body });
    showToast(res.ok ? t.saved : t.uploadError, res.ok ? 'success' : 'error');
    refresh();
  };
  const blank: Values = { title: '', folder: '', tags: '', visibility: 'board', valid_until: null, responsible_id: null, event_id: null, checklist: '' };
  const form = (current: { id?: string; values: Values }) => (
    <FinForm
      key={current.id ?? 'new'}
      busy={busy}
      submit={t.save}
      cancel={t.cancel}
      onCancel={() => setEdit(null)}
      initial={current.values}
      fields={[
        { key: 'title', label: t.name },
        { key: 'folder', label: t.folder },
        { key: 'tags', label: t.tags },
        { key: 'visibility', label: t.visibility, type: 'select', options: DOC_VISIBILITIES.map((v) => ({ value: v, label: t.visibilities[v] })) },
        { key: 'valid_until', label: t.validUntil, type: 'date' },
        { key: 'responsible_id', label: t.responsible, type: 'select', options: [{ value: '', label: '—' }, ...data.people.filter((p) => p.staff).map((p) => ({ value: p.id, label: p.name }))] },
        { key: 'event_id', label: t.event, type: 'select', options: [{ value: '', label: '—' }, ...data.events.map((e) => ({ value: e.id, label: e.title_cs }))] },
        { key: 'checklist', label: t.checklist, type: 'textarea' },
      ]}
      onSubmit={(v) => {
        const previous = data.files.find((f) => f.id === current.id)?.checklist ?? [];
        post(
          {
            action: 'file',
            id: current.id,
            row: {
              ...v,
              visibility: v.visibility ?? 'board',
              tags: String(v.tags ?? '').split(',').map((s) => s.trim()).filter(Boolean),
              checklist: String(v.checklist ?? '').split('\n').map((s) => s.trim()).filter(Boolean).map((text) => ({ text, done: previous.find((c) => c.text === text)?.done ?? false })),
            },
          },
          () => setEdit(null),
        );
      }}
    />
  );
  const rowOf = (f: DocFile, checklist: DocFile['checklist']) => ({ title: f.title, folder: f.folder, tags: f.tags, visibility: f.visibility, valid_until: f.valid_until, responsible_id: f.responsible_id, event_id: f.event_id, checklist });

  return (
    <EditorCard title={t.sections.files}>
      <input aria-label={t.fulltext} placeholder={t.fulltext} value={search} onChange={(e) => setSearch(e.target.value)} className={input} />
      {canEdit ? (edit && !edit.id ? form(edit) : <button type="button" className={smallButtonClass} onClick={() => setEdit({ values: blank })}>{t.newFile}</button>) : null}
      {rows.length ? null : <p className="text-sm">{t.nothing}</p>}
      {rows.slice(0, 100).map((f) => (
        <div key={f.id} className={box}>
          <button type="button" aria-expanded={open === f.id} className="block w-full text-left font-extrabold" onClick={() => { setOpen(open === f.id ? '' : f.id); setShareUrl(''); setApprovers([]); }}>
            {f.folder ? `${f.folder} / ` : ''}{f.title} · v{f.version} · {t.visibilities[f.visibility]}
            {f.valid_until ? ` · ${fmt(t.until, { date: f.valid_until })}` : ''} {f.tags.map((x) => `#${x}`).join(' ')}
          </button>
          {open === f.id ? (
            <div className="space-y-3">
              {edit?.id === f.id ? form(edit) : canEdit ? (
                <div className="flex flex-wrap gap-2">
                  <button type="button" className={smallButtonClass} onClick={() => setEdit({ id: f.id, values: { title: f.title, folder: f.folder, tags: f.tags.join(', '), visibility: f.visibility, valid_until: f.valid_until, responsible_id: f.responsible_id, event_id: f.event_id, checklist: f.checklist.map((c) => c.text).join('\n') } })}>{t.edit}</button>
                  <button type="button" className={smallButtonClass} disabled={busy} onClick={() => window.confirm(t.deleteConfirm) && post({ action: 'file_delete', id: f.id })}>{t.delete}</button>
                  <label className="font-bold">{t.newVersion} <input type="file" onChange={(e) => void upload(f.id, e.target.files?.[0])} /></label>
                </div>
              ) : null}
              <p>{t.responsible}: {name(f.responsible_id)}</p>
              {f.checklist.map((c, i) => (
                <label key={c.text} className="flex items-center gap-2">
                  <input type="checkbox" checked={c.done} disabled={!canEdit || busy} onChange={(e) => post({ action: 'file', id: f.id, row: rowOf(f, f.checklist.map((x, n) => (n === i ? { ...x, done: e.target.checked } : x))) })} />
                  {c.text}
                </label>
              ))}
              {data.versions.filter((v) => v.file_id === f.id).map((v) => (
                <p key={v.version} className="flex flex-wrap items-center gap-2">
                  <button type="button" className={smallButtonClass} onClick={() => void downloadWithAuth(`/api/admin/office/file?file=${f.id}&version=${v.version}`, v.filename)}>v{v.version}</button>
                  {v.filename} · {formatDateTime(v.created_at, lang)} {v.note}
                </p>
              ))}
              {data.approvals.filter((a) => a.file_id === f.id).map((a) => (
                <p key={`${a.version}-${a.user_id}`} className="flex flex-wrap items-center gap-2">
                  v{a.version} · {name(a.user_id)}: {t.approval[a.status]} {a.decided_at ? formatDateTime(a.decided_at, lang) : ''}
                  {canEdit && a.status === 'pending' && a.user_id === data.me ? (
                    <>
                      <button type="button" className={smallButtonClass} disabled={busy} onClick={() => post({ action: 'approve', file_id: f.id, version: a.version, status: 'approved' })}>{t.approve}</button>
                      <button type="button" className={smallButtonClass} disabled={busy} onClick={() => post({ action: 'approve', file_id: f.id, version: a.version, status: 'rejected' })}>{t.reject}</button>
                    </>
                  ) : null}
                </p>
              ))}
              {canEdit && f.version > 0 ? (
                <>
                  <fieldset className="flex flex-wrap gap-3">
                    <legend className="font-extrabold">{t.approvers}</legend>
                    {data.people.filter((p) => p.staff).map((p) => (
                      <label key={p.id} className="flex items-center gap-1"><input type="checkbox" checked={approvers.includes(p.id)} onChange={(e) => setApprovers(e.target.checked ? [...approvers, p.id] : approvers.filter((x) => x !== p.id))} />{p.name}</label>
                    ))}
                    <button type="button" className={smallButtonClass} disabled={busy || !approvers.length} onClick={() => post({ action: 'approval_request', file_id: f.id, users: approvers }, () => setApprovers([]))}>{t.requestApproval}</button>
                  </fieldset>
                  <button type="button" className={smallButtonClass} disabled={busy} onClick={() => post({ action: 'share', file_id: f.id, days: 14, note: '' }, (res) => setShareUrl(res.url ?? ''))}>{t.share}</button>
                  {shareUrl ? <input readOnly aria-label={t.share} value={shareUrl} onFocus={(e) => e.target.select()} className={input} /> : null}
                </>
              ) : null}
              {data.shares.filter((s) => s.file_id === f.id).map((s) => (
                <p key={s.id} className="flex items-center gap-2">
                  {fmt(t.sharedUntil, { date: formatDateTime(s.expires_at, lang) })}
                  {canEdit ? <button type="button" className={smallButtonClass} onClick={() => post({ action: 'share_delete', id: s.id })}>{t.delete}</button> : null}
                </p>
              ))}
              <details>
                <summary className="cursor-pointer font-bold">{t.downloads}</summary>
                {data.downloads.filter((d) => d.file_id === f.id).map((d, i) => <p key={i} className="text-xs">{formatDateTime(d.created_at, lang)} · {d.user_id ? name(d.user_id) : d.via}</p>)}
              </details>
              {data.comments.filter((c) => c.file_id === f.id).map((c) => <p key={c.id}><strong>{name(c.author_id)}:</strong> {c.body}</p>)}
              {canEdit ? <button type="button" className={smallButtonClass} disabled={busy} onClick={() => { const body = window.prompt(t.comment); if (body?.trim()) post({ action: 'comment', file_id: f.id, body }); }}>{t.comment}</button> : null}
            </div>
          ) : null}
        </div>
      ))}
    </EditorCard>
  );
}

const EMPTY_ITEM: MinuteItem = { topic: '', discussion: '', decision: '', task: '', assignee: null, due: null };

function MinutesSection({ data, canEdit, busy, post, pdf }: Props) {
  const t = useDictionary().admin.office;
  const { showToast } = useToast();
  const [edit, setEdit] = useState<{ id?: string; title: string; meeting_date: string; attendees: string; items: MinuteItem[] } | null>(null);
  const item = (i: number, patch: Partial<MinuteItem>) => setEdit((s) => (s ? { ...s, items: s.items.map((x, n) => (n === i ? { ...x, ...patch } : x)) } : s));
  if (edit) {
    return (
      <EditorCard title={edit.title || t.newMinutes}>
        <label className={label}>{t.name}<input value={edit.title} maxLength={200} onChange={(e) => setEdit({ ...edit, title: e.target.value })} className={input} /></label>
        <label className={label}>{t.date}<input type="date" value={edit.meeting_date} onChange={(e) => setEdit({ ...edit, meeting_date: e.target.value })} className={input} /></label>
        <label className={label}>{t.attendees}<input value={edit.attendees} maxLength={2000} onChange={(e) => setEdit({ ...edit, attendees: e.target.value })} className={input} /></label>
        {edit.items.map((x, i) => (
          <fieldset key={i} className={box}>
            <legend className="font-extrabold">{i + 1}.</legend>
            <label className={label}>{t.topic}<input value={x.topic} maxLength={300} onChange={(e) => item(i, { topic: e.target.value })} className={input} /></label>
            <label className={label}>{t.discussion}<textarea value={x.discussion} maxLength={4000} onChange={(e) => item(i, { discussion: e.target.value })} className={input} /></label>
            <label className={label}>{t.decision}<textarea value={x.decision} maxLength={2000} onChange={(e) => item(i, { decision: e.target.value })} className={input} /></label>
            <label className={label}>{t.task}<input value={x.task} maxLength={200} onChange={(e) => item(i, { task: e.target.value })} className={input} /></label>
            <Select text={t.assignee} value={x.assignee ?? ''} onChange={(v) => item(i, { assignee: v || null })} options={data.people.filter((p) => p.staff).map((p) => [p.id, p.name])} />
            <label className={label}>{t.due}<input type="date" value={x.due ?? ''} onChange={(e) => item(i, { due: e.target.value || null })} className={input} /></label>
          </fieldset>
        ))}
        <div className="flex flex-wrap gap-2">
          <button type="button" className={smallButtonClass} onClick={() => setEdit({ ...edit, items: [...edit.items, EMPTY_ITEM] })}>{t.addItem}</button>
          <button type="button" className={smallButtonClass} disabled={busy || !edit.title.trim() || !edit.meeting_date || edit.items.some((x) => !x.topic.trim())} onClick={() => { const { id, ...row } = edit; post({ action: 'minutes', id, row }, () => setEdit(null)); }}>{t.save}</button>
          <button type="button" className={smallButtonClass} onClick={() => setEdit(null)}>{t.cancel}</button>
        </div>
      </EditorCard>
    );
  }
  return (
    <EditorCard title={t.sections.minutes}>
      {canEdit ? <button type="button" className={smallButtonClass} onClick={() => setEdit({ title: '', meeting_date: '', attendees: '', items: [EMPTY_ITEM] })}>{t.newMinutes}</button> : null}
      {data.minutes.map((m) => (
        <div key={m.id} className={box}>
          <p className="font-extrabold">{m.meeting_date} · {m.title}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={smallButtonClass} onClick={() => void pdf({ type: 'minutes', id: m.id })}>PDF</button>
            {canEdit ? <button type="button" className={smallButtonClass} onClick={() => setEdit({ id: m.id, title: m.title, meeting_date: m.meeting_date, attendees: m.attendees, items: m.items })}>{t.edit}</button> : null}
            {canEdit && !m.tasks_at && m.items.some((x) => x.task) ? (
              <button type="button" className={smallButtonClass} disabled={busy} onClick={() => post({ action: 'minutes_tasks', id: m.id }, (res) => showToast(fmt(t.tasksCreated, { n: res.count ?? 0 }), 'success'))}>{t.toTasks}</button>
            ) : null}
          </div>
        </div>
      ))}
    </EditorCard>
  );
}

function Mail({ data, canEdit, busy, post }: Props) {
  const t = useDictionary().admin.office;
  const [edit, setEdit] = useState<{ id?: string; values: Values } | null>(null);
  return (
    <EditorCard title={t.sections.mail}>
      {canEdit ? (
        <FinForm
          key={edit?.id ?? 'new'}
          busy={busy}
          submit={t.save}
          cancel={t.cancel}
          onCancel={edit ? () => setEdit(null) : undefined}
          initial={edit?.values ?? { received_on: null, sender: '', subject: '', status: 'new', note: '', file_id: null }}
          fields={[
            { key: 'received_on', label: t.date, type: 'date' },
            { key: 'sender', label: t.sender },
            { key: 'subject', label: t.subject },
            { key: 'status', label: t.status, type: 'select', options: (['new', 'in_progress', 'done'] as const).map((v) => ({ value: v, label: t.mailStatuses[v] })) },
            { key: 'note', label: t.note, type: 'textarea' },
            { key: 'file_id', label: t.scan, type: 'select', options: [{ value: '', label: '—' }, ...data.files.map((f) => ({ value: f.id, label: f.title }))] },
          ]}
          onSubmit={(v, reset) => post({ action: 'mail', id: edit?.id, row: { ...v, status: v.status ?? 'new' } }, () => { reset(); setEdit(null); })}
        />
      ) : null}
      {data.mail.map((m) => (
        <div key={m.id} className={`${box} flex flex-wrap items-center justify-between`}>
          <span>{m.received_on} · <strong>{m.sender}</strong> · {m.subject}</span>
          <span className="flex gap-2">
            <StatusPill tone={m.status === 'done' ? 'green' : 'amber'}>{t.mailStatuses[m.status]}</StatusPill>
            {canEdit ? <button type="button" className={smallButtonClass} onClick={() => { const { id, ...values } = m; setEdit({ id, values }); }}>{t.edit}</button> : null}
          </span>
        </div>
      ))}
    </EditorCard>
  );
}

function Print({ data, canEdit, pdf }: Props) {
  const t = useDictionary().admin.office;
  const [people, setPeople] = useState('');
  const [heading, setHeading] = useState('Pupen');
  const [flyer, setFlyer] = useState({ title: '', text: '', url: 'https://pupen.org' });
  const [year, setYear] = useState(() => String(new Date().getFullYear()));
  const [loan, setLoan] = useState('');
  const [signature, setSignature] = useState<string | undefined>();
  const [gift, setGift] = useState('');
  if (!canEdit) return <p className="text-sm">{t.readOnly}</p>;
  const list = people.split('\n').map((l) => l.split(';').map((s) => s.trim())).filter((l) => l[0]).map(([name, role]) => ({ name, role: role ?? '' }));
  return (
    <>
      <EditorCard title={t.badges}>
        <label className={label}>{t.badgeHeading}<input value={heading} maxLength={60} onChange={(e) => setHeading(e.target.value)} className={input} /></label>
        <label className={label}>{t.badgePeople}<textarea rows={5} value={people} onChange={(e) => setPeople(e.target.value)} className={input} /></label>
        <button type="button" className={smallButtonClass} disabled={!list.length} onClick={() => void pdf({ type: 'badges', heading, people: list.slice(0, 160) })}>PDF</button>
      </EditorCard>
      <EditorCard title={t.flyer}>
        {(['title', 'text', 'url'] as const).map((k) => (
          <label key={k} className={label}>{t.flyerFields[k]}<input value={flyer[k]} onChange={(e) => setFlyer({ ...flyer, [k]: e.target.value })} className={input} /></label>
        ))}
        <button type="button" className={smallButtonClass} disabled={!flyer.title.trim()} onClick={() => void pdf({ type: 'flyer', ...flyer })}>PDF</button>
      </EditorCard>
      <EditorCard title={t.annual}>
        <label className={label}>{t.year}<input type="number" min={2020} max={2100} value={year} onChange={(e) => setYear(e.target.value)} className={input} /></label>
        <button type="button" className={smallButtonClass} onClick={() => void pdf({ type: 'annual', year: Number(year) })}>PDF</button>
      </EditorCard>
      <EditorCard title={t.loan}>
        <Select text={t.loan} value={loan} onChange={setLoan} options={data.loans.map((l) => [l.id, `${l.borrower_name} · ${l.starts_at.slice(0, 10)}`])} />
        <SignaturePad key={loan} label={t.signature} clear={t.clear} onChange={setSignature} />
        <button type="button" className={smallButtonClass} disabled={!loan} onClick={() => void pdf({ type: 'loan', id: loan, signature })}>PDF</button>
      </EditorCard>
      <EditorCard title={t.gift}>
        <Select text={t.gift} value={gift} onChange={setGift} options={data.gifts.map((g) => [g.code, `${g.code} · ${g.value} Kč`])} />
        <button type="button" className={smallButtonClass} disabled={!gift} onClick={() => void pdf({ type: 'gift', code: gift })}>PDF</button>
      </EditorCard>
    </>
  );
}

function Templates({ data, canEdit, busy, post, refresh }: Props) {
  const t = useDictionary().admin.office;
  const { showToast } = useToast();
  const [edit, setEdit] = useState<(Template & { isNew?: boolean }) | null>(null);
  const [signer, setSigner] = useState(data.signer);
  const uploadSignature = async (file?: File) => {
    if (!file) return;
    const body = new FormData();
    body.set('signature', '1');
    body.set('file', file);
    const { data: auth } = await getSupabase().auth.getSession();
    const res = await fetch('/api/admin/office/upload', { method: 'POST', headers: { Authorization: `Bearer ${auth.session?.access_token ?? ''}` }, body });
    showToast(res.ok ? t.saved : t.uploadError, res.ok ? 'success' : 'error');
    refresh();
  };
  if (edit) {
    const text = (k: 'name_cs' | 'name_en' | 'title_cs' | 'title_en', title: string) => (
      <label key={k} className={label}>{title}<input value={edit[k]} maxLength={200} onChange={(e) => setEdit({ ...edit, [k]: e.target.value })} className={input} /></label>
    );
    const area = (k: 'body_cs' | 'body_en', title: string) => (
      <label key={k} className={label}>{title}<textarea rows={10} value={edit[k]} maxLength={20000} onChange={(e) => setEdit({ ...edit, [k]: e.target.value })} className={input} /></label>
    );
    const save = () => {
      const { key, isNew: _isNew, ...rest } = edit;
      void _isNew;
      const { updated_at: _updated, ...row } = rest as typeof rest & { updated_at?: string };
      void _updated;
      post({ action: 'template', key, row }, () => setEdit(null));
    };
    return (
      <EditorCard title={edit.name_cs || t.newTemplate}>
        {edit.isNew ? <label className={label}>{t.key}<input value={edit.key} maxLength={40} onChange={(e) => setEdit({ ...edit, key: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '') })} className={input} /></label> : null}
        {text('name_cs', `${t.name} (CZ)`)}
        {text('name_en', `${t.name} (EN)`)}
        {text('title_cs', `${t.docTitle} (CZ)`)}
        {text('title_en', `${t.docTitle} (EN)`)}
        <p className="text-xs font-medium text-black dark:text-white">{t.syntax}</p>
        {area('body_cs', `${t.body} (CZ)`)}
        {area('body_en', `${t.body} (EN)`)}
        <label className={label}>{t.checklist}<textarea value={edit.checklist.join('\n')} onChange={(e) => setEdit({ ...edit, checklist: e.target.value.split('\n') })} className={input} /></label>
        {(['letterhead', 'verifiable'] as const).map((k) => (
          <label key={k} className="flex items-center gap-2 text-sm font-bold text-black dark:text-white"><input type="checkbox" checked={edit[k]} onChange={(e) => setEdit({ ...edit, [k]: e.target.checked })} />{t[k]}</label>
        ))}
        <div className="flex gap-2">
          <button type="button" className={smallButtonClass} disabled={busy || edit.key.length < 2 || !edit.name_cs.trim()} onClick={() => { edit.checklist = edit.checklist.map((s) => s.trim()).filter(Boolean); save(); }}>{t.save}</button>
          <button type="button" className={smallButtonClass} onClick={() => setEdit(null)}>{t.cancel}</button>
        </div>
      </EditorCard>
    );
  }
  return (
    <>
      <EditorCard title={t.sections.templates}>
        {canEdit ? <button type="button" className={smallButtonClass} onClick={() => setEdit({ key: '', name_cs: '', name_en: '', title_cs: '', title_en: '', body_cs: '', body_en: '', letterhead: true, verifiable: false, checklist: [], isNew: true })}>{t.newTemplate}</button> : null}
        {data.templates.map((tpl) => (
          <div key={tpl.key} className={`${box} flex flex-wrap items-center justify-between`}>
            <span>{tpl.name_cs}</span>
            {canEdit ? <button type="button" className={smallButtonClass} onClick={() => setEdit(tpl)}>{t.edit}</button> : null}
          </div>
        ))}
      </EditorCard>
      <EditorCard title={t.signer}>
        <p className="text-sm text-black dark:text-white">{t.signerNote}</p>
        <label className={label}>{t.signerName}<input value={signer.name} maxLength={120} onChange={(e) => setSigner({ ...signer, name: e.target.value })} className={input} /></label>
        <label className={label}>{t.signerRole}<input value={signer.role} maxLength={120} onChange={(e) => setSigner({ ...signer, role: e.target.value })} className={input} /></label>
        <fieldset className={box}>
          <legend className="font-extrabold">{t.signerAllowed}</legend>
          {data.people.filter((p) => p.staff).map((p) => (
            <label key={p.id} className="flex items-center gap-2"><input type="checkbox" checked={signer.allowed.includes(p.id)} onChange={(e) => setSigner({ ...signer, allowed: e.target.checked ? [...signer.allowed, p.id] : signer.allowed.filter((x) => x !== p.id) })} />{p.name}</label>
          ))}
        </fieldset>
        <label className="block text-sm font-bold text-black dark:text-white">{t.signatureImage} {data.signer.signature_path ? '✓' : ''}<input type="file" accept="image/png,image/jpeg" onChange={(e) => void uploadSignature(e.target.files?.[0])} /></label>
        {canEdit ? <button type="button" className={smallButtonClass} disabled={busy} onClick={() => post({ action: 'signer', name: signer.name, role: signer.role, allowed: signer.allowed })}>{t.save}</button> : null}
      </EditorCard>
    </>
  );
}
