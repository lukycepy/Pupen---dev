'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FileDown, Gavel, Loader2 } from 'lucide-react';
import { useDictionary } from '@/app/context/DictionaryContext';
import { useToast } from '@/app/context/ToastContext';
import ConfirmModal from '@/app/components/ConfirmModal';
import { authDownload, authJson } from '@/lib/http/auth-fetch';
import VotingProxyPanel, { type ProxyVote } from './VotingProxyPanel';

type Option = { key: string; label: string; label_en?: string | null };
type Tally = { eligible: number; ballots: number; participation: number; quorum_required: number; quorum_met: boolean; counts: Record<string, number>; leader: string | null; passed: boolean };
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
  my_ballot: { option_key: string; weight: number } | null;
  can_vote: boolean;
};

export default function MemberVotingTab({ lang }: { lang: string }) {
  const dict = useDictionary();
  const t = dict.memberVoting;
  const { showToast } = useToast();
  const qc = useQueryClient();
  const en = lang === 'en';
  const locale = en ? 'en-US' : 'cs-CZ';
  const [pending, setPending] = useState<{ vote: Vote; option: Option } | null>(null);

  const q = useQuery({ queryKey: ['member_votes'], queryFn: () => authJson<{ votes: Vote[] }>('/api/voting'), refetchInterval: 60_000 });
  const refresh = () => qc.invalidateQueries({ queryKey: ['member_votes'] });
  const fail = (e: unknown) => {
    const code = e instanceof Error ? e.message : '';
    showToast((t.errors as Record<string, string>)[code] || code, 'error');
  };
  const pick = (cs: string, enText?: string | null) => (en && enText ? enText : cs);
  const dt = (v: string) => new Date(v).toLocaleString(locale);

  const cast = async () => {
    if (!pending) return;
    const { vote, option } = pending;
    setPending(null);
    try {
      await authJson(`/api/voting/${vote.id}/ballot`, { method: 'POST', json: { option: option.key } });
      showToast(t.castDone, 'success');
      refresh();
    } catch (e) {
      fail(e);
    }
  };

  const votes = q.data?.votes || [];
  const active = votes.filter((v) => v.status === 'published');
  const past = votes.filter((v) => v.status !== 'published');

  const card = (v: Vote) => {
    const tally = v.tally;
    const stateLabel = (t as Record<string, any>)[`state_${v.status === 'published' ? v.state : v.status}`] || v.state;
    const myOption = v.my_ballot ? v.options.find((o) => o.key === v.my_ballot!.option_key) : null;
    return (
      <div key={v.id} className="bg-white dark:bg-stone-950 p-6 rounded-[2rem] border border-stone-100 dark:border-stone-800 shadow-sm space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-lg font-black text-stone-900 dark:text-stone-100">{pick(v.title, v.title_en)}</h3>
            <div className="text-xs font-bold text-stone-400 mt-1">{t.window}: {dt(v.starts_at)} – {dt(v.ends_at)}</div>
          </div>
          <span className="px-3 py-1 rounded-lg text-[10px] font-black uppercase bg-stone-100 text-stone-700">{stateLabel}</span>
        </div>
        {v.description ? <p className="text-sm text-stone-600 dark:text-stone-300 font-medium whitespace-pre-line">{pick(v.description, v.description_en)}</p> : null}

        {tally ? (
          <div className="text-sm font-bold text-stone-600 dark:text-stone-300 space-y-1">
            <div>{t.participation}: {tally.participation} · {tally.quorum_met ? t.quorumMet : t.quorumNotMet} ({t.quorum}: {tally.quorum_required})</div>
            {v.status === 'closed' ? (
              <div className="space-y-1">
                <div className="text-[10px] font-black uppercase tracking-widest text-stone-400">{t.results}</div>
                {v.options.map((o) => (
                  <div key={o.key}>{pick(o.label, o.label_en)}: <b>{tally.counts?.[o.key] || 0}</b></div>
                ))}
                <div className={tally.passed ? 'text-green-700 font-black' : 'text-red-700 font-black'}>
                  {v.approval_threshold === 'plurality'
                    ? tally.passed && tally.leader
                      ? `${t.elected}: ${pick(v.options.find((o) => o.key === tally.leader)?.label || '', v.options.find((o) => o.key === tally.leader)?.label_en)}`
                      : t.undecided
                    : tally.passed ? t.passed : t.rejected}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}

        {v.status === 'published' && myOption ? (
          <div className="text-sm font-black text-green-700">{t.myBallot}: {pick(myOption.label, myOption.label_en)}</div>
        ) : null}
        {v.can_vote ? (
          <div className="space-y-2">
            <div className="text-[10px] font-black uppercase tracking-widest text-stone-400">{t.castTitle}</div>
            {v.representing.length ? <p className="text-xs font-bold text-amber-700">{t.castWeight.replace('{weight}', String(1 + v.representing.length))}</p> : null}
            <div className="flex flex-wrap gap-2">
              {v.options.map((o) => (
                <button key={o.key} type="button" onClick={() => setPending({ vote: v, option: o })} className="rounded-xl px-5 py-3 text-xs font-black uppercase tracking-widest border-2 border-stone-200 bg-white text-stone-800 hover:border-green-600 hover:bg-green-50 transition">
                  {pick(o.label, o.label_en)}
                </button>
              ))}
            </div>
          </div>
        ) : v.state === 'upcoming' ? (
          <p className="text-xs font-bold text-stone-400">{t.notStarted}</p>
        ) : v.my_proxy && v.state === 'open' ? (
          <p className="text-xs font-bold text-amber-700">{t.proxyDelegatedNote}</p>
        ) : null}

        {v.status === 'published' ? <VotingProxyPanel vote={v} lang={lang} onChanged={refresh} /> : null}

        {v.status === 'closed' ? (
          <button type="button" onClick={() => authDownload(`/api/voting/${v.id}/pdf`, `hlasovani_${v.id}.pdf`).catch(fail)} className="inline-flex items-center gap-2 rounded-xl px-4 py-3 text-[10px] font-black uppercase tracking-widest border border-stone-200 bg-white text-stone-700 hover:bg-stone-50">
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
        message={pending ? t.castConfirmMessage.replace('{option}', pick(pending.option.label, pending.option.label_en)) : ''}
        confirmLabel={t.cast}
        cancelLabel={t.cancelBtn}
        variant="warning"
      />
      <div className="bg-white dark:bg-stone-950 p-8 rounded-[3rem] border border-stone-100 dark:border-stone-800 shadow-sm">
        <h2 className="text-2xl font-black text-stone-900 dark:text-stone-100 tracking-tight flex items-center gap-3">
          <Gavel className="text-green-600" /> {t.title}
        </h2>
        <p className="text-stone-500 font-medium mt-2">{t.subtitle}</p>
      </div>

      {q.isLoading ? (
        <div className="py-10 flex justify-center"><Loader2 className="animate-spin text-stone-300" /></div>
      ) : q.error ? (
        <div className="text-sm font-bold text-red-600">{(q.error as Error).message}</div>
      ) : !votes.length ? (
        <div className="text-center py-10 text-xs font-bold uppercase text-stone-400">{t.empty}</div>
      ) : (
        <>
          {active.length ? <div className="space-y-4"><div className="text-[10px] font-black uppercase tracking-widest text-stone-400 px-2">{t.active}</div>{active.map(card)}</div> : null}
          {past.length ? <div className="space-y-4"><div className="text-[10px] font-black uppercase tracking-widest text-stone-400 px-2">{t.past}</div>{past.map(card)}</div> : null}
        </>
      )}
    </div>
  );
}
