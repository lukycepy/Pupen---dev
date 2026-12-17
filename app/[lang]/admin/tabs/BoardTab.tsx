'use client';

import { moderationFlags } from '@/lib/ai';
import React, { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { smallButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { useToast } from '@/app/context/ToastContext';
import { CURATED_KINDS, SUPPORTABLE, type Kind, type QuizQuestion } from '@/lib/board';
import { authFetch } from '@/lib/auth-fetch';
import { fmt } from '@/lib/format';
import { useAdminErrorMessage } from '../useAdminErrorMessage';
import { EditorCard } from './editor';
import FinForm from './FinForm';
import { LoadError, Loading, formatDateTime } from './shared';

type Data = {
  comments_enabled: boolean;
  items: { id: string; kind: Kind; title: string; body: string; contact: string; status: 'pending' | 'published' | 'rejected' | 'closed'; author_id: string | null; created_at: string }[];
  comments: { id: string; body: string; user_id: string; created_at: string }[];
  rooms: { id: string; code: string; title: string; open: boolean }[];
  questions: { id: string; room_id: string; body: string; status: string }[];
  quizzes: { id: string; code: string; title: string; questions: QuizQuestion[]; current: number; revealed: boolean }[];
  phoneCount: number;
  czu: { enabled: boolean; pages: number; changes: { id: string; created_at: string; added: number; changed: number; removed: number; suspicious: number; names: string[] }[] };
  events: { id: string; title_cs: string }[];
  support: { item_id: string; user_id: string }[];
  names: Record<string, string>;
};

const SECTIONS = ['items', 'comments', 'qa', 'quiz', 'phone'] as const;
const box = 'space-y-2 rounded-xl border-2 border-black p-3 text-sm font-medium text-black dark:border-white dark:text-white';

export default function BoardTab({ canEdit }: { canEdit: boolean }) {
  const t = useDictionary().admin.board;
  const kinds = useDictionary().boardPage.kinds;
  const lang = useLang();
  const errorMessage = useAdminErrorMessage();
  const { showToast } = useToast();
  const client = useQueryClient();
  const [section, setSection] = useState<(typeof SECTIONS)[number]>('items');
  const query = useQuery({ queryKey: ['admin', 'board'], queryFn: () => authFetch<Data>('/api/admin/board'), refetchInterval: section === 'qa' ? 5000 : false });
  const mutation = useMutation({
    mutationFn: (body: unknown) => authFetch('/api/admin/board', { method: 'POST', body: JSON.stringify(body) }),
    onSuccess: () => {
      showToast(t.saved, 'success');
      void client.invalidateQueries({ queryKey: ['admin', 'board'] });
    },
    onError: (e) => showToast(errorMessage(e), 'error'),
  });
  if (query.isPending) return <Loading />;
  if (query.isError) return <LoadError message={errorMessage(query.error)} onRetry={() => void query.refetch()} />;
  const d = query.data;
  const busy = mutation.isPending;
  const post = (body: unknown) => mutation.mutate(body);
  const flags = (text: string) => moderationFlags(text).map((f) => <strong key={f} className="mr-1 text-red-600 dark:text-red-400">⚠ {t.flags[f]}</strong>);
  const button = (label: string, body: unknown, confirm = false) => (
    <button type="button" className={smallButtonClass} disabled={busy || !canEdit} onClick={() => (!confirm || window.confirm(t.deleteConfirm)) && post(body)}>{label}</button>
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-2">
        {SECTIONS.map((s) => <button key={s} type="button" aria-pressed={section === s} className={`${smallButtonClass} ${section === s ? 'ring-2 ring-green-500' : ''}`} onClick={() => setSection(s)}>{t.sections[s]}</button>)}
        <Link href={`/${lang}/nastenka`} className={smallButtonClass}>{t.open}</Link>
        <Link href={`/${lang}/linka`} className={smallButtonClass}>{t.sections.phone}</Link>
      </div>

      {section === 'items' ? (
        <>
          {canEdit ? (
            <EditorCard title={t.curated}>
              <FinForm busy={busy} submit={t.save} initial={{ kind: 'club', title: '', body: '', url: '' }}
                fields={[{ key: 'kind', label: t.kind, type: 'select', options: CURATED_KINDS.map((k) => ({ value: k, label: kinds[k] })) }, { key: 'title', label: t.name }, { key: 'body', label: t.body, type: 'textarea' }, { key: 'url', label: t.url }]}
                onSubmit={(v, reset) => { post({ action: 'curated', ...v, kind: v.kind ?? 'club', body: v.body ?? '', url: v.url ?? '' }); reset(); }} />
            </EditorCard>
          ) : null}
          <EditorCard title={t.sections.items} hint={t.itemsHint}>
            {d.items.length ? null : <p className={box}>{t.nothing}</p>}
            {[...d.items].sort((a, b) => Number(b.status === 'pending') - Number(a.status === 'pending')).map((i) => {
              const signers = d.support.filter((s) => s.item_id === i.id);
              return (
                <div key={i.id} className={box}>
                  <p><strong>{i.title}</strong> · {kinds[i.kind]} · {t.status[i.status]} · {d.names[i.author_id ?? ''] ?? ''} · {formatDateTime(i.created_at, lang)}</p>
                  <p className="whitespace-pre-line">{flags(`${i.title} ${i.body}`)}{i.body} {i.contact}</p>
                  {SUPPORTABLE.includes(i.kind) ? (
                    <details>
                      <summary className="cursor-pointer">{fmt(t.support, { n: signers.length })}</summary>
                      <p>{signers.map((s) => d.names[s.user_id] || '—').join(', ')}</p>
                    </details>
                  ) : null}
                  <div className="flex flex-wrap gap-2">
                    {i.status !== 'published' ? button(t.publish, { action: 'status', id: i.id, status: 'published' }) : button(t.close, { action: 'status', id: i.id, status: 'closed' })}
                    {i.status === 'pending' ? button(t.reject, { action: 'status', id: i.id, status: 'rejected' }) : null}
                    {button(t.delete, { action: 'delete', table: 'board_items', id: i.id }, true)}
                  </div>
                </div>
              );
            })}
          </EditorCard>
        </>
      ) : null}

      {section === 'comments' ? (
        <EditorCard title={t.sections.comments} hint={t.commentsHint}>
          <label className="flex gap-2 text-sm font-bold text-black dark:text-white"><input type="checkbox" checked={d.comments_enabled} disabled={busy || !canEdit} onChange={(e) => post({ action: 'config', comments: e.target.checked })} />{t.commentsOn}</label>
          {d.comments.map((c) => (
            <div key={c.id} className={box}>
              <p><strong>{d.names[c.user_id] || '—'}</strong> · {formatDateTime(c.created_at, lang)}</p>
              <p className="whitespace-pre-line">{flags(c.body)}{c.body}</p>
              {button(t.delete, { action: 'delete', table: 'content_comments', id: c.id }, true)}
            </div>
          ))}
        </EditorCard>
      ) : null}

      {section === 'qa' ? (
        <EditorCard title={t.sections.qa} hint={t.qaHint}>
          {canEdit ? <FinForm busy={busy} submit={t.create} initial={{ title: '', kind: 'qa', event_id: null }} fields={[{ key: 'title', label: t.name }, { key: 'kind', label: t.kind, type: 'select', options: [{ value: 'qa', label: t.sections.qa }, { value: 'songs', label: t.songs }] }, { key: 'event_id', label: t.event, type: 'select', options: d.events.map((e) => ({ value: e.id, label: e.title_cs })) }]} onSubmit={(v, reset) => { post({ action: 'room', title: v.title, kind: v.kind ?? 'qa', event_id: v.event_id }); reset(); }} /> : null}
          {d.rooms.map((r) => (
            <div key={r.id} className={box}>
              <p><strong>{r.title}</strong> · <Link href={`/${lang}/qa/${r.code}`} className="underline">/qa/{r.code}</Link></p>
              <div className="flex gap-2">{button(r.open ? t.close : t.reopen, { action: 'room_open', id: r.id, open: !r.open })}{button(t.delete, { action: 'delete', table: 'qa_rooms', id: r.id }, true)}</div>
              {d.questions.filter((q) => q.room_id === r.id && q.status !== 'rejected').map((q) => (
                <div key={q.id} className="flex flex-wrap items-center gap-2 border-t border-black pt-2 dark:border-white">
                  <span className="mr-auto">{q.status === 'pending' ? '⏳ ' : q.status === 'answered' ? '✓ ' : ''}{flags(q.body)}{q.body}</span>
                  {q.status === 'pending' ? button(t.approve, { action: 'question', id: q.id, status: 'approved' }) : null}
                  {q.status === 'approved' ? button(t.answered, { action: 'question', id: q.id, status: 'answered' }) : null}
                  {button(t.reject, { action: 'question', id: q.id, status: 'rejected' })}
                </div>
              ))}
            </div>
          ))}
        </EditorCard>
      ) : null}

      {section === 'quiz' ? (
        <EditorCard title={t.sections.quiz} hint={t.quizHint}>
          {canEdit ? <FinForm busy={busy} submit={t.create} initial={{ title: '', text: '' }} fields={[{ key: 'title', label: t.name }, { key: 'text', label: t.questions, type: 'textarea' }]} onSubmit={(v) => post({ action: 'quiz', title: v.title, text: v.text ?? '' })} /> : null}
          {d.quizzes.map((g) => (
            <div key={g.id} className={box}>
              <p><strong>{g.title}</strong> · <Link href={`/${lang}/kviz/${g.code}`} className="underline">/kviz/{g.code}</Link> · {Math.max(0, Math.min(g.current + 1, g.questions.length))}/{g.questions.length}</p>
              {g.questions[g.current] ? <p>{g.questions[g.current].q}</p> : null}
              <div className="flex flex-wrap gap-2">
                {g.current >= 0 && g.current < g.questions.length && !g.revealed ? button(t.reveal, { action: 'quiz_step', id: g.id, step: 'reveal' }) : null}
                {g.current < g.questions.length ? button(g.current < 0 ? t.start : t.next, { action: 'quiz_step', id: g.id, step: 'next' }) : null}
                {button(t.reset, { action: 'quiz_step', id: g.id, step: 'reset' }, true)}
                {button(t.delete, { action: 'delete', table: 'quiz_games', id: g.id }, true)}
              </div>
            </div>
          ))}
        </EditorCard>
      ) : null}

      {section === 'phone' ? (
        <EditorCard title={t.sections.phone} hint={t.phoneHint}>
          <p className="text-sm font-bold text-black dark:text-white">{fmt(t.phoneCount, { n: d.phoneCount })}</p>
          {canEdit ? (
            <input type="file" accept=".csv,text/csv" aria-label={t.sections.phone} disabled={busy} onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file && window.confirm(t.phoneConfirm)) void file.text().then((csv) => post({ action: 'phones', csv }));
            }} />
          ) : null}
          <div className={box}>
            <p className="font-bold">{t.czuTitle}</p>
            <p>{t.czuHint}</p>
            <label className="flex gap-2 font-bold"><input type="checkbox" checked={d.czu.enabled} disabled={busy || !canEdit} onChange={(e) => post({ action: 'czu_config', enabled: e.target.checked })} />{t.czuOn}</label>
            <p>{fmt(t.czuPages, { n: d.czu.pages })}</p>
            {d.czu.enabled ? button(t.czuSync, { action: 'czu_sync' }) : null}
            {d.czu.changes.map((c) => (
              <details key={c.id}>
                <summary className="cursor-pointer">{formatDateTime(c.created_at, lang)} · {fmt(t.czuNotify, { added: c.added, changed: c.changed, removed: c.removed })}{c.suspicious ? ` · ${fmt(t.czuSuspicious, { suspicious: c.suspicious })}` : ''}</summary>
                <p>{c.names.join(', ')}</p>
              </details>
            ))}
          </div>
        </EditorCard>
      ) : null}
    </div>
  );
}
