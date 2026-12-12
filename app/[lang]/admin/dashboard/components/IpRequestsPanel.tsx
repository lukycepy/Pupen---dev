'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Inbox, X } from 'lucide-react';
import { useToast } from '@/app/context/ToastContext';
import { authJson } from '@/lib/http/auth-fetch';

type Row = {
  id: string;
  ip_address: string;
  requester_name: string;
  requester_email: string | null;
  reason: string | null;
  status: 'pending' | 'approved' | 'rejected';
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_note: string | null;
  created_at: string;
};

const btn = 'inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-[10px] font-black uppercase tracking-widest transition disabled:opacity-50 border border-stone-300';

/** Schvalovací fronta žádostí o povolení IP (podsekce IP whitelistu). */
export default function IpRequestsPanel({ lang, t }: { lang: string; t: Record<string, string> }) {
  const { showToast } = useToast();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['admin_ip_requests'],
    queryFn: () => authJson<{ pending: Row[]; pendingCount: number; history: Row[] }>('/api/admin/platform/ip-requests'),
    refetchInterval: 60_000,
  });
  const [busy, setBusy] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});

  const fmt = (v: string | null) => (v ? new Date(v).toLocaleString(lang === 'en' ? 'en-GB' : 'cs-CZ', { timeZone: 'Europe/Prague' }) : '–');

  const review = async (row: Row, action: 'approve' | 'reject') => {
    setBusy(row.id);
    try {
      const res = await authJson<{ mail: string }>('/api/admin/platform/ip-requests', { method: 'POST', json: { id: row.id, action, note: notes[row.id] } });
      const msg = action === 'reject' ? t.reqRejected : res.mail === 'failed' ? t.reqApprovedMailFailed : t.reqApproved;
      showToast(msg, res.mail === 'failed' ? 'error' : 'success');
    } catch (e) {
      const code = e instanceof Error ? e.message : 'Error';
      showToast(t[`err_${code}`] || code, 'error');
    } finally {
      // Schválení mění i seznam IP – obnovit obojí, aby další „Uložit“ novou IP nepřepsalo.
      await Promise.all([qc.invalidateQueries({ queryKey: ['admin_ip_requests'] }), action === 'approve' ? qc.invalidateQueries({ queryKey: ['admin_platform'] }) : null]);
      setBusy(null);
    }
  };

  return (
    <div className="space-y-3 border-t border-stone-200 pt-4 dark:border-white/20">
      <h4 className="flex items-center gap-2 text-xs font-black uppercase tracking-widest">
        <Inbox size={14} /> {t.reqTitle}
        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] text-amber-800">{t.reqPending}: {q.data?.pendingCount ?? 0}</span>
      </h4>

      {q.isError ? <p className="text-xs font-bold text-red-600">{t.reqLoadError}</p> : null}
      {q.data && !q.data.pending.length ? <p className="text-sm text-stone-500">{t.reqEmpty}</p> : null}

      {(q.data?.pending || []).map((r) => (
        <div key={r.id} className="space-y-2 rounded-xl border border-stone-200 p-3 dark:border-white/20">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm">
            <code className="font-black">{r.ip_address}</code>
            <span className="font-bold">{r.requester_name}</span>
            {r.requester_email ? <span className="text-stone-500">{r.requester_email}</span> : null}
            <span className="text-xs text-stone-500">{fmt(r.created_at)}</span>
          </div>
          {r.reason ? <p className="break-words text-sm text-stone-600 dark:text-stone-300">{r.reason}</p> : null}
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" disabled={busy !== null} className={`${btn} bg-green-600 text-white`} onClick={() => void review(r, 'approve')}>
              <Check size={12} /> {t.reqApprove}
            </button>
            <input
              className="min-w-[180px] flex-1 rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm dark:border-white/30 dark:bg-black"
              maxLength={300}
              aria-label={t.reqNote}
              placeholder={t.reqNote}
              value={notes[r.id] || ''}
              onChange={(e) => setNotes((p) => ({ ...p, [r.id]: e.target.value }))}
            />
            <button type="button" disabled={busy !== null} className={`${btn} text-red-600`} onClick={() => void review(r, 'reject')}>
              <X size={12} /> {t.reqReject}
            </button>
          </div>
        </div>
      ))}

      {q.data?.history.length ? (
        <details>
          <summary className="cursor-pointer text-xs font-black uppercase tracking-widest text-stone-500">{t.reqHistory}</summary>
          <ul className="mt-2 divide-y divide-stone-100 text-xs dark:divide-stone-800">
            {q.data.history.map((r) => (
              <li key={r.id} className="flex flex-wrap gap-x-3 py-2">
                <code className="font-black">{r.ip_address}</code>
                <span>{r.requester_name}</span>
                <span className={r.status === 'approved' ? 'font-bold text-green-700' : 'font-bold text-red-600'}>
                  {r.status === 'approved' ? t.reqStatusApproved : t.reqStatusRejected}
                </span>
                <span className="text-stone-500">{fmt(r.reviewed_at)} · {r.reviewed_by || '–'}</span>
                {r.review_note ? <span className="text-stone-500">{r.review_note}</span> : null}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}
