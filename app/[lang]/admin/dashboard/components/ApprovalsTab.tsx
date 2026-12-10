'use client';

import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, CheckCircle2, FileText, Flag, MessageSquare, RefreshCcw, RotateCw, UserPlus } from 'lucide-react';
import { APPROVALS_QUERY_KEY, APPROVAL_SECTION_LABELS, fetchApprovals, type ApprovalSectionClient } from '@/lib/approvals/client';
import AdminModuleHeader from './ui/AdminModuleHeader';
import AdminPanel from './ui/AdminPanel';
import { SkeletonTabContent } from '../../../components/Skeleton';

type ApprovalSection = ApprovalSectionClient;

const ICONS: Record<ApprovalSection['id'], any> = {
  applications: UserPlus,
  refunds: RefreshCcw,
  blog: FileText,
  comments: MessageSquare,
  reports: Flag,
};

export default function ApprovalsTab({ dict, onGoToTab }: { dict: any; onGoToTab: (tab: string) => void }) {
  const t = dict?.adminApprovals && typeof dict.adminApprovals === 'object' ? dict.adminApprovals : {};
  const lang = typeof window !== 'undefined' && window.location.pathname.startsWith('/en') ? 'en' : 'cs';

  const q = useQuery({
    queryKey: APPROVALS_QUERY_KEY,
    queryFn: () => fetchApprovals(false),
    refetchInterval: 60_000,
  });

  const sectionLabel = (id: ApprovalSection['id']) => String(t?.sections?.[id] || APPROVAL_SECTION_LABELS[id]?.[lang] || id);

  if (q.isLoading) return <SkeletonTabContent />;

  const sections = q.data?.sections || [];
  const total = q.data?.total || 0;

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <AdminModuleHeader
        title={t.title || dict?.admin?.tabApprovals || 'Ke schválení'}
        description={t.description || 'Vše, co čeká na vyřízení, na jednom místě – podle vašich oprávnění.'}
        actions={
          <div className="flex items-center gap-3">
            <span
              className={`px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest border ${
                total ? 'bg-amber-50 text-amber-700 border-amber-200' : 'bg-green-50 text-green-700 border-green-200'
              }`}
            >
              {String(t.totalLabel || 'Čeká celkem: {count}').replace('{count}', String(total))}
            </span>
            <button
              type="button"
              onClick={() => q.refetch()}
              disabled={q.isFetching}
              className="px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest border bg-white text-stone-700 border-stone-200 hover:bg-stone-50 transition flex items-center gap-2 disabled:opacity-50"
            >
              <RotateCw size={12} className={q.isFetching ? 'animate-spin' : ''} /> {t.refresh || 'Obnovit'}
            </button>
          </div>
        }
      />

      {q.error ? (
        <AdminPanel className="p-6 text-sm font-bold text-red-700">{(q.error as Error).message}</AdminPanel>
      ) : null}

      {!sections.length && !q.error ? (
        <AdminPanel className="p-10 text-center text-stone-400 font-bold text-sm">
          {t.noAccess || 'Nemáte oprávnění k žádnému modulu se schvalováním.'}
        </AdminPanel>
      ) : null}

      {sections.length && total === 0 ? (
        <AdminPanel className="p-10 flex flex-col items-center gap-3 text-center">
          <CheckCircle2 size={36} className="text-green-600" />
          <div className="font-black text-stone-900">{t.allDone || 'Hotovo! Nic nečeká na schválení.'}</div>
        </AdminPanel>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-2">
        {sections.map((s) => {
          const Icon = ICONS[s.id] || FileText;
          return (
            <AdminPanel key={s.id} className="p-6 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="h-10 w-10 shrink-0 rounded-2xl bg-green-50 border border-green-200 flex items-center justify-center text-green-700">
                    <Icon size={18} />
                  </div>
                  <div className="font-black text-stone-900 truncate">{sectionLabel(s.id)}</div>
                  <span
                    className={`px-2.5 py-1 rounded-full text-[10px] font-black ${
                      s.count ? 'bg-amber-500 text-white' : 'bg-stone-100 text-stone-500'
                    }`}
                  >
                    {s.count}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => onGoToTab(s.tab)}
                  className="shrink-0 px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest bg-stone-900 text-white hover:bg-green-600 transition flex items-center gap-2"
                >
                  {t.resolve || 'Vyřídit'} <ArrowRight size={12} />
                </button>
              </div>

              {s.error ? <div className="text-xs font-bold text-red-600">{s.error}</div> : null}

              {s.items.length ? (
                <ul className="divide-y divide-stone-100">
                  {s.items.map((it) => (
                    <li key={it.id}>
                      <button
                        type="button"
                        onClick={() => onGoToTab(s.tab)}
                        className="w-full text-left py-3 px-1 hover:bg-stone-50 rounded-xl transition"
                      >
                        <div className="font-bold text-stone-800 truncate">{it.title || '—'}</div>
                        <div className="text-[11px] font-medium text-stone-400 truncate">
                          {it.createdAt ? new Date(it.createdAt).toLocaleString(lang === 'en' ? 'en-GB' : 'cs-CZ') : ''}
                          {it.subtitle ? ` • ${it.subtitle}` : ''}
                        </div>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : !s.error ? (
                <div className="text-xs font-bold text-stone-400">{t.empty || 'Nic nečeká.'}</div>
              ) : null}

              {s.count > s.items.length && s.items.length ? (
                <div className="text-[10px] font-black uppercase tracking-widest text-stone-400">
                  {String(t.more || '+ {count} dalších').replace('{count}', String(s.count - s.items.length))}
                </div>
              ) : null}
            </AdminPanel>
          );
        })}
      </div>
    </div>
  );
}
