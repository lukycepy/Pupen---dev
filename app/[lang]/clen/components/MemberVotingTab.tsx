'use client';

import React, { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, FileDown, Gavel, Loader2, MessageSquare, Paperclip, ShieldCheck } from 'lucide-react';
import { useDictionary } from '@/app/context/DictionaryContext';
import { useToast } from '@/app/context/ToastContext';
import ConfirmModal from '@/app/components/ConfirmModal';
import CopyButton from '@/app/components/CopyButton';
import { authDownload, authJson } from '@/lib/http/auth-fetch';
import VotingProxyPanel, { type ProxyVote } from './VotingProxyPanel';

type Option = { key: string; label: string; label_en?: string | null };
type Tally = {
  eligible: number;
  ballots: number;
  participation: number;
  quorum_required: number;
  quorum_met: boolean;
  counts: Record<string, number>;
  leader: string | null;
  passed: boolean;
  abstained?: number;
  not_voted?: number;
};
type Vote = ProxyVote & {
  title: string;
  title_en: string | null;
  description: string | null;
  description_en: string | null;
  options: Option[];
  starts_at: string;
  ends_at: string;
  status: 'published' | 'closed' | 'cancelled';
  state: string;
  approval_threshold: string;
  approval_option_key: string | null;
  tally: Tally | null;
  my_ballot: { option_key?: string; option_keys?: string[]; ranked_order?: string[]; abstain?: boolean; secret?: boolean; weight: number; cast_at?: string } | null;
  can_vote: boolean;
  is_secret?: boolean;
  vote_type?: 'single' | 'multiple' | 'ranked';
  max_choices?: number | null;
  allow_vote_change?: boolean;
  discussion_enabled?: boolean;
  attachments?: Array<{ label: string; url: string }>;
};
type Choice = { options: string[]; ranked: string[]; abstain: boolean; summary: string };

const RECEIPTS_KEY = 'pupen_vote_receipts_v1';
const loadReceipts = (): Record<string, string> => {
  try {
    return JSON.parse(window.localStorage.getItem(RECEIPTS_KEY) || '{}') as Record<string, string>;
  } catch {
    return {};
  }
};
const saveReceipt = (voteId: string, hash: string) => {
  try {
    window.localStorage.setItem(RECEIPTS_KEY, JSON.stringify({ ...loadReceipts(), [voteId]: hash }));
  } catch {}
};

function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const h = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(h);
  }, []);
  return now;
}

function left(ms: number) {
  if (ms <= 0) return '0:00:00';
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d ? `${d} d ` : ''}${Math.floor((s % 86400) / 3600)}:${p(Math.floor((s % 3600) / 60))}:${p(s % 60)}`;
}

export default function MemberVotingTab({ lang }: { lang: string }) {
  const dict = useDictionary();
  const t = dict.memberVoting;
  const { showToast } = useToast();
  const qc = useQueryClient();
  const en = lang === 'en';
  const locale = en ? 'en-US' : 'cs-CZ';
  const now = useNow();
  const [pending, setPending] = useState<{ vote: Vote; choice: Choice } | null>(null);
  const [multi, setMulti] = useState<Record<string, string[]>>({});
  const [rank, setRank] = useState<Record<string, string[]>>({});
  const [receipts, setReceipts] = useState<Record<string, string>>({});
  const [verify, setVerify] = useState<Record<string, 'ok' | 'missing' | 'loading'>>({});
  const [openThread, setOpenThread] = useState<string | null>(null);

  useEffect(() => setReceipts(loadReceipts()), []);

  const q = useQuery({ queryKey: ['member_votes'], queryFn: () => authJson<{ votes: Vote[] }>('/api/voting'), refetchInterval: 60_000 });
  const refresh = () => qc.invalidateQueries({ queryKey: ['member_votes'] });
  const fail = (e: unknown) => {
    const code = e instanceof Error ? e.message : '';
    showToast((t.errors as Record<string, string>)[code] || code, 'error');
  };
  const pick = (cs: string, enText?: string | null) => (en && enText ? enText : cs);
  const dt = (v: string) => new Date(v).toLocaleString(locale);
  const optLabel = (v: Vote, key: string) => {
    const o = v.options.find((x) => x.key === key);
    return o ? pick(o.label, o.label_en) : key;
  };

  const cast = async () => {
    if (!pending) return;
    const { vote, choice } = pending;
    setPending(null);
    try {
      const res = await authJson<{ receipt_hash?: string; changed?: boolean }>(`/api/voting/${vote.id}/ballot`, {
        method: 'POST',
        json: choice.abstain ? { abstain: true } : vote.vote_type === 'ranked' ? { ranked: choice.ranked } : { options: choice.options },
      });
      if (res.receipt_hash) {
        saveReceipt(vote.id, res.receipt_hash);
        setReceipts(loadReceipts());
      }
      showToast(res.changed ? t.castChanged : t.castDone, 'success');
      refresh();
    } catch (e) {
      fail(e);
    }
  };

  const verifyReceipt = async (v: Vote) => {
    const hash = receipts[v.id];
    if (!hash) return;
    setVerify((s) => ({ ...s, [v.id]: 'loading' }));
    try {
      const r = await authJson<{ receipts: Array<{ hash: string }> }>(`/api/voting/${v.id}/receipts`);
      setVerify((s) => ({ ...s, [v.id]: r.receipts.some((x) => x.hash === hash) ? 'ok' : 'missing' }));
    } catch (e) {
      setVerify((s) => ({ ...s, [v.id]: 'missing' }));
      fail(e);
    }
  };

  const votes = q.data?.votes || [];
  const active = votes.filter((v) => v.status === 'published');
  const past = votes.filter((v) => v.status !== 'published');
  const optBtn = 'rounded-xl px-5 py-3 text-xs font-black uppercase tracking-widest border-2 border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-800 dark:text-stone-100 hover:border-green-600 hover:bg-green-50 dark:hover:bg-green-950 transition focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500';

  const ballotUi = (v: Vote) => {
    const type = v.vote_type || 'single';
    const abstainIsOption = v.options.some((o) => o.key === 'abstain');
    const choosable = v.options.filter((o) => o.key !== 'abstain' || type === 'single');
    const abstainBtn = !abstainIsOption || type !== 'single' ? (
      <button type="button" onClick={() => setPending({ vote: v, choice: { options: [], ranked: [], abstain: true, summary: t.abstain } })} className={`${optBtn} !border-dashed`}>
        {t.abstain}
      </button>
    ) : null;
    if (type === 'multiple') {
      const sel = multi[v.id] || [];
      const max = v.max_choices || choosable.length;
      return (
        <div className="space-y-2">
          <div className="text-xs font-bold text-stone-600 dark:text-stone-300">{t.multipleHint.replace('{max}', String(max))}</div>
          {choosable.map((o) => (
            <label key={o.key} className="flex items-center gap-2 text-sm font-bold text-stone-800 dark:text-stone-100">
              <input
                type="checkbox"
                checked={sel.includes(o.key)}
                disabled={!sel.includes(o.key) && sel.length >= max}
                onChange={(e) => setMulti((m) => ({ ...m, [v.id]: e.target.checked ? [...sel, o.key] : sel.filter((k) => k !== o.key) }))}
              />
              {pick(o.label, o.label_en)}
            </label>
          ))}
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={!sel.length} onClick={() => setPending({ vote: v, choice: { options: sel, ranked: [], abstain: false, summary: sel.map((k) => optLabel(v, k)).join(', ') } })} className={`${optBtn} !bg-green-700 !text-white !border-green-700 disabled:opacity-40`}>
              {t.cast}
            </button>
            {abstainBtn}
          </div>
        </div>
      );
    }
    if (type === 'ranked') {
      const order = rank[v.id] || choosable.map((o) => o.key);
      const move = (i: number, d: number) => {
        const next = [...order];
        const j = i + d;
        if (j < 0 || j >= next.length) return;
        [next[i], next[j]] = [next[j], next[i]];
        setRank((r) => ({ ...r, [v.id]: next }));
      };
      return (
        <div className="space-y-2">
          <div className="text-xs font-bold text-stone-600 dark:text-stone-300">{t.rankedHint}</div>
          <ol className="space-y-1">
            {order.map((k, i) => (
              <li key={k} className="flex items-center gap-2 rounded-xl border border-stone-200 dark:border-stone-700 px-3 py-2 text-sm font-bold text-stone-800 dark:text-stone-100">
                <span className="w-6 text-green-700 dark:text-green-400 font-black">{i + 1}.</span>
                <span className="flex-1">{optLabel(v, k)}</span>
                <button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label={t.moveUp} className="p-1 disabled:opacity-30"><ArrowUp size={14} /></button>
                <button type="button" onClick={() => move(i, 1)} disabled={i === order.length - 1} aria-label={t.moveDown} className="p-1 disabled:opacity-30"><ArrowDown size={14} /></button>
              </li>
            ))}
          </ol>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => setPending({ vote: v, choice: { options: [], ranked: order, abstain: false, summary: order.map((k, i) => `${i + 1}. ${optLabel(v, k)}`).join(', ') } })} className={`${optBtn} !bg-green-700 !text-white !border-green-700`}>
              {t.cast}
            </button>
            {abstainBtn}
          </div>
        </div>
      );
    }
    return (
      <div className="flex flex-wrap gap-2">
        {choosable.map((o) => (
          <button key={o.key} type="button" onClick={() => setPending({ vote: v, choice: { options: [o.key], ranked: [], abstain: false, summary: pick(o.label, o.label_en) } })} className={optBtn}>
            {pick(o.label, o.label_en)}
          </button>
        ))}
        {abstainBtn}
      </div>
    );
  };

  const card = (v: Vote) => {
    const tally = v.tally;
    const stateLabel = (t as Record<string, any>)[`state_${v.status === 'published' ? v.state : v.status}`] || v.state;
    const mine = v.my_ballot;
    const mySummary = mine && !mine.secret
      ? mine.abstain && !(mine.option_keys || []).includes('abstain')
        ? t.abstain
        : (mine.ranked_order?.length ? mine.ranked_order : mine.option_keys?.length ? mine.option_keys : mine.option_key ? [mine.option_key] : []).map((k) => optLabel(v, k)).join(', ')
      : null;
    const target = v.state === 'upcoming' ? v.starts_at : v.state === 'open' ? v.ends_at : null;
    return (
      <div key={v.id} className="bg-white dark:bg-stone-950 p-6 rounded-[2rem] border border-stone-100 dark:border-stone-800 shadow-sm space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-lg font-black text-stone-900 dark:text-stone-100">{pick(v.title, v.title_en)}</h3>
            <div className="text-xs font-bold text-stone-500 dark:text-stone-400 mt-1">{t.window}: {dt(v.starts_at)} – {dt(v.ends_at)}</div>
            {target ? <div className="text-xs font-black text-green-700 dark:text-green-400 mt-1">{v.state === 'upcoming' ? t.startsIn : t.endsIn}: {left(new Date(target).getTime() - now)}</div> : null}
          </div>
          <div className="flex flex-wrap gap-2">
            <span className="px-3 py-1 rounded-lg text-[10px] font-black uppercase bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-200">{v.is_secret ? t.secret : t.public}</span>
            <span className="px-3 py-1 rounded-lg text-[10px] font-black uppercase bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-200">{stateLabel}</span>
          </div>
        </div>
        {v.description ? <p className="text-sm text-stone-600 dark:text-stone-300 font-medium whitespace-pre-line">{pick(v.description, v.description_en)}</p> : null}

        {v.attachments?.length ? (
          <ul className="space-y-1">
            {v.attachments.map((a) => (
              <li key={a.url}>
                <a href={a.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-sm font-bold text-green-800 dark:text-green-300 underline">
                  <Paperclip size={14} /> {a.label}
                </a>
              </li>
            ))}
          </ul>
        ) : null}

        {tally ? (
          <div className="text-sm font-bold text-stone-600 dark:text-stone-300 space-y-1">
            <div>
              {t.participation}: {tally.participation} / {tally.eligible} · {tally.quorum_met ? t.quorumMet : t.quorumNotMet} ({t.quorum}: {tally.quorum_required})
            </div>
            {v.status === 'closed' ? (
              <div className="space-y-1">
                <div className="text-[10px] font-black uppercase tracking-widest text-stone-500 dark:text-stone-400">{t.results}</div>
                {v.options.map((o) => (
                  <div key={o.key}>{pick(o.label, o.label_en)}: <b>{tally.counts?.[o.key] || 0}</b></div>
                ))}
                <div>{t.abstain}: <b>{tally.abstained ?? 0}</b> · {t.notVoted}: <b>{tally.not_voted ?? 0}</b></div>
                <div className={tally.passed ? 'text-green-700 dark:text-green-400 font-black' : 'text-red-700 dark:text-red-400 font-black'}>
                  {v.approval_threshold === 'plurality'
                    ? tally.passed && tally.leader
                      ? `${t.elected}: ${optLabel(v, tally.leader)}`
                      : t.undecided
                    : tally.passed ? t.passed : t.rejected}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}

        {mine ? (
          <div className="text-sm font-black text-green-800 dark:text-green-300">
            {mine.secret ? t.secretVoted : `${t.myBallot}: ${mySummary}`}
            {mine.weight > 1 ? ` (${t.weightLabel} ${mine.weight})` : ''}
          </div>
        ) : null}
        {v.is_secret && receipts[v.id] ? (
          <div className="rounded-xl border border-stone-200 dark:border-stone-700 p-3 space-y-2">
            <div className="text-[10px] font-black uppercase tracking-widest text-stone-500 dark:text-stone-400 flex items-center gap-1"><ShieldCheck size={12} /> {t.receipt}</div>
            <div className="font-mono text-xs break-all text-stone-800 dark:text-stone-100">{receipts[v.id]}</div>
            <div className="flex flex-wrap items-center gap-2">
              <CopyButton value={receipts[v.id]} idleLabel={t.copyReceipt} className="border-stone-200 bg-white text-stone-700 hover:bg-stone-50" />
              <button type="button" onClick={() => verifyReceipt(v)} className="rounded-xl px-3 py-2 text-[10px] font-black uppercase tracking-widest border border-stone-300 dark:border-stone-600 text-stone-800 dark:text-stone-100">
                {verify[v.id] === 'loading' ? <Loader2 size={12} className="inline animate-spin" /> : null} {t.verifyReceipt}
              </button>
              {verify[v.id] === 'ok' ? <span className="text-xs font-black text-green-700 dark:text-green-400">{t.receiptCounted}</span> : null}
              {verify[v.id] === 'missing' ? <span className="text-xs font-black text-red-700 dark:text-red-400">{t.receiptMissing}</span> : null}
            </div>
            <p className="text-[11px] text-stone-600 dark:text-stone-300">{t.receiptHint}</p>
          </div>
        ) : null}

        {v.can_vote ? (
          <div className="space-y-2">
            <div className="text-[10px] font-black uppercase tracking-widest text-stone-500 dark:text-stone-400">{mine ? t.changeVote : t.castTitle}</div>
            {v.representing.length ? <p className="text-xs font-bold text-amber-800 dark:text-amber-300">{t.castWeight.replace('{weight}', String(1 + v.representing.length))}</p> : null}
            {v.is_secret ? <p className="text-xs font-bold text-stone-600 dark:text-stone-300">{t.secretHint}</p> : null}
            {ballotUi(v)}
          </div>
        ) : v.state === 'upcoming' ? (
          <p className="text-xs font-bold text-stone-500 dark:text-stone-400">{t.notStarted}</p>
        ) : v.my_proxy && v.state === 'open' ? (
          <p className="text-xs font-bold text-amber-800 dark:text-amber-300">{t.proxyDelegatedNote}</p>
        ) : null}

        {v.status === 'published' && v.allow_proxy ? <VotingProxyPanel vote={v} lang={lang} onChanged={refresh} /> : null}

        {v.discussion_enabled ? (
          <div>
            <button type="button" onClick={() => setOpenThread(openThread === v.id ? null : v.id)} className="inline-flex items-center gap-2 text-xs font-black uppercase tracking-widest text-green-800 dark:text-green-300">
              <MessageSquare size={14} /> {t.discussion}
            </button>
            {openThread === v.id ? <Discussion voteId={v.id} canPost={v.status === 'published'} lang={lang} /> : null}
          </div>
        ) : null}

        {v.status === 'closed' ? (
          <button type="button" onClick={() => authDownload(`/api/voting/${v.id}/pdf`, `hlasovani_${v.id}.pdf`).catch(fail)} className="inline-flex items-center gap-2 rounded-xl px-4 py-3 text-[10px] font-black uppercase tracking-widest border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-700 dark:text-stone-100 hover:bg-stone-50 dark:hover:bg-stone-800">
            <FileDown size={14} /> {t.downloadPdf}
          </button>
        ) : null}
      </div>
    );
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      <ConfirmModal
        isOpen={!!pending}
        onClose={() => setPending(null)}
        onConfirm={cast}
        title={t.castConfirmTitle}
        message={pending ? `${t.castConfirmMessage.replace('{option}', pending.choice.summary)}${pending.vote.is_secret ? ` ${t.secretConfirmNote}` : ''}` : ''}
        confirmLabel={t.cast}
        cancelLabel={t.cancelBtn}
        variant="warning"
      />
      <div className="bg-white dark:bg-stone-950 p-8 rounded-[3rem] border border-stone-100 dark:border-stone-800 shadow-sm">
        <h2 className="text-2xl font-black text-stone-900 dark:text-stone-100 tracking-tight flex items-center gap-3">
          <Gavel className="text-green-600 dark:text-green-400" /> {t.title}
        </h2>
        <p className="text-stone-500 dark:text-stone-400 font-medium mt-2">{t.subtitle}</p>
      </div>

      {q.isLoading ? (
        <div className="py-10 flex justify-center"><Loader2 className="animate-spin text-stone-400" /></div>
      ) : q.error ? (
        <div className="text-sm font-bold text-red-700 dark:text-red-400">{(q.error as Error).message}</div>
      ) : !votes.length ? (
        <div className="text-center py-10 text-xs font-bold uppercase text-stone-500 dark:text-stone-400">{t.empty}</div>
      ) : (
        <>
          {active.length ? <div className="space-y-4"><div className="text-[10px] font-black uppercase tracking-widest text-stone-500 dark:text-stone-400 px-2">{t.active}</div>{active.map(card)}</div> : null}
          {past.length ? <div className="space-y-4"><div className="text-[10px] font-black uppercase tracking-widest text-stone-500 dark:text-stone-400 px-2">{t.past}</div>{past.map(card)}</div> : null}
        </>
      )}
    </div>
  );
}

function Discussion({ voteId, canPost, lang }: { voteId: string; canPost: boolean; lang: string }) {
  const t = useDictionary().memberVoting;
  const { showToast } = useToast();
  const qc = useQueryClient();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const key = ['member_vote_comments', voteId];
  const q = useQuery({
    queryKey: key,
    queryFn: () => authJson<{ comments: Array<{ id: string; created_at: string; author: string; body: string | null; deleted: boolean; mine: boolean }> }>(`/api/voting/${voteId}/comments`),
    refetchInterval: 30_000,
  });
  const post = async () => {
    setBusy(true);
    try {
      await authJson(`/api/voting/${voteId}/comments`, { method: 'POST', json: { body: text } });
      setText('');
      qc.invalidateQueries({ queryKey: key });
    } catch (e) {
      const code = e instanceof Error ? e.message : '';
      showToast((t.errors as Record<string, string>)[code] || code, 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mt-3 space-y-2">
      {(q.data?.comments || []).map((c) => (
        <div key={c.id} className="rounded-xl border border-stone-200 dark:border-stone-700 p-3">
          <div className="text-xs font-bold text-stone-600 dark:text-stone-300">{c.author} · {new Date(c.created_at).toLocaleString(lang === 'en' ? 'en-US' : 'cs-CZ')}</div>
          <div className="text-sm text-stone-800 dark:text-stone-100 whitespace-pre-wrap mt-1">{c.deleted ? <i>{t.commentHidden}</i> : c.body}</div>
        </div>
      ))}
      {!q.isLoading && !q.data?.comments?.length ? <div className="text-xs font-bold text-stone-500 dark:text-stone-400">{t.noComments}</div> : null}
      {canPost ? (
        <div className="space-y-2">
          <textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder={t.commentPlaceholder} aria-label={t.commentPlaceholder} maxLength={4000} className="w-full rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 px-3 py-2 text-sm placeholder:text-stone-400 dark:placeholder:text-stone-500" />
          <button type="button" disabled={busy || !text.trim()} onClick={post} className="rounded-xl px-4 py-2 text-[10px] font-black uppercase tracking-widest bg-green-700 text-white disabled:opacity-40">{t.commentSend}</button>
        </div>
      ) : null}
    </div>
  );
}
