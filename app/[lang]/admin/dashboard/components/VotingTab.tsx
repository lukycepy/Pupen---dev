'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, FileDown, Loader2, Plus, Settings2, MonitorPlay, Trash2 } from 'lucide-react';
import { useDictionary } from '@/app/context/DictionaryContext';
import { useToast } from '@/app/context/ToastContext';
import ConfirmModal from '@/app/components/ConfirmModal';
import { authDownload, authJson } from '@/lib/http/auth-fetch';
import AdminModuleHeader from './ui/AdminModuleHeader';
import AdminPanel from './ui/AdminPanel';
import VotingForm, { type AdminVote } from './VotingForm';

type Settings = { proxy_deadline_hours: number; max_proxies_per_holder: number; proxies_enabled: boolean };
type Member = { id: string; email: string | null; first_name: string | null; last_name: string | null };
type Tally = { eligible: number; ballots: number; participation: number; quorum_required: number; quorum_met: boolean; counts: Record<string, number>; leader: string | null; passed: boolean; abstained?: number; not_voted?: number };
type Detail = {
  vote: AdminVote;
  tally: Tally | null;
  eligibleCount: number;
  fingerprint: string;
  ballots: Array<{ id: string; voterName: string; option_key: string; weight: number; representedNames: string[]; cast_at: string }>;
  proxies: Array<{ id: string; grantor_id: string; grantorName: string; proxyName: string; created_at: string; revoked_at: string | null }>;
  audit: Array<{ id: number; created_at: string; actor_email: string | null; action: string }>;
  secretBallots?: Array<{ receipt_hash: string; weight: number }>;
  participants?: Array<{ user_id: string; name: string; voted_at: string; weight: number }>;
};
type Action = 'publish' | 'close' | 'cancel' | 'delete';

const STATUS_CLS: Record<string, string> = {
  draft: 'bg-stone-100 text-stone-700',
  published: 'bg-blue-100 text-blue-800',
  closed: 'bg-green-100 text-green-800',
  cancelled: 'bg-red-100 text-red-800',
};

export default function VotingTab({ lang, readOnly }: { lang: string; readOnly?: boolean }) {
  const t = useDictionary().adminVoting;
  const { showToast } = useToast();
  const qc = useQueryClient();
  const locale = lang === 'en' ? 'en-US' : 'cs-CZ';
  const [editing, setEditing] = useState<AdminVote | 'new' | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ vote: AdminVote; action: Action } | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsDraft, setSettingsDraft] = useState<Settings | null>(null);

  const list = useQuery({ queryKey: ['admin_votes'], queryFn: () => authJson<{ votes: AdminVote[]; settings: Settings }>('/api/admin/voting') });
  const detail = useQuery({ queryKey: ['admin_vote', detailId], queryFn: () => authJson<Detail>(`/api/admin/voting/${detailId}`), enabled: !!detailId });
  const comments = useQuery({
    queryKey: ['admin_vote_comments', detailId],
    queryFn: () => authJson<{ comments: Array<{ id: string; created_at: string; author_name: string | null; body: string; deleted_at: string | null }> }>(`/api/admin/voting/${detailId}/comments`),
    enabled: !!detailId && !!detail.data?.vote.discussion_enabled,
  });
  const [proxyGrantor, setProxyGrantor] = useState<Member | null>(null);
  const [proxyHolder, setProxyHolder] = useState<Member | null>(null);
  const [proxySearch, setProxySearch] = useState('');
  const [proxyFound, setProxyFound] = useState<Member[]>([]);
  const memberName = (m: Member) => `${m.first_name || ''} ${m.last_name || ''}`.trim() || m.email || m.id.slice(0, 8);
  const findMembers = async (q: string) => {
    setProxySearch(q);
    if (q.trim().length < 2) return setProxyFound([]);
    try {
      const r = await authJson<{ users: Member[] }>(`/api/admin/voting/members?query=${encodeURIComponent(q.trim())}`);
      setProxyFound(r.users);
    } catch {
      setProxyFound([]);
    }
  };
  const saveProxy = async () => {
    if (!detailId || !proxyGrantor || !proxyHolder) return;
    try {
      await authJson(`/api/admin/voting/${detailId}/proxies`, { method: 'POST', json: { grantorId: proxyGrantor.id, proxyId: proxyHolder.id } });
      showToast(t.proxySaved, 'success');
      setProxyGrantor(null);
      setProxyHolder(null);
      setProxySearch('');
      setProxyFound([]);
      refresh();
    } catch (e) {
      showToast(errText(e), 'error');
    }
  };
  const revokeProxy = async (grantorId: string) => {
    if (!detailId) return;
    try {
      await authJson(`/api/admin/voting/${detailId}/proxies?grantorId=${grantorId}`, { method: 'DELETE' });
      refresh();
    } catch (e) {
      showToast(errText(e), 'error');
    }
  };
  const hideComment = async (commentId: string) => {
    if (!detailId) return;
    try {
      await authJson(`/api/admin/voting/${detailId}/comments?commentId=${commentId}`, { method: 'DELETE' });
      qc.invalidateQueries({ queryKey: ['admin_vote_comments', detailId] });
    } catch (e) {
      showToast(errText(e), 'error');
    }
  };

  const errText = (e: unknown) => {
    const code = e instanceof Error ? e.message : '';
    return (t.errors as Record<string, string>)[code] || code;
  };
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['admin_votes'] });
    qc.invalidateQueries({ queryKey: ['admin_vote'] });
  };
  const dt = (v: string | null | undefined) => (v ? new Date(v).toLocaleString(locale) : '—');
  const status = (s: string) => (t as Record<string, any>)[`status_${s}`] || s;
  const pdf = (v: AdminVote) => authDownload(`/api/admin/voting/${v.id}/pdf`, `hlasovani_${v.id}.pdf`).catch((e) => showToast(errText(e), 'error'));

  const runAction = async () => {
    if (!confirm) return;
    const { vote, action } = confirm;
    setConfirm(null);
    try {
      if (action === 'delete') {
        await authJson(`/api/admin/voting/${vote.id}`, { method: 'DELETE' });
        showToast(t.deleted, 'success');
        if (detailId === vote.id) setDetailId(null);
      } else {
        const res = await authJson<{ eligible?: number }>(`/api/admin/voting/${vote.id}`, { method: 'PATCH', json: { action } });
        showToast(action === 'publish' ? t.published.replace('{n}', String(res.eligible ?? 0)) : action === 'close' ? t.closedMsg : t.cancelledMsg, 'success');
      }
      refresh();
    } catch (e) {
      showToast(errText(e), 'error');
    }
  };

  const saveSettings = async () => {
    if (!settingsDraft) return;
    try {
      await authJson('/api/admin/voting/settings', { method: 'PUT', json: settingsDraft });
      showToast(t.settingsSaved, 'success');
      setSettingsOpen(false);
      refresh();
    } catch (e) {
      showToast(errText(e), 'error');
    }
  };

  const btn = 'rounded-xl px-3 py-2 text-[10px] font-black uppercase tracking-widest border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-700 dark:text-stone-100 hover:bg-stone-50 dark:hover:bg-stone-800';
  const actions = (v: AdminVote) => (
    <div className="flex flex-wrap gap-1">
      <button type="button" className={btn} onClick={() => setDetailId(v.id)}>{t.detail}</button>
      {!readOnly && v.status === 'draft' ? (
        <>
          <button type="button" className={btn} onClick={() => setEditing(v)}>{t.edit}</button>
          <button type="button" className={`${btn} !bg-green-600 !text-white !border-green-600`} onClick={() => setConfirm({ vote: v, action: 'publish' })}>{t.publish}</button>
          <button type="button" className={`${btn} !text-red-600`} onClick={() => setConfirm({ vote: v, action: 'delete' })}>{t.delete}</button>
        </>
      ) : null}
      {!readOnly && v.status === 'published' ? (
        <>
          <button type="button" className={btn} onClick={() => setConfirm({ vote: v, action: 'close' })}>{t.close}</button>
          <button type="button" className={`${btn} !text-red-600`} onClick={() => setConfirm({ vote: v, action: 'cancel' })}>{t.cancelVote}</button>
        </>
      ) : null}
      {v.status !== 'draft' ? <button type="button" className={btn} onClick={() => pdf(v)}><FileDown size={12} className="inline" /> PDF</button> : null}
      {v.status !== 'draft' ? (
        <a className={btn} href={`/${lang}/admin/hlasovani/${v.id}/projekce`} target="_blank" rel="noopener noreferrer"><MonitorPlay size={12} className="inline" /> {t.projection}</a>
      ) : null}
    </div>
  );

  const confirmMessage = confirm ? { publish: t.publishConfirm, close: t.closeConfirm, cancel: t.cancelConfirm, delete: t.deleteConfirm }[confirm.action] : '';
  const d = detail.data;

  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      <ConfirmModal
        isOpen={!!confirm}
        onClose={() => setConfirm(null)}
        onConfirm={runAction}
        title={confirm?.vote.title || ''}
        message={confirmMessage}
        confirmLabel={confirm ? { publish: t.publish, close: t.close, cancel: t.cancelVote, delete: t.delete }[confirm.action] : ''}
        cancelLabel={t.cancel}
        variant={confirm?.action === 'delete' || confirm?.action === 'cancel' ? 'danger' : 'warning'}
      />
      <AdminModuleHeader
        title={t.title}
        description={t.description}
        actions={
          !readOnly ? (
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => { setSettingsDraft(list.data?.settings || null); setSettingsOpen((v) => !v); }} className="inline-flex items-center gap-2 rounded-xl px-4 py-3 text-[10px] font-black uppercase tracking-widest border border-stone-200 bg-white text-stone-700 hover:bg-stone-50">
                <Settings2 size={14} />{t.settings}
              </button>
              <button type="button" onClick={() => { setDetailId(null); setEditing('new'); }} className="inline-flex items-center gap-2 rounded-xl px-4 py-3 text-[10px] font-black uppercase tracking-widest bg-green-600 text-white hover:bg-green-700">
                <Plus size={14} />{t.newVote}
              </button>
            </div>
          ) : null
        }
      />

      {settingsOpen && settingsDraft ? (
        <AdminPanel className="p-6 space-y-3">
          <div className="font-black text-stone-900">{t.settings}</div>
          <p className="text-xs text-stone-500 font-medium">{t.settingsHint}</p>
          <label className="flex items-center gap-2 text-sm font-bold text-stone-800 dark:text-stone-100">
            <input type="checkbox" checked={settingsDraft.proxies_enabled === true} onChange={(e) => setSettingsDraft({ ...settingsDraft, proxies_enabled: e.target.checked })} />
            {t.settingsProxiesEnabled}
          </label>
          <div className="grid md:grid-cols-3 gap-4 items-end">
            {(['proxy_deadline_hours', 'max_proxies_per_holder'] as const).map((k) => (
              <label key={k}>
                <span className="block text-[10px] font-black uppercase tracking-widest text-stone-400 mb-1">{k === 'proxy_deadline_hours' ? t.settingsDeadline : t.settingsMax}</span>
                <input type="number" min={0} value={settingsDraft[k]} onChange={(e) => setSettingsDraft({ ...settingsDraft, [k]: Number(e.target.value) })} className="w-full bg-stone-50 border border-stone-200 rounded-xl px-4 py-2.5 text-sm font-bold" />
              </label>
            ))}
            <button type="button" onClick={saveSettings} className="rounded-xl px-5 py-3 text-[10px] font-black uppercase tracking-widest bg-green-600 text-white hover:bg-green-700">{t.save}</button>
          </div>
        </AdminPanel>
      ) : null}

      {editing ? (
        <VotingForm
          key={editing === 'new' ? 'new' : editing.id}
          initial={editing === 'new' ? null : editing}
          onCancel={() => setEditing(null)}
          onSaved={() => { setEditing(null); showToast(t.saved, 'success'); refresh(); }}
        />
      ) : detailId ? (
        <AdminPanel className="p-6 space-y-5">
          <button type="button" onClick={() => setDetailId(null)} className="inline-flex items-center gap-1 text-xs font-black uppercase text-stone-500"><ArrowLeft size={14} />{t.back}</button>
          {detail.isLoading ? <div className="py-10 flex justify-center"><Loader2 className="animate-spin text-stone-300" /></div> : detail.error ? <div className="text-sm font-bold text-red-600">{errText(detail.error)}</div> : d ? (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="text-xl font-black text-stone-900">{d.vote.title}</div>
                  <div className="text-xs font-bold text-stone-400 mt-1">{(t as Record<string, any>)[`body_${d.vote.body}`]} · {dt(d.vote.starts_at)} – {dt(d.vote.ends_at)}</div>
                </div>
                {actions(d.vote)}
              </div>
              {d.tally ? (
                <div className="text-sm font-bold text-stone-700 space-y-1">
                  <div className="font-black text-stone-900">{t.results}</div>
                  <div>{t.eligible}: {d.tally.eligible} · {t.participation}: {d.tally.participation} · {t.quorumRequired}: {d.tally.quorum_required} · <span className={d.tally.quorum_met ? 'text-green-700' : 'text-red-700'}>{d.tally.quorum_met ? t.quorumMet : t.quorumNotMet}</span></div>
                  {d.vote.options.map((o) => <div key={o.key}>{o.label}: <b>{d.tally?.counts?.[o.key] || 0}</b></div>)}
                  <div className={d.tally.passed ? 'text-green-700 font-black' : 'text-red-700 font-black'}>{d.tally.passed ? t.passed : t.rejected}</div>
                </div>
              ) : null}
              {d.tally ? (
                <div className="text-xs font-bold text-stone-600 dark:text-stone-300">{t.abstained}: {d.tally.abstained ?? 0} · {t.notVoted}: {d.tally.not_voted ?? 0}</div>
              ) : null}
              {d.vote.is_secret ? (
                <>
                  <div className="rounded-xl bg-stone-50 dark:bg-stone-950 border border-stone-200 dark:border-stone-700 p-3 text-xs font-bold text-stone-700 dark:text-stone-200">{t.secretNotice}</div>
                  <Table title={t.participants} empty={t.none} head={[t.castAt, t.voter, t.weight]}
                    rows={(d.participants || []).map((p) => [dt(p.voted_at), p.name, String(p.weight)])} />
                  <Table title={t.receipts} empty={t.none} head={[t.receiptHash, t.weight]}
                    rows={(d.secretBallots || []).map((b) => [b.receipt_hash, String(b.weight)])} />
                </>
              ) : (
                <Table title={t.ballots} empty={t.none} head={[t.castAt, t.voter, t.option, t.weight, t.represents]}
                  rows={d.ballots.map((b) => [dt(b.cast_at), b.voterName, d.vote.options.find((o) => o.key === b.option_key)?.label || b.option_key, String(b.weight), b.representedNames.join(', ')])} />
              )}
              {!readOnly && list.data?.settings.proxies_enabled && d.vote.allow_proxy && d.vote.status === 'published' ? (
                <div className="space-y-2 rounded-xl border border-stone-200 dark:border-stone-700 p-4">
                  <div className="font-black text-stone-900 dark:text-white">{t.proxyRegister}</div>
                  <p className="text-xs text-stone-600 dark:text-stone-300">{t.proxyRegisterHint}</p>
                  <input value={proxySearch} onChange={(e) => void findMembers(e.target.value)} placeholder={t.scopeSearch} aria-label={t.scopeSearch} className="w-full bg-stone-50 dark:bg-stone-950 border border-stone-200 dark:border-stone-700 rounded-xl px-4 py-2.5 text-sm font-bold text-stone-800 dark:text-stone-100" />
                  {proxyFound.length ? (
                    <div className="border border-stone-100 dark:border-stone-800 rounded-xl divide-y divide-stone-100 dark:divide-stone-800 max-h-48 overflow-y-auto">
                      {proxyFound.map((m) => (
                        <div key={m.id} className="flex items-center justify-between gap-2 px-3 py-2 text-sm font-bold text-stone-800 dark:text-stone-100">
                          <span className="truncate">{memberName(m)} <span className="text-stone-500 dark:text-stone-400 font-medium">{m.email}</span></span>
                          <span className="flex gap-1 shrink-0">
                            <button type="button" className={btn} onClick={() => setProxyGrantor(m)}>{t.grantor}</button>
                            <button type="button" className={btn} onClick={() => setProxyHolder(m)}>{t.proxy}</button>
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : null}
                  <div className="text-sm font-bold text-stone-800 dark:text-stone-100">{t.grantor}: {proxyGrantor ? memberName(proxyGrantor) : '—'} → {t.proxy}: {proxyHolder ? memberName(proxyHolder) : '—'}</div>
                  <button type="button" disabled={!proxyGrantor || !proxyHolder || proxyGrantor.id === proxyHolder.id} onClick={saveProxy} className="rounded-xl px-4 py-2 text-[10px] font-black uppercase tracking-widest bg-green-700 text-white disabled:opacity-40">{t.save}</button>
                </div>
              ) : null}
              <Table title={t.proxies} empty={t.none} head={[t.grantor, t.proxy, t.castAt]}
                rows={d.proxies.map((p) => [p.grantorName, p.proxyName, `${dt(p.created_at)}${p.revoked_at ? ` (${t.revoked} ${dt(p.revoked_at)})` : ''}`])} />
              {!readOnly && d.vote.status === 'published' && d.proxies.some((p) => !p.revoked_at) ? (
                <div className="flex flex-wrap gap-2">
                  {d.proxies.filter((p) => !p.revoked_at).map((p) => (
                    <button key={p.id} type="button" className={`${btn} !text-red-700 dark:!text-red-300`} onClick={() => revokeProxy(p.grantor_id)}>{t.proxyRevoke}: {p.grantorName}</button>
                  ))}
                </div>
              ) : null}
              {d.vote.discussion_enabled ? (
                <div className="space-y-2">
                  <div className="font-black text-stone-900 dark:text-white">{t.discussion}</div>
                  {(comments.data?.comments || []).map((c) => (
                    <div key={c.id} className="rounded-xl border border-stone-200 dark:border-stone-700 p-3 text-sm">
                      <div className="flex justify-between gap-2 text-xs font-bold text-stone-600 dark:text-stone-300">
                        <span>{c.author_name || '—'} · {dt(c.created_at)}</span>
                        {!readOnly && !c.deleted_at ? <button type="button" onClick={() => hideComment(c.id)} aria-label={t.hideComment} className="text-red-700 dark:text-red-300"><Trash2 size={14} /></button> : null}
                      </div>
                      <div className="mt-1 text-stone-800 dark:text-stone-100 whitespace-pre-wrap">{c.deleted_at ? <i>{t.commentHidden}</i> : c.body}</div>
                    </div>
                  ))}
                  {!comments.data?.comments?.length ? <div className="text-xs text-stone-500 dark:text-stone-400 font-bold uppercase">{t.none}</div> : null}
                </div>
              ) : null}
              <Table title={t.audit} empty={t.none} head={[t.castAt, t.actor, t.action]}
                rows={d.audit.map((a) => [dt(a.created_at), a.actor_email || '—', a.action])} />
              <div className="text-[10px] font-mono text-stone-400 break-all">{t.fingerprint}: {d.fingerprint}</div>
            </>
          ) : null}
        </AdminPanel>
      ) : list.isLoading ? (
        <div className="py-16 flex justify-center"><Loader2 className="animate-spin text-stone-300" /></div>
      ) : list.error ? (
        <AdminPanel className="p-6 text-sm font-bold text-red-600">{errText(list.error)}</AdminPanel>
      ) : (
        <AdminPanel className="p-6 overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-[10px] uppercase tracking-widest text-stone-400"><th className="py-2">{t.fTitle}</th><th>{t.window}</th><th /><th>{t.eligible}</th><th>{t.participation}</th><th /></tr></thead>
            <tbody>
              {(list.data?.votes || []).map((v) => (
                <tr key={v.id} className="border-t border-stone-100 align-top">
                  <td className="py-3 font-bold text-stone-800">{v.title}<div className="text-[10px] uppercase text-stone-400">{(t as Record<string, any>)[`body_${v.body}`]}</div></td>
                  <td className="py-3 text-xs">{dt(v.starts_at)}<br />{dt(v.ends_at)}</td>
                  <td className="py-3"><span className={`px-2 py-1 rounded-lg text-[10px] font-black uppercase ${STATUS_CLS[v.status]}`}>{status(v.status)}</span></td>
                  <td className="py-3">{v.status === 'draft' ? '—' : v.eligible_count}</td>
                  <td className="py-3">{v.status === 'draft' ? '—' : v.participation}</td>
                  <td className="py-3">{actions(v)}</td>
                </tr>
              ))}
              {!list.data?.votes.length ? <tr><td colSpan={6} className="py-6 text-center text-stone-400 text-xs font-bold uppercase">{t.empty}</td></tr> : null}
            </tbody>
          </table>
        </AdminPanel>
      )}
    </div>
  );
}

function Table({ title, head, rows, empty }: { title: string; head: string[]; rows: string[][]; empty: string }) {
  return (
    <div className="overflow-x-auto">
      <div className="font-black text-stone-900 mb-2">{title}</div>
      <table className="w-full text-sm">
        <thead><tr className="text-left text-[10px] uppercase tracking-widest text-stone-500 dark:text-stone-400">{head.map((h) => <th key={h} className="py-1">{h}</th>)}</tr></thead>
        <tbody>
          {rows.map((r, i) => <tr key={i} className="border-t border-stone-100 dark:border-stone-800 text-stone-800 dark:text-stone-100">{r.map((c, j) => <td key={j} className="py-1.5 pr-3 break-all">{c}</td>)}</tr>)}
          {!rows.length ? <tr><td colSpan={head.length} className="py-3 text-xs text-stone-400 font-bold uppercase">{empty}</td></tr> : null}
        </tbody>
      </table>
    </div>
  );
}
