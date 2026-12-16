'use client';

/* eslint-disable @next/next/no-img-element -- náhledy z knihovny a příspěvků */
import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { smallButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { useToast } from '@/app/context/ToastContext';
import { authFetch } from '@/lib/auth-fetch';
import { fmt } from '@/lib/format';
import { csvCell } from '@/lib/inventory';
import { BLOCK_TYPES, CHANNELS, POST_STAGES, SEGMENTS, renderHtml, utmUrl, type Block } from '@/lib/newsletter';
import { downloadWithAuth } from '@/lib/office-client';
import { TEAM_KEYS } from '@/lib/teams';
import { useAdminErrorMessage } from '../useAdminErrorMessage';
import { EditorCard, StatusPill, fromLocalInput, toLocalInput } from './editor';
import FinForm, { type Field, type Values } from './FinForm';
import { LoadError, Loading, formatDateTime } from './shared';

type Row = Record<string, unknown> & { id: string };
type Campaign = Row & { slug: string; kind: string; subject: string; subject_b: string; ab_percent: number; blocks: Block[]; segments: string[]; recipients: string[]; public_archive: boolean; status: string; scheduled_at: string | null };
type Post = Row & { title: string; campaign: string; channels: string[]; stage: (typeof POST_STAGES)[number]; publish_at: string | null; brief: string; copy: string; hashtags: string; image: string; url: string; designer_id: string | null; writer_id: string | null; event_id: string | null; reach: number; clicks: number; show_on_home: boolean };
type Data = {
  campaigns: Campaign[]; subscribers: (Row & { email: string; name: string; segments: string[]; status: string; source: string })[];
  sends: { campaign_id: string; status: string; opened_at: string | null; clicked_at: string | null; unsubscribed_at: string | null; email: string; sent_at: string | null }[];
  posts: Post[]; snippets: Row[]; places: Row[]; contacts: Row[]; press: Row[]; media: (Row & { url: string; title: string; tags: string[]; consent: string })[]; days: (Row & { month: number; day: number; title: string })[];
  notices: (Row & { title: string; team: string | null; emailed_at: string | null })[];
  inbox: (Row & { from_email: string; from_name: string; subject: string; body: string; received_at: string; status: string; assignee: string | null; replies: { at: string; by: string; text: string }[] })[];
  teams: { team: string; user_id: string }[]; events: { id: string; slug: string; title_cs: string }[]; registrations: string[];
  people: { id: string; name: string; staff: boolean }[]; mailcow: boolean; inboxConfigured: boolean; webmail: string;
};
type Props = { data: Data; canEdit: boolean; busy: boolean; post: (body: unknown, done?: (r: { count?: number }) => void) => void };

const SECTIONS = ['campaigns', 'subscribers', 'posts', 'library', 'inbox', 'notices', 'mail'] as const;
const box = 'space-y-2 rounded-xl border-2 border-black p-3 text-sm font-medium text-black dark:border-white dark:text-white';
const input = 'mt-1 w-full rounded-xl border-2 border-black bg-white px-3 py-2 text-sm font-medium normal-case dark:border-white dark:bg-black';
const label = 'block text-xs font-black uppercase text-black dark:text-white';
const row = 'flex flex-wrap items-center justify-between gap-2';

function csv(name: string, rows: (string | number)[][]) {
  const url = URL.createObjectURL(new Blob(['﻿' + rows.map((r) => r.map(csvCell).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

export default function PrTab({ canEdit }: { canEdit: boolean }) {
  const t = useDictionary().admin.pr;
  const errorMessage = useAdminErrorMessage();
  const { showToast } = useToast();
  const client = useQueryClient();
  const [section, setSection] = useState<(typeof SECTIONS)[number]>('campaigns');
  const query = useQuery({ queryKey: ['admin', 'pr'], queryFn: () => authFetch<Data>('/api/admin/pr') });
  const mutation = useMutation({
    mutationFn: (body: unknown) => authFetch<{ count?: number }>('/api/admin/pr', { method: 'POST', body: JSON.stringify(body) }),
    onSuccess: (r) => {
      showToast(r.count === undefined ? t.saved : fmt(t.sentCount, { n: r.count }), 'success');
      void client.invalidateQueries({ queryKey: ['admin', 'pr'] });
    },
    onError: (e) => showToast(errorMessage(e), 'error'),
  });
  if (query.isPending) return <Loading />;
  if (query.isError) return <LoadError message={errorMessage(query.error)} onRetry={() => void query.refetch()} />;
  const props: Props = { data: query.data, canEdit, busy: mutation.isPending, post: (body, done) => mutation.mutate(body, { onSuccess: (r) => done?.(r) }) };
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-2">
        {SECTIONS.map((s) => (
          <button key={s} type="button" aria-pressed={section === s} className={`${smallButtonClass} ${section === s ? 'ring-2 ring-green-500' : ''}`} onClick={() => setSection(s)}>{t.sections[s]}</button>
        ))}
      </div>
      {section === 'campaigns' ? <Campaigns {...props} /> : null}
      {section === 'subscribers' ? <Subscribers {...props} /> : null}
      {section === 'posts' ? <Posts {...props} /> : null}
      {section === 'library' ? <Library {...props} /> : null}
      {section === 'inbox' ? <Inbox {...props} /> : null}
      {section === 'notices' ? <Notices {...props} /> : null}
      {section === 'mail' ? <MailAdmin {...props} /> : null}
    </div>
  );
}

function Checks({ options, value, onChange }: { options: [string, string][]; value: string[]; onChange: (v: string[]) => void }) {
  return (
    <div className="flex flex-wrap gap-3 text-sm font-bold text-black dark:text-white">
      {options.map(([v, name]) => (
        <label key={v} className="flex items-center gap-1"><input type="checkbox" checked={value.includes(v)} onChange={(e) => onChange(e.target.checked ? [...value, v] : value.filter((x) => x !== v))} />{name}</label>
      ))}
    </div>
  );
}

const EMPTY_CAMPAIGN = { id: '', slug: '', kind: 'newsletter', subject: '', subject_b: '', ab_percent: 0, blocks: [] as Block[], segments: [] as string[], recipients: [] as string[], public_archive: false, status: 'draft', scheduled_at: null } as Campaign;

function Campaigns({ data, canEdit, busy, post }: Props) {
  const t = useDictionary().admin.pr;
  const lang = useLang();
  const [edit, setEdit] = useState<Campaign | null>(null);
  const [at, setAt] = useState('');
  const [drag, setDrag] = useState<number | null>(null);
  const set = (patch: Partial<Campaign>) => setEdit((c) => (c ? ({ ...c, ...patch } as Campaign) : c));
  const block = (i: number, patch: Partial<Block>) => set({ blocks: edit!.blocks.map((b, n) => (n === i ? { ...b, ...patch } : b)) });
  const move = (from: number, to: number) => {
    const next = [...edit!.blocks];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    set({ blocks: next });
  };
  const save = () => {
    const { kind, subject, subject_b, ab_percent, blocks, segments, recipients, public_archive } = edit!;
    post({ action: 'save', entity: 'campaign', id: edit!.id || undefined, row: { kind, subject, subject_b, ab_percent, blocks, segments, recipients, public_archive } }, () => setEdit(null));
  };
  if (edit) {
    return (
      <EditorCard title={edit.subject || t.newCampaign}>
        <label className={label}>{t.kind}
          <select value={edit.kind} onChange={(e) => set({ kind: e.target.value })} className={input}>
            {(['newsletter', 'welcome1', 'welcome2', 'welcome3', 'assembly', 'outreach'] as const).map((k) => <option key={k} value={k}>{t.kinds[k]}</option>)}
          </select>
        </label>
        <label className={label}>{t.subject}<input value={edit.subject} maxLength={200} onChange={(e) => set({ subject: e.target.value })} className={input} /></label>
        {edit.kind === 'newsletter' ? (
          <>
            <label className={label}>{t.subjectB}<input value={edit.subject_b} maxLength={200} onChange={(e) => set({ subject_b: e.target.value })} className={input} /></label>
            {edit.subject_b ? <label className={label}>{t.abPercent}<input type="number" min={0} max={50} value={edit.ab_percent} onChange={(e) => set({ ab_percent: Math.max(0, Math.min(50, Number(e.target.value) || 0)) })} className={input} /></label> : null}
            <p className={label}>{t.segments}</p>
            <Checks options={SEGMENTS.map((s) => [s, t.segmentNames[s]])} value={edit.segments} onChange={(segments) => set({ segments })} />
          </>
        ) : null}
        {edit.kind === 'outreach' ? (
          <>
            <label className={label}>{t.recipients}<textarea value={edit.recipients.join('\n')} onChange={(e) => set({ recipients: e.target.value.split(/[\s,;]+/) })} className={input} /></label>
            <select aria-label={t.useTemplate} value="" onChange={(e) => { const s = data.snippets.find((x) => x.id === e.target.value); if (s) set({ subject: edit.subject || String(s.title), blocks: [...edit.blocks, { type: 'text', text: String(s.body), url: '' }] }); }} className={input}>
              <option value="">{t.useTemplate}</option>
              {data.snippets.filter((s) => s.kind === 'outreach').map((s) => <option key={s.id} value={s.id}>{String(s.title)}</option>)}
            </select>
          </>
        ) : null}
        {edit.blocks.map((b, i) => (
          <fieldset key={i} className={box} draggable onDragStart={() => setDrag(i)} onDragOver={(e) => e.preventDefault()} onDrop={() => { if (drag !== null && drag !== i) move(drag, i); setDrag(null); }}>
            <legend className="cursor-move font-extrabold">{t.blocks[b.type]}</legend>
            {b.type !== 'divider' ? <textarea aria-label={t.blockText} rows={b.type === 'text' ? 4 : 1} value={b.text} maxLength={5000} onChange={(e) => block(i, { text: e.target.value })} className={input} /> : null}
            {b.type === 'button' || b.type === 'image' ? <input aria-label={t.blockUrl} placeholder="https://" value={b.url} onChange={(e) => block(i, { url: e.target.value })} className={input} /> : null}
            <div className="flex gap-2">
              <button type="button" className={smallButtonClass} disabled={i === 0} aria-label={t.up} onClick={() => move(i, i - 1)}>↑</button>
              <button type="button" className={smallButtonClass} disabled={i === edit.blocks.length - 1} aria-label={t.down} onClick={() => move(i, i + 1)}>↓</button>
              <button type="button" className={smallButtonClass} onClick={() => set({ blocks: edit.blocks.filter((_, n) => n !== i) })}>{t.delete}</button>
            </div>
          </fieldset>
        ))}
        <div className="flex flex-wrap gap-2">
          {BLOCK_TYPES.map((type) => <button key={type} type="button" className={smallButtonClass} onClick={() => set({ blocks: [...edit.blocks, { type, text: '', url: '' }] })}>+ {t.blocks[type]}</button>)}
        </div>
        <p className={label}>{t.preview}</p>
        <div className="rounded-xl border-2 border-black bg-white p-4 dark:border-white" dangerouslySetInnerHTML={{ __html: renderHtml(edit.blocks) }} />
        {edit.kind === 'newsletter' ? <label className="flex items-center gap-2 text-sm font-bold text-black dark:text-white"><input type="checkbox" checked={edit.public_archive} onChange={(e) => set({ public_archive: e.target.checked })} />{t.publicArchive}</label> : null}
        <div className="flex gap-2">
          {canEdit ? <button type="button" className={smallButtonClass} disabled={busy || !edit.subject.trim()} onClick={() => { edit.recipients = edit.recipients.filter((r) => r.includes('@')); save(); }}>{t.save}</button> : null}
          <button type="button" className={smallButtonClass} onClick={() => setEdit(null)}>{t.cancel}</button>
        </div>
      </EditorCard>
    );
  }
  return (
    <EditorCard title={t.sections.campaigns}>
      {canEdit ? (
        <div className="flex flex-wrap gap-2">
          <button type="button" className={smallButtonClass} onClick={() => setEdit(EMPTY_CAMPAIGN)}>{t.newCampaign}</button>
          <button type="button" className={smallButtonClass} disabled={busy} onClick={() => post({ action: 'compose' })}>{t.compose}</button>
        </div>
      ) : null}
      <label className={label}>{t.sendAt}<input type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} className={input} /></label>
      {data.campaigns.map((c) => {
        const sends = data.sends.filter((s) => s.campaign_id === c.id);
        const count = (f: (s: Data['sends'][number]) => unknown) => sends.filter(f).length;
        const sendable = ['newsletter', 'assembly', 'outreach'].includes(c.kind) && ['draft', 'scheduled'].includes(c.status);
        return (
          <div key={c.id} className={box}>
            <p className={row}>
              <span className="font-extrabold">{c.subject} · {t.kinds[c.kind as keyof typeof t.kinds]}</span>
              <StatusPill tone={c.status === 'sent' ? 'green' : c.status === 'draft' ? 'neutral' : 'amber'}>{t.statuses[c.status as keyof typeof t.statuses]}{c.scheduled_at && c.status === 'scheduled' ? ` ${formatDateTime(c.scheduled_at, lang)}` : ''}</StatusPill>
            </p>
            {sends.length ? <p>{fmt(t.stats, { sent: count((s) => s.status === 'sent'), failed: count((s) => s.status === 'failed'), opened: count((s) => s.opened_at), clicked: count((s) => s.clicked_at), unsub: count((s) => s.unsubscribed_at) })}</p> : null}
            <div className="flex flex-wrap gap-2">
              <button type="button" className={smallButtonClass} onClick={() => setEdit(c)}>{t.edit}</button>
              {canEdit ? <button type="button" className={smallButtonClass} onClick={() => setEdit({ ...c, id: '', status: 'draft', public_archive: false })}>{t.duplicate}</button> : null}
              {canEdit ? <button type="button" className={smallButtonClass} disabled={busy} onClick={() => post({ action: 'test', id: c.id })}>{t.test}</button> : null}
              {canEdit && sendable ? <button type="button" className={smallButtonClass} disabled={busy} onClick={() => window.confirm(at ? t.scheduleConfirm : t.sendConfirm) && post({ action: 'send', id: c.id, at: at ? fromLocalInput(at) : null })}>{at ? t.schedule : t.send}</button> : null}
              {c.kind === 'assembly' && sends.length ? <button type="button" className={smallButtonClass} onClick={() => csv('dorucenka.csv', sends.map((s) => [s.email, s.status, s.sent_at ?? '']))}>{t.deliveryLog}</button> : null}
              {canEdit && c.status === 'draft' ? <button type="button" className={smallButtonClass} onClick={() => window.confirm(t.deleteConfirm) && post({ action: 'delete', entity: 'campaign', id: c.id })}>{t.delete}</button> : null}
            </div>
          </div>
        );
      })}
    </EditorCard>
  );
}

function Subscribers({ data, canEdit, busy, post }: Props) {
  const t = useDictionary().admin.pr;
  const [search, setSearch] = useState('');
  const rows = data.subscribers.filter((s) => `${s.email} ${s.name}`.toLowerCase().includes(search.toLowerCase()));
  return (
    <EditorCard title={t.sections.subscribers}>
      {canEdit ? (
        <FinForm
          busy={busy}
          submit={t.invite}
          initial={{ email: '', name: '', segment: null }}
          fields={[{ key: 'email', label: t.email }, { key: 'name', label: t.name }, { key: 'segment', label: t.segments, type: 'select', options: [{ value: '', label: '—' }, ...SEGMENTS.map((s) => ({ value: s, label: t.segmentNames[s] }))] }]}
          onSubmit={(v, reset) => post({ action: 'subscribe', email: String(v.email).trim(), name: String(v.name), segments: v.segment ? [v.segment] : [] }, reset)}
        />
      ) : null}
      <button type="button" className={smallButtonClass} onClick={() => csv('odberatele.csv', data.subscribers.filter((s) => s.status === 'active').map((s) => [s.email, s.name, s.segments.join(',')]))}>{t.export}</button>
      <input aria-label={t.search} placeholder={t.search} value={search} onChange={(e) => setSearch(e.target.value)} className={input} />
      {rows.slice(0, 200).map((s) => (
        <div key={s.id} className={`${box} ${row}`}>
          <span>{s.email} {s.name} · {s.segments.map((x) => t.segmentNames[x as keyof typeof t.segmentNames]).join(', ')}</span>
          <span className="flex gap-2">
            <StatusPill tone={s.status === 'active' ? 'green' : s.status === 'pending' ? 'amber' : 'neutral'}>{t.subscriberStatuses[s.status as keyof typeof t.subscriberStatuses]}</StatusPill>
            {canEdit && s.status === 'active' ? <button type="button" className={smallButtonClass} onClick={() => post({ action: 'save', entity: 'subscriber', id: s.id, row: { name: s.name, segments: s.segments, status: 'unsubscribed' } })}>{t.unsubscribe}</button> : null}
            {canEdit ? <button type="button" className={smallButtonClass} onClick={() => window.confirm(t.deleteConfirm) && post({ action: 'delete', entity: 'subscriber', id: s.id })}>{t.delete}</button> : null}
          </span>
        </div>
      ))}
    </EditorCard>
  );
}

const EMPTY_POST = { id: '', title: '', campaign: '', channels: [] as string[], stage: 'brief', publish_at: null, brief: '', copy: '', hashtags: '', image: '', url: '', designer_id: null, writer_id: null, event_id: null, reach: 0, clicks: 0, show_on_home: false } as unknown as Post;

function Posts({ data, canEdit, busy, post }: Props) {
  const t = useDictionary().admin.pr;
  const lang = useLang();
  const [edit, setEdit] = useState<Post | null>(null);
  const [utm, setUtm] = useState({ url: 'https://pupen.org', source: 'instagram', medium: 'social', campaign: '' });
  const set = (patch: Partial<Post>) => setEdit((p) => (p ? ({ ...p, ...patch } as Post) : p));
  const name = (id: string | null) => data.people.find((p) => p.id === id)?.name ?? '—';
  if (edit) {
    const field = (k: 'title' | 'campaign' | 'image' | 'url', title: string) => <label key={k} className={label}>{title}<input value={edit[k]} onChange={(e) => set({ [k]: e.target.value } as Partial<Post>)} className={input} /></label>;
    const area = (k: 'brief' | 'copy' | 'hashtags', title: string) => <label className={label}>{title}<textarea rows={3} value={edit[k]} onChange={(e) => set({ [k]: e.target.value } as Partial<Post>)} className={input} /></label>;
    const person = (k: 'designer_id' | 'writer_id', title: string) => (
      <label className={label}>{title}
        <select value={edit[k] ?? ''} onChange={(e) => set({ [k]: e.target.value || null } as Partial<Post>)} className={input}>
          <option value="">—</option>
          {data.people.filter((p) => p.staff).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </label>
    );
    const save = () => {
      const { title, campaign, channels, stage, publish_at, brief, copy, hashtags, image, url, designer_id, writer_id, event_id, reach, clicks, show_on_home } = edit;
      post({ action: 'save', entity: 'post', id: edit.id || undefined, row: { title, campaign, channels, stage, publish_at, brief, copy, hashtags, image, url, designer_id, writer_id, event_id, reach, clicks, show_on_home } }, () => setEdit(null));
    };
    return (
      <EditorCard title={edit.title || t.newPost}>
        {field('title', t.title)}
        {field('campaign', t.campaignName)}
        <Checks options={CHANNELS.map((c) => [c, t.channels[c]])} value={edit.channels} onChange={(channels) => set({ channels })} />
        <label className={label}>{t.stage}
          <select value={edit.stage} onChange={(e) => set({ stage: e.target.value as Post['stage'] })} className={input}>
            {POST_STAGES.map((s) => <option key={s} value={s}>{t.stages[s]}</option>)}
          </select>
        </label>
        <label className={label}>{t.publishAt}<input type="datetime-local" value={toLocalInput(edit.publish_at)} onChange={(e) => set({ publish_at: fromLocalInput(e.target.value) })} className={input} /></label>
        <label className={label}>{t.event}
          <select value={edit.event_id ?? ''} onChange={(e) => set({ event_id: e.target.value || null })} className={input}>
            <option value="">—</option>
            {data.events.map((e) => <option key={e.id} value={e.id}>{e.title_cs}</option>)}
          </select>
        </label>
        {person('designer_id', t.designer)}
        {person('writer_id', t.writer)}
        {area('brief', t.brief)}
        {area('copy', t.copy)}
        {area('hashtags', t.hashtags)}
        <select aria-label={t.useTemplate} value="" onChange={(e) => { const s = data.snippets.find((x) => x.id === e.target.value); if (s) set(s.kind === 'hashtag' ? { hashtags: `${edit.hashtags} ${String(s.body)}`.trim() } : { copy: `${edit.copy}\n${String(s.body)}`.trim() }); }} className={input}>
          <option value="">{t.useTemplate}</option>
          {data.snippets.filter((s) => ['hashtag', 'bio', 'caption'].includes(String(s.kind))).map((s) => <option key={s.id} value={s.id}>{String(s.title)}</option>)}
        </select>
        {field('image', t.imageUrl)}
        {field('url', t.postUrl)}
        {(['reach', 'clicks'] as const).map((k) => <label key={k} className={label}>{t[k]}<input type="number" min={0} value={edit[k]} onChange={(e) => set({ [k]: Math.max(0, Math.floor(Number(e.target.value) || 0)) } as Partial<Post>)} className={input} /></label>)}
        <label className="flex items-center gap-2 text-sm font-bold text-black dark:text-white"><input type="checkbox" checked={edit.show_on_home} onChange={(e) => set({ show_on_home: e.target.checked })} />{t.showOnHome}</label>
        <p className={label}>{t.preview}</p>
        <div className="grid gap-3 sm:grid-cols-3">
          {(['instagram', 'facebook', 'linkedin'] as const).map((c) => (
            <div key={c} className={box}>
              <p className="font-extrabold">{t.channels[c]} · pupen</p>
              {c === 'instagram' && /^https?:\/\//.test(edit.image) ? <img src={edit.image} alt="" className="aspect-square w-full rounded-xl object-cover" /> : null}
              <p className="whitespace-pre-line">{c === 'instagram' ? edit.copy.slice(0, 125) : edit.copy}{c === 'instagram' && edit.copy.length > 125 ? '…' : ''}</p>
              <p className="text-green-700 dark:text-green-400">{edit.hashtags}</p>
              {c !== 'instagram' && /^https?:\/\//.test(edit.image) ? <img src={edit.image} alt="" className="w-full rounded-xl" /> : null}
            </div>
          ))}
        </div>
        <div className="flex gap-2">
          {canEdit ? <button type="button" className={smallButtonClass} disabled={busy || !edit.title.trim()} onClick={save}>{t.save}</button> : null}
          <button type="button" className={smallButtonClass} onClick={() => setEdit(null)}>{t.cancel}</button>
        </div>
      </EditorCard>
    );
  }
  const planned = [...data.posts].sort((a, b) => (a.publish_at ?? '9').localeCompare(b.publish_at ?? '9'));
  return (
    <>
      <EditorCard title={t.sections.posts}>
        {canEdit ? <button type="button" className={smallButtonClass} onClick={() => setEdit(EMPTY_POST)}>{t.newPost}</button> : null}
        {planned.map((p) => (
          <div key={p.id} className={`${box} ${row}`}>
            <span>{p.publish_at ? formatDateTime(p.publish_at, lang) : '—'} · <strong>{p.title}</strong> {p.campaign ? `· ${p.campaign}` : ''} · {p.channels.map((c) => t.channels[c as keyof typeof t.channels]).join(', ')} · {name(p.writer_id)} / {name(p.designer_id)}</span>
            <span className="flex gap-2">
              <StatusPill tone={p.stage === 'published' ? 'green' : 'amber'}>{t.stages[p.stage]}</StatusPill>
              <button type="button" className={smallButtonClass} onClick={() => setEdit(p)}>{t.edit}</button>
              {canEdit ? <button type="button" className={smallButtonClass} onClick={() => window.confirm(t.deleteConfirm) && post({ action: 'delete', entity: 'post', id: p.id })}>{t.delete}</button> : null}
            </span>
          </div>
        ))}
      </EditorCard>
      <EditorCard title={t.performance}>
        {data.events.map((e) => {
          const posts = data.posts.filter((p) => p.event_id === e.id);
          const registrations = data.registrations.filter((r) => r === e.id).length;
          if (!posts.length) return null;
          const reach = posts.reduce((s, p) => s + p.reach, 0);
          const clicks = posts.reduce((s, p) => s + p.clicks, 0);
          return <p key={e.id} className={box}>{fmt(t.performanceRow, { title: e.title_cs, reach, clicks, registrations, rate: clicks ? Math.round((registrations / clicks) * 100) : 0 })}</p>;
        })}
      </EditorCard>
      <EditorCard title={t.saveTheDate}>
        {data.events.slice(0, 10).map((e) => (
          <div key={e.id} className={`${box} ${row}`}>
            <span>{e.title_cs}</span>
            <span className="flex gap-2">
              <button type="button" className={smallButtonClass} onClick={() => void downloadWithAuth(`/api/admin/pr/graphic?event=${e.id}`, `save-the-date-${e.slug}.png`)}>PNG</button>
              <button type="button" className={smallButtonClass} onClick={() => void navigator.clipboard.writeText(fmt(t.saveTheDateText, { title: e.title_cs, url: utmUrl(`https://pupen.org/cs/akce/${e.slug}`, 'instagram', 'social', e.slug) }))}>{t.copyText}</button>
            </span>
          </div>
        ))}
      </EditorCard>
      <EditorCard title={t.utm}>
        {(['url', 'source', 'medium', 'campaign'] as const).map((k) => <label key={k} className={label}>{k}<input value={utm[k]} onChange={(e) => setUtm({ ...utm, [k]: e.target.value })} className={input} /></label>)}
        <input readOnly aria-label={t.utm} value={utmUrl(utm.url, utm.source, utm.medium, utm.campaign)} onFocus={(e) => e.target.select()} className={input} />
      </EditorCard>
    </>
  );
}

/** Obecná evidence: seznam + formulář popsaný poli. */
function Ledger({ entity, title, rows, fields, empty, render, canEdit, busy, post, lists = [] }: Props & { entity: string; title: string; rows: Row[]; fields: Field[]; empty: Values; render: (r: Row) => React.ReactNode; lists?: string[] }) {
  const t = useDictionary().admin.pr;
  const [edit, setEdit] = useState<{ id?: string; values: Values } | null>(null);
  const values = (r: Row): Values => Object.fromEntries(Object.keys(empty).map((k) => [k, lists.includes(k) ? (r[k] as string[]).join(', ') : (r[k] as Values[string])]));
  return (
    <EditorCard title={title}>
      {canEdit ? (
        <FinForm
          key={edit?.id ?? 'new'}
          busy={busy}
          submit={t.save}
          cancel={t.cancel}
          onCancel={edit ? () => setEdit(null) : undefined}
          fields={fields}
          initial={edit?.values ?? empty}
          onSubmit={(v, reset) => {
            const out: Record<string, unknown> = { ...v };
            for (const k of lists) out[k] = String(v[k] ?? '').split(',').map((s) => s.trim()).filter(Boolean);
            for (const f of fields) if (f.type === 'number') out[f.key] = Number(v[f.key]);
            post({ action: 'save', entity, id: edit?.id, row: out }, () => { reset(); setEdit(null); });
          }}
        />
      ) : null}
      {rows.map((r) => (
        <div key={r.id} className={`${box} ${row}`}>
          <span>{render(r)}</span>
          {canEdit ? (
            <span className="flex gap-2">
              <button type="button" className={smallButtonClass} onClick={() => setEdit({ id: r.id, values: values(r) })}>{t.edit}</button>
              <button type="button" className={smallButtonClass} onClick={() => window.confirm(t.deleteConfirm) && post({ action: 'delete', entity, id: r.id })}>{t.delete}</button>
            </span>
          ) : null}
        </div>
      ))}
    </EditorCard>
  );
}

const options = (o: Record<string, string>) => Object.entries(o).map(([value, label]) => ({ value, label }));

function Library(props: Props) {
  const t = useDictionary().admin.pr;
  const f = t.fields;
  const [today] = useState(() => new Date());
  const [tag, setTag] = useState('');
  const { data } = props;
  const s = (r: Row, k: string) => String(r[k] ?? '');
  const dayKey = (d: { month: number; day: number }) => (d.month * 100 + d.day - (today.getMonth() + 1) * 100 - today.getDate() + 1300) % 1300;
  return (
    <>
      <Ledger {...props} entity="snippet" title={t.snippets} rows={data.snippets} empty={{ kind: 'caption', title: '', body: '' }} fields={[{ key: 'kind', label: f.kind, type: 'select', options: options(t.snippetKinds) }, { key: 'title', label: f.title }, { key: 'body', label: f.body, type: 'textarea' }]} render={(r) => <><strong>{s(r, 'title')}</strong> · {t.snippetKinds[s(r, 'kind') as keyof typeof t.snippetKinds]}<br />{s(r, 'body')}</>} />
      <label className={label}>{t.tagSearch}<input value={tag} onChange={(e) => setTag(e.target.value)} className={input} /></label>
      <Ledger {...props} entity="media" title={t.media} lists={['tags']} rows={data.media.filter((m) => !tag || `${m.title} ${m.tags.join(' ')}`.toLowerCase().includes(tag.toLowerCase()))} empty={{ url: '', title: '', tags: '', consent: 'unknown', note: '' }} fields={[{ key: 'url', label: f.url }, { key: 'title', label: f.title }, { key: 'tags', label: f.tags }, { key: 'consent', label: f.consent, type: 'select', options: options(t.consents) }, { key: 'note', label: f.note }]} render={(r) => <><a href={s(r, 'url')} target="_blank" rel="noopener noreferrer" className="underline">{s(r, 'title') || s(r, 'url')}</a> · {(r.tags as string[]).join(', ')} <StatusPill tone={r.consent === 'granted' ? 'green' : r.consent === 'forbidden' ? 'red' : 'amber'}>{t.consents[s(r, 'consent') as keyof typeof t.consents]}</StatusPill></>} />
      <Ledger {...props} entity="place" title={t.places} rows={data.places} empty={{ place: '', what: '', hung_on: null, remove_on: null, removed: false }} fields={[{ key: 'place', label: f.place }, { key: 'what', label: f.what }, { key: 'hung_on', label: f.hungOn, type: 'date' }, { key: 'remove_on', label: f.removeOn, type: 'date' }, { key: 'removed', label: f.removed, type: 'check' }]} render={(r) => <><strong>{s(r, 'place')}</strong> · {s(r, 'what')} · {s(r, 'remove_on')} {!r.removed && r.remove_on && s(r, 'remove_on') < today.toISOString().slice(0, 10) ? <StatusPill tone="red">{t.overdue}</StatusPill> : null}</>} />
      <Ledger {...props} entity="contact" title={t.contacts} rows={data.contacts} empty={{ kind: 'media', name: '', org: '', email: '', phone: '', note: '' }} fields={[{ key: 'kind', label: f.kind, type: 'select', options: options(t.contactKinds) }, { key: 'name', label: f.name }, { key: 'org', label: f.org }, { key: 'email', label: f.email }, { key: 'phone', label: f.phone }, { key: 'note', label: f.note, type: 'textarea' }]} render={(r) => <><strong>{s(r, 'name')}</strong> · {s(r, 'org')} · {t.contactKinds[s(r, 'kind') as keyof typeof t.contactKinds]} · {s(r, 'email')} {s(r, 'phone')}</>} />
      <Ledger {...props} entity="press" title={t.press} rows={data.press} empty={{ kind: 'mention', title: '', url: '', body: '', published_on: null, is_public: false }} fields={[{ key: 'kind', label: f.kind, type: 'select', options: options(t.pressKinds) }, { key: 'title', label: f.title }, { key: 'url', label: f.url }, { key: 'body', label: f.body, type: 'textarea' }, { key: 'published_on', label: f.date, type: 'date' }, { key: 'is_public', label: f.public, type: 'check' }]} render={(r) => <>{s(r, 'published_on')} · <strong>{s(r, 'title')}</strong> · {t.pressKinds[s(r, 'kind') as keyof typeof t.pressKinds]}</>} />
      <Ledger {...props} entity="day" title={t.days} rows={[...data.days].sort((a, b) => dayKey(a) - dayKey(b))} empty={{ month: 1, day: 1, title: '' }} fields={[{ key: 'day', label: f.day, type: 'number' }, { key: 'month', label: f.month, type: 'number' }, { key: 'title', label: f.title }]} render={(r) => <>{s(r, 'day')}. {s(r, 'month')}. · {s(r, 'title')}</>} />
    </>
  );
}

function Inbox({ data, canEdit, busy, post }: Props) {
  const t = useDictionary().admin.pr;
  const lang = useLang();
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const replies = data.snippets.filter((s) => s.kind === 'reply');
  return (
    <EditorCard title={t.sections.inbox}>
      {data.inboxConfigured ? null : <p className={box}>{t.inboxMissing}</p>}
      {data.inbox.map((m) => (
        <details key={m.id} className={box}>
          <summary className="cursor-pointer">{formatDateTime(m.received_at, lang)} · <strong>{m.from_name || m.from_email}</strong> · {m.subject} · {t.inboxStatuses[m.status as keyof typeof t.inboxStatuses]}</summary>
          <p className="text-xs">{m.from_email}</p>
          <p className="max-h-72 overflow-auto whitespace-pre-line">{m.body}</p>
          {m.replies.map((r, i) => <p key={i} className="border-l-4 border-green-600 pl-2">{r.by} · {formatDateTime(r.at, lang)}<br />{r.text}</p>)}
          {canEdit ? (
            <>
              <select aria-label={t.assignee} value={m.assignee ?? ''} onChange={(e) => post({ action: 'inbox', id: m.id, status: m.status === 'new' ? 'open' : m.status, assignee: e.target.value || null })} className={input}>
                <option value="">{t.assignee}</option>
                {data.people.filter((p) => p.staff).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
              <select aria-label={t.useTemplate} value="" onChange={(e) => setDrafts({ ...drafts, [m.id]: String(replies.find((r) => r.id === e.target.value)?.body ?? '') })} className={input}>
                <option value="">{t.useTemplate}</option>
                {replies.map((r) => <option key={r.id} value={r.id}>{String(r.title)}</option>)}
              </select>
              <textarea aria-label={t.reply} rows={4} value={drafts[m.id] ?? ''} onChange={(e) => setDrafts({ ...drafts, [m.id]: e.target.value })} className={input} />
              <div className="flex gap-2">
                <button type="button" className={smallButtonClass} disabled={busy || !drafts[m.id]?.trim()} onClick={() => post({ action: 'reply', id: m.id, text: drafts[m.id] }, () => setDrafts({ ...drafts, [m.id]: '' }))}>{t.reply}</button>
                <button type="button" className={smallButtonClass} disabled={busy} onClick={() => post({ action: 'inbox', id: m.id, status: 'done', assignee: m.assignee })}>{t.done}</button>
              </div>
            </>
          ) : null}
        </details>
      ))}
    </EditorCard>
  );
}

function Notices(props: Props) {
  const t = useDictionary().admin.pr;
  const teams = useDictionary().calendar.teams;
  const { data, canEdit, busy, post } = props;
  return (
    <>
      <Ledger {...props} entity="notice" title={t.sections.notices} rows={data.notices} empty={{ title: '', body: '', team: null }} fields={[{ key: 'title', label: t.fields.title }, { key: 'body', label: t.fields.body, type: 'textarea' }, { key: 'team', label: t.fields.team, type: 'select', options: [{ value: '', label: t.allMembers }, ...TEAM_KEYS.map((k) => ({ value: k, label: teams[k] }))] }]} render={(r) => (
        <>
          <strong>{String(r.title)}</strong> · {r.team ? teams[r.team as keyof typeof teams] : t.allMembers}{' '}
          {r.emailed_at ? <StatusPill tone="green">{t.emailed}</StatusPill> : canEdit ? <button type="button" className={smallButtonClass} disabled={busy} onClick={() => window.confirm(t.sendConfirm) && post({ action: 'notice_mail', id: r.id })}>{t.emailNow}</button> : null}
        </>
      )} />
      <EditorCard title={t.teams}>
        {TEAM_KEYS.map((team) => (
          <fieldset key={team} className={box}>
            <legend className="font-extrabold">{teams[team]}</legend>
            <Checks options={data.people.map((p) => [p.id, p.name])} value={data.teams.filter((m) => m.team === team).map((m) => m.user_id)} onChange={(users) => canEdit && post({ action: 'team', team, users })} />
          </fieldset>
        ))}
      </EditorCard>
    </>
  );
}

type Monitor = { spf: string | null; dkim: string | null; dmarc: string | null; certDays: number | null; blacklists: { list: string; listed: boolean }[]; containers: { name: string; state: string }[] | null };
type Mailboxes = { mailboxes: { address: string; name: string; active: boolean }[]; aliases: { id: number; address: string; goto: string }[] };

function MailAdmin({ data, canEdit }: Props) {
  const t = useDictionary().admin.pr;
  const errorMessage = useAdminErrorMessage();
  const { showToast } = useToast();
  const client = useQueryClient();
  const [password, setPassword] = useState('');
  const monitor = useQuery({ queryKey: ['admin', 'pr', 'monitor'], queryFn: () => authFetch<Monitor>('/api/admin/pr/monitor') });
  const mail = useQuery({ queryKey: ['admin', 'pr', 'mail'], enabled: data.mailcow, retry: false, queryFn: () => authFetch<Mailboxes>('/api/admin/pr/mail') });
  const action = useMutation({
    mutationFn: (body: unknown) => authFetch<{ password?: string }>('/api/admin/pr/mail', { method: 'POST', body: JSON.stringify(body) }),
    onSuccess: (r) => {
      setPassword(r.password ?? '');
      showToast(t.saved, 'success');
      void client.invalidateQueries({ queryKey: ['admin', 'pr', 'mail'] });
    },
    onError: (e) => showToast(errorMessage(e), 'error'),
  });
  return (
    <>
      <EditorCard title={t.monitoring}>
        {monitor.isPending ? <Loading /> : null}
        {monitor.data ? (
          <div className={box}>
            {(['spf', 'dkim', 'dmarc'] as const).map((k) => <p key={k} className="break-all"><StatusPill tone={monitor.data[k] ? 'green' : 'red'}>{k.toUpperCase()}</StatusPill> {monitor.data[k] ?? t.missing}</p>)}
            <p>{monitor.data.certDays === null ? t.certUnknown : fmt(t.certDays, { n: monitor.data.certDays })}</p>
            {monitor.data.blacklists.map((b) => <p key={b.list}><StatusPill tone={b.listed ? 'red' : 'green'}>{b.list}</StatusPill> {b.listed ? t.listed : t.notListed}</p>)}
            {monitor.data.containers?.map((c) => <p key={c.name}>{c.name}: {c.state}</p>)}
          </div>
        ) : null}
        {data.webmail ? <a href={data.webmail} target="_blank" rel="noopener noreferrer" className={smallButtonClass}>{t.webmail}</a> : null}
      </EditorCard>
      <EditorCard title={t.mailboxes}>
        {!data.mailcow ? <p className={box}>{t.mailcowMissing}</p> : null}
        {mail.isError ? <p className={box}>{errorMessage(mail.error)}</p> : null}
        {password ? <p className={box}>{t.password} <code className="font-mono">{password}</code></p> : null}
        {data.mailcow && canEdit && mail.data ? (
          <>
            <FinForm busy={action.isPending} submit={t.createMailbox} initial={{ local_part: '', name: '' }} fields={[{ key: 'local_part', label: t.localPart }, { key: 'name', label: t.name }]} onSubmit={(v, reset) => { action.mutate({ action: 'mailbox', local_part: String(v.local_part).trim().toLowerCase(), domain: 'pupen.org', name: String(v.name) }); reset(); }} />
            <FinForm busy={action.isPending} submit={t.createAlias} initial={{ address: '', goto: '' }} fields={[{ key: 'address', label: t.alias }, { key: 'goto', label: t.aliasTargets }]} onSubmit={(v, reset) => { action.mutate({ action: 'alias', address: String(v.address).trim(), goto: String(v.goto).split(',').map((x) => x.trim()).filter(Boolean) }); reset(); }} />
            {mail.data.mailboxes.map((m) => (
              <p key={m.address} className={`${box} ${row}`}>
                <span>{m.address} · {m.name}</span>
                <button type="button" className={smallButtonClass} onClick={() => window.confirm(t.toggleConfirm) && action.mutate({ action: 'mailbox_active', address: m.address, active: !m.active })}>{m.active ? t.disable : t.enable}</button>
              </p>
            ))}
            {mail.data.aliases.map((a) => (
              <p key={a.id} className={`${box} ${row}`}>
                <span>{a.address} → {a.goto}</span>
                <button type="button" className={smallButtonClass} onClick={() => window.confirm(t.deleteConfirm) && action.mutate({ action: 'alias_delete', id: a.id })}>{t.delete}</button>
              </p>
            ))}
          </>
        ) : null}
      </EditorCard>
    </>
  );
}
