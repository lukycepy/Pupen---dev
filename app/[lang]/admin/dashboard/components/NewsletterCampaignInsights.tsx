'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams } from 'next/navigation';
import { Loader2, Send, Trophy } from 'lucide-react';
import { useDictionary } from '@/app/context/DictionaryContext';
import { useToast } from '@/app/context/ToastContext';
import { authJson } from '@/lib/http/auth-fetch';

type VariantStats = { sent: number; uniqueOpens: number; uniqueClicks: number; openRate: number; clickRate: number };
type Data = {
  campaign: {
    id: string; sent_at: string | null; ab_enabled: boolean | null; subject_a: string | null; subject_b: string | null; ab_mode: string | null;
    ab_sample_pct: number | null; ab_winner: 'a' | 'b' | null; ab_decided_at: string | null; ab_holdout_count: number | null; is_public_archive: boolean;
  };
  stats: { a: VariantStats; b: VariantStats; suggestedWinner: 'a' | 'b'; confidence: number } | null;
  pendingHoldout: number;
};

const pct = (n: number) => `${(n * 100).toLocaleString(undefined, { maximumFractionDigits: 1 })} %`;

/** Detail kampaně: porovnání předmětů A/B, rozeslání vítěze zbytku publika a zveřejnění v archivu. */
export default function NewsletterCampaignInsights({ id }: { id: string }) {
  const lang = useParams<{ lang?: string }>()?.lang === 'en' ? 'en' : 'cs';
  const t = useDictionary().newsletterAb as Record<string, string>;
  const { showToast } = useToast();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const q = useQuery({ queryKey: ['newsletter_campaign', id], queryFn: () => authJson<Data>(`/api/admin/newsletter/campaign?id=${encodeURIComponent(id)}`) });

  const post = async (json: Record<string, unknown>, ok: string) => {
    setBusy(true);
    try {
      await authJson('/api/admin/newsletter/campaign', { method: 'POST', json });
      showToast(ok, 'success');
      await qc.invalidateQueries({ queryKey: ['newsletter_campaign', id] });
    } catch (e) {
      const code = e instanceof Error ? e.message : 'Error';
      showToast(t[`err_${code}`] || code, 'error');
    } finally {
      setBusy(false);
    }
  };

  if (q.isLoading) return <Loader2 className="animate-spin text-stone-400" size={18} />;
  if (!q.data) return null;
  const { campaign: c, stats, pendingHoldout } = q.data;

  return (
    <div className="space-y-4">
      {c.ab_enabled && stats ? (
        <div className="rounded-2xl border border-stone-100 bg-stone-50 p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="text-[10px] font-black uppercase tracking-widest text-stone-400">
              {t.title} · {c.ab_mode === 'sample' ? `${t.modeSample} ${c.ab_sample_pct}% / ${c.ab_sample_pct}%` : t.modeSplit}
            </div>
            <div className="text-xs font-bold text-stone-500">{t.confidence}: {pct(stats.confidence)}</div>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            {(['a', 'b'] as const).map((v) => {
              const s = stats[v];
              const lead = (c.ab_winner || stats.suggestedWinner) === v;
              return (
                <div key={v} className={`rounded-2xl border-2 bg-white p-4 ${lead ? 'border-green-600' : 'border-stone-200'}`}>
                  <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-widest">
                    <span>{t.variant} {v.toUpperCase()}</span>
                    {lead ? <span className="flex items-center gap-1 text-green-700"><Trophy size={12} /> {c.ab_winner ? t.winner : t.leading}</span> : null}
                  </div>
                  <p className="mt-1 font-bold text-stone-900">{v === 'a' ? c.subject_a : c.subject_b}</p>
                  <div className="mt-2 h-2 overflow-hidden rounded-full bg-stone-100" aria-hidden>
                    <div className="h-full bg-green-600" style={{ width: `${Math.min(100, s.openRate * 100)}%` }} />
                  </div>
                  <dl className="mt-2 grid grid-cols-3 gap-2 text-xs">
                    <div><dt className="text-stone-400">{t.sent}</dt><dd className="font-black">{c.ab_mode === 'sample' ? s.sent : `≈${s.sent}`}</dd></div>
                    <div><dt className="text-stone-400">{t.openRate}</dt><dd className="font-black">{pct(s.openRate)}</dd></div>
                    <div><dt className="text-stone-400">{t.clickRate}</dt><dd className="font-black">{pct(s.clickRate)}</dd></div>
                  </dl>
                </div>
              );
            })}
          </div>
          {c.ab_mode === 'sample' ? (
            c.ab_winner ? (
              <p className="mt-3 text-xs font-bold text-green-700">{t.winnerSent} {c.ab_winner.toUpperCase()} · {c.ab_decided_at ? new Date(c.ab_decided_at).toLocaleString(lang) : ''}</p>
            ) : (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold text-stone-600">{t.holdoutWaiting}: {pendingHoldout}</span>
                {(['a', 'b'] as const).map((v) => (
                  <button key={v} type="button" disabled={busy || !pendingHoldout}
                    onClick={() => { if (window.confirm(`${t.confirmSend} ${v.toUpperCase()} (${pendingHoldout})?`)) void post({ action: 'ab_finalize', id, winner: v }, t.winnerSentToast); }}
                    className={`inline-flex items-center gap-1 rounded-xl px-3 py-2 text-[10px] font-black uppercase tracking-widest ${stats.suggestedWinner === v ? 'bg-green-600 text-white' : 'border border-stone-300 bg-white'} disabled:opacity-50`}>
                    <Send size={12} /> {t.sendWinner} {v.toUpperCase()}
                  </button>
                ))}
              </div>
            )
          ) : null}
        </div>
      ) : null}

      <label className="flex items-center gap-3 rounded-2xl border border-stone-100 bg-stone-50 p-4 text-sm font-bold">
        <input type="checkbox" disabled={busy || !c.sent_at} checked={c.is_public_archive} onChange={(e) => void post({ action: 'archive', id, value: e.target.checked }, t.archiveSaved)} />
        <span>{t.archiveToggle}</span>
        {c.is_public_archive ? <a href={`/${lang}/newsletter/archiv/${c.id}`} target="_blank" rel="noreferrer" className="ml-auto text-xs underline">{t.archiveOpen}</a> : null}
      </label>
    </div>
  );
}
