'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ImagePlus, MessageSquareMore, Send, Trash2, UserMinus, UserPlus, X } from 'lucide-react';
import TrustboxMessages from '@/app/components/trustbox/TrustboxMessages';
import Notice from '@/app/components/ui/Notice';
import { checkboxClass, dangerButtonClass, inputClass, labelClass, primaryButtonClass, secondaryButtonClass, smallButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { useToast } from '@/app/context/ToastContext';
import { authFetch, authFetchBlob } from '@/lib/auth-fetch';
import { fmt } from '@/lib/format';
import {
  TRUSTBOX_INFO_FIELDS,
  TRUSTBOX_MAX_IMAGES,
  TRUSTBOX_MESSAGE_MAX,
  TRUSTBOX_STAFF_STATUSES,
  type TrustboxCategory,
  type TrustboxInfoField,
  type TrustboxMessage,
  type TrustboxStatus,
} from '@/lib/trustbox';
import { useAdminErrorMessage } from '../useAdminErrorMessage';
import { EditorCard, TextArea } from './editor';
import { LoadError, Loading, cardClass, formatDateTime } from './shared';

type ReportRow = { id: string; label: string; status: TrustboxStatus; category: TrustboxCategory; created_at: string; last_reporter_at: string | null; last_staff_at: string | null };
type Section = 'reports' | 'handlers';

/** Schránka důvěry v adminu: podněty jen pro pověřené řešitele (ADM-005), správa řešitelů jen pro superadmina. */
export default function TrustboxTab({ isHandler, isSuperadmin, canEdit }: { isHandler: boolean; isSuperadmin: boolean; canEdit: boolean }) {
  const t = useDictionary().admin.trustbox;
  const sections = ([isHandler ? 'reports' : null, isSuperadmin ? 'handlers' : null] as const).filter((s): s is Section => s !== null);
  const [active, setActive] = useState<Section>(sections[0] ?? 'handlers');
  const pill = (on: boolean) =>
    `inline-flex items-center gap-2 rounded-xl border-2 px-4 py-2 text-[11px] font-black uppercase tracking-[0.1em] transition focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500 ${
      on
        ? 'border-green-600 bg-green-600 text-white dark:border-green-500 dark:bg-green-500 dark:text-black'
        : 'border-black bg-white text-black hover:border-green-600 hover:text-green-700 dark:border-white dark:bg-black dark:text-white dark:hover:border-green-500 dark:hover:text-green-400'
    }`;
  return (
    <div className="space-y-6">
      {!isHandler ? <Notice tone="info">{t.notHandler}</Notice> : null}
      {sections.length > 1 ? (
        <div role="group" aria-label={t.sectionsLabel} className="flex flex-wrap gap-2">
          {sections.map((s) => (
            <button key={s} type="button" aria-pressed={active === s} onClick={() => setActive(s)} className={pill(active === s)}>
              {t.sections[s]}
            </button>
          ))}
        </div>
      ) : null}
      {active === 'reports' && isHandler ? <Reports canEdit={canEdit} /> : null}
      {active === 'handlers' && isSuperadmin ? <Handlers canEdit={canEdit} /> : null}
    </div>
  );
}

function Reports({ canEdit }: { canEdit: boolean }) {
  const dict = useDictionary();
  const lang = useLang();
  const t = dict.admin.trustbox;
  const p = dict.trustboxPage;
  const errorMessage = useAdminErrorMessage();
  const [filter, setFilter] = useState<TrustboxStatus | 'all'>('all');
  const [openId, setOpenId] = useState<string | null>(null);
  const query = useQuery({ queryKey: ['admin', 'trustbox', 'reports'], queryFn: () => authFetch<{ items: ReportRow[] }>('/api/admin/trustbox/reports'), refetchInterval: 60_000 });

  if (openId) return <ReportDetail id={openId} canEdit={canEdit} onBack={() => setOpenId(null)} />;
  if (query.isPending) return <Loading />;
  if (query.isError) return <LoadError message={errorMessage(query.error)} onRetry={() => void query.refetch()} />;
  const items = query.data.items.filter((r) => filter === 'all' || r.status === filter);
  const unanswered = (r: ReportRow) => r.status !== 'resolved' && (!r.last_staff_at || (r.last_reporter_at ?? '') > r.last_staff_at);

  return (
    <EditorCard
      title={t.title}
      hint={t.hint}
      actions={
        <select aria-label={t.filterLabel} value={filter} onChange={(e) => setFilter(e.target.value as TrustboxStatus | 'all')} className={`${inputClass} w-auto py-2`}>
          <option value="all">{t.all}</option>
          {(['new', 'in_progress', 'waiting', 'resolved'] as const).map((s) => (
            <option key={s} value={s}>
              {p.statuses[s]}
            </option>
          ))}
        </select>
      }
    >
      {items.length ? (
        <ul className="divide-y-2 divide-black/10 dark:divide-white/15">
          {items.map((r) => (
            <li key={r.id}>
              <button type="button" onClick={() => setOpenId(r.id)} className="flex w-full flex-wrap items-center justify-between gap-3 py-3 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500">
                <span className="min-w-0">
                  <span className="font-mono text-sm font-black text-black dark:text-white">{r.label}</span>
                  <span className="ml-3 text-sm font-bold text-stone-700 dark:text-stone-300">{p.categories[r.category]}</span>
                  <span className="block text-xs font-medium text-stone-500 dark:text-stone-400">
                    {fmt(t.created, { date: formatDateTime(r.created_at, lang) })}
                    {r.last_reporter_at ? ` · ${fmt(t.lastReporter, { date: formatDateTime(r.last_reporter_at, lang) })}` : ''}
                  </span>
                </span>
                <span className="flex items-center gap-2">
                  {unanswered(r) ? <span className="rounded-md border-2 border-red-600 px-2 py-0.5 text-[10px] font-black uppercase tracking-[0.08em] text-red-700 dark:border-red-400 dark:text-red-400">{t.unanswered}</span> : null}
                  <span className="rounded-md border-2 border-black px-2 py-0.5 text-[10px] font-black uppercase tracking-[0.08em] text-black dark:border-white dark:text-white">{p.statuses[r.status]}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm font-bold text-stone-500 dark:text-stone-400">{t.empty}</p>
      )}
    </EditorCard>
  );
}

type Detail = { report: ReportRow; messages: TrustboxMessage[]; pendingRequest: { id: string } | null };

function ReportDetail({ id, canEdit, onBack }: { id: string; canEdit: boolean; onBack: () => void }) {
  const dict = useDictionary();
  const t = dict.admin.trustbox;
  const p = dict.trustboxPage;
  const errorMessage = useAdminErrorMessage();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ['admin', 'trustbox', 'report', id], queryFn: () => authFetch<Detail>(`/api/admin/trustbox/reports/${id}`) });
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['admin', 'trustbox'] });

  const status = useMutation({
    mutationFn: (s: string) => authFetch(`/api/admin/trustbox/reports/${id}`, { method: 'PATCH', body: JSON.stringify({ status: s }) }),
    onSuccess: () => {
      showToast(t.statusSaved, 'success');
      refresh();
    },
    onError: (e) => showToast(errorMessage(e), 'error'),
  });
  const remove = useMutation({
    mutationFn: () => authFetch(`/api/admin/trustbox/reports/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      showToast(t.deleted, 'success');
      refresh();
      onBack();
    },
    onError: (e) => showToast(errorMessage(e), 'error'),
  });

  return (
    <div className="space-y-6">
      <button type="button" className={smallButtonClass} onClick={onBack}>
        <ArrowLeft size={14} aria-hidden="true" />
        {t.back}
      </button>
      {query.isPending ? (
        <Loading />
      ) : query.isError ? (
        <LoadError message={errorMessage(query.error)} onRetry={() => void query.refetch()} />
      ) : (
        <>
          <section className={`${cardClass} flex flex-wrap items-center justify-between gap-3`}>
            <p className="text-sm font-bold text-black dark:text-white">
              <span className="font-mono font-black">{query.data.report.label}</span> · {p.categories[query.data.report.category]} · {p.statuses[query.data.report.status]}
            </p>
            {canEdit ? (
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label={t.statusLabel}
                  value=""
                  disabled={status.isPending}
                  onChange={(e) => e.target.value && status.mutate(e.target.value)}
                  className={`${inputClass} w-auto py-2`}
                >
                  <option value="">{t.statusLabel}</option>
                  {TRUSTBOX_STAFF_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {p.statuses[s]}
                    </option>
                  ))}
                </select>
                <button type="button" className={dangerButtonClass} disabled={remove.isPending} onClick={() => window.confirm(fmt(t.confirmDelete, { label: query.data.report.label })) && remove.mutate()}>
                  <Trash2 size={14} aria-hidden="true" />
                  {t.delete}
                </button>
              </div>
            ) : null}
          </section>
          <TrustboxMessages messages={query.data.messages} viewer="staff" loadImage={(messageId, index) => authFetchBlob(`/api/admin/trustbox/attachments/${messageId}/${index}`)} />
          {query.data.pendingRequest ? <Notice tone="info">{t.pendingRequest}</Notice> : null}
          {canEdit ? <StaffComposer id={id} onSent={refresh} /> : <Notice tone="info">{dict.admin.states.readOnly}</Notice>}
        </>
      )}
    </div>
  );
}

function StaffComposer({ id, onSent }: { id: string; onSent: () => void }) {
  const dict = useDictionary();
  const t = dict.admin.trustbox;
  const p = dict.trustboxPage;
  const errorMessage = useAdminErrorMessage();
  const { showToast } = useToast();
  const fileRef = React.useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<'message' | 'info_request'>('message');
  const [text, setText] = useState('');
  const [fields, setFields] = useState<TrustboxInfoField[]>([]);
  const [images, setImages] = useState<File[]>([]);
  const send = useMutation({
    mutationFn: () => {
      const data = new FormData();
      data.set('kind', mode);
      data.set('text', text);
      if (mode === 'info_request') data.set('fields', JSON.stringify(fields));
      else for (const f of images) data.append('images', f);
      return authFetch(`/api/admin/trustbox/reports/${id}/messages`, { method: 'POST', body: data });
    },
    onSuccess: () => {
      showToast(t.sent, 'success');
      setText('');
      setFields([]);
      setImages([]);
      if (fileRef.current) fileRef.current.value = '';
      onSent();
    },
    onError: (e) => showToast(errorMessage(e), 'error'),
  });

  return (
    <EditorCard
      title={mode === 'message' ? t.reply : t.requestInfo}
      hint={mode === 'message' ? t.replyHint : t.requestInfoHint}
      actions={
        <button type="button" className={smallButtonClass} onClick={() => setMode(mode === 'message' ? 'info_request' : 'message')}>
          <MessageSquareMore size={14} aria-hidden="true" />
          {mode === 'message' ? t.requestInfo : t.reply}
        </button>
      }
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          send.mutate();
        }}
      >
        {mode === 'info_request' ? (
          <fieldset className="space-y-2">
            <legend className={labelClass}>{t.requestFields}</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {TRUSTBOX_INFO_FIELDS.map((f) => (
                <label key={f} className="flex items-center gap-2 text-sm font-bold text-black dark:text-white">
                  <input type="checkbox" className={checkboxClass} checked={fields.includes(f)} onChange={(e) => setFields((list) => (e.target.checked ? [...list, f] : list.filter((x) => x !== f)))} />
                  {p.infoFields[f]}
                </label>
              ))}
            </div>
          </fieldset>
        ) : null}
        <TextArea label={mode === 'message' ? t.reply : t.requestText} value={text} rows={5} maxLength={TRUSTBOX_MESSAGE_MAX} onChange={setText} required={mode === 'message'} />
        {mode === 'message' ? (
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileRef}
              type="file"
              multiple
              accept="image/jpeg,image/png,image/webp"
              className="sr-only"
              tabIndex={-1}
              aria-hidden="true"
              onChange={(e) => setImages(Array.from(e.target.files ?? []).slice(0, TRUSTBOX_MAX_IMAGES))}
            />
            <button type="button" className={smallButtonClass} onClick={() => fileRef.current?.click()}>
              <ImagePlus size={14} aria-hidden="true" />
              {p.chooseImages}
            </button>
            {images.length ? (
              <>
                <span className="text-xs font-bold text-black dark:text-white">{fmt(p.imagesSelected, { count: images.length })}</span>
                <button type="button" className={smallButtonClass} aria-label={p.removeImages} onClick={() => setImages([])}>
                  <X size={14} aria-hidden="true" />
                </button>
              </>
            ) : null}
          </div>
        ) : null}
        <div className="flex justify-end">
          <button type="submit" className={primaryButtonClass} disabled={send.isPending || (mode === 'message' ? !text.trim() : !fields.length)}>
            <Send size={16} aria-hidden="true" />
            {mode === 'message' ? t.send : t.requestSend}
          </button>
        </div>
      </form>
    </EditorCard>
  );
}

type Handler = { user_id: string; email: string | null; full_name: string | null; created_at: string };

function Handlers({ canEdit }: { canEdit: boolean }) {
  const dict = useDictionary();
  const t = dict.admin.trustbox;
  const errorMessage = useAdminErrorMessage();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const id = React.useId();
  const [email, setEmail] = useState('');
  const query = useQuery({ queryKey: ['admin', 'trustbox', 'handlers'], queryFn: () => authFetch<{ items: Handler[]; max: number }>('/api/admin/trustbox/handlers') });
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['admin', 'trustbox', 'handlers'] });
  const add = useMutation({
    mutationFn: () => authFetch('/api/admin/trustbox/handlers', { method: 'POST', body: JSON.stringify({ email: email.trim() }) }),
    onSuccess: () => {
      showToast(t.handlerAdded, 'success');
      setEmail('');
      refresh();
    },
    onError: (e) => showToast(errorMessage(e), 'error'),
  });
  const remove = useMutation({
    mutationFn: (userId: string) => authFetch(`/api/admin/trustbox/handlers/${userId}`, { method: 'DELETE' }),
    onSuccess: () => {
      showToast(t.handlerRemoved, 'success');
      refresh();
    },
    onError: (e) => showToast(errorMessage(e), 'error'),
  });

  if (query.isPending) return <Loading />;
  if (query.isError) return <LoadError message={errorMessage(query.error)} onRetry={() => void query.refetch()} />;
  const { items, max } = query.data;
  return (
    <EditorCard title={t.handlersTitle} hint={fmt(t.handlersHint, { max })}>
      {items.length ? (
        <ul className="divide-y-2 divide-black/10 dark:divide-white/15">
          {items.map((h) => (
            <li key={h.user_id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <span className="text-sm font-bold text-black dark:text-white">
                {h.full_name ? `${h.full_name} · ` : ''}
                {h.email}
              </span>
              {canEdit ? (
                <button type="button" className={dangerButtonClass} disabled={remove.isPending} onClick={() => window.confirm(fmt(t.confirmRemoveHandler, { email: h.email ?? '' })) && remove.mutate(h.user_id)}>
                  <UserMinus size={14} aria-hidden="true" />
                  {t.removeHandler}
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <Notice tone="error">{t.handlersEmpty}</Notice>
      )}
      {canEdit && items.length < max ? (
        <form
          className="flex flex-col gap-2 sm:flex-row sm:items-end"
          onSubmit={(e) => {
            e.preventDefault();
            add.mutate();
          }}
        >
          <div className="flex-1">
            <label htmlFor={`${id}-mail`} className={labelClass}>
              {t.handlerEmail}
            </label>
            <input id={`${id}-mail`} type="email" required maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} />
          </div>
          <button type="submit" className={secondaryButtonClass} disabled={add.isPending}>
            <UserPlus size={14} aria-hidden="true" />
            {t.addHandler}
          </button>
        </form>
      ) : null}
    </EditorCard>
  );
}
