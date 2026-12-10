'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Search, Command, ClipboardCheck } from 'lucide-react';
import { APPROVAL_SECTION_LABELS, fetchApprovals } from '@/lib/approvals/client';
import { buildAdminMenuGroups } from './adminMenu';
import Dialog from '@/app/components/ui/Dialog';

type Item = {
  id: string;
  label: string;
  groupTitle: string;
  icon: any;
  /** Počet čekajících položek (schvalovací fronta). */
  badge?: number;
  key?: string;
};

export default function AdminCommandPalette({
  open,
  onClose,
  onSelectTab,
  dict,
  permissions,
}: {
  open: boolean;
  onClose: () => void;
  onSelectTab: (tabId: string) => void;
  dict: any;
  permissions: any;
}) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [approvalCounts, setApprovalCounts] = useState<{ total: number; sections: Array<{ id: string; tab: string; count: number }> } | null>(null);
  const isEn = typeof window !== 'undefined' && window.location.pathname.startsWith('/en');

  const canSeeApprovals = useMemo(
    () => buildAdminMenuGroups(dict, permissions).some((g) => g.items.some((it) => it.id === 'approvals' && it.visible)),
    [dict, permissions],
  );

  // Při otevření palety načteme počty čekajících položek (bez detailů).
  useEffect(() => {
    if (!open || !canSeeApprovals) return;
    let cancelled = false;
    fetchApprovals(true)
      .then((r) => {
        if (!cancelled) setApprovalCounts({ total: r.total, sections: r.sections.map((x) => ({ id: x.id, tab: x.tab, count: x.count })) });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [open, canSeeApprovals]);

  const allItems = useMemo<Item[]>(() => {
    const groups = buildAdminMenuGroups(dict, permissions);
    const base: Item[] = groups.flatMap((g) =>
      g.items
        .filter((it) => !!it.visible)
        .map((it) => ({
          id: it.id,
          label: it.label,
          groupTitle: g.title,
          icon: it.icon,
          badge: it.id === 'approvals' ? approvalCounts?.total : undefined,
        }))
    );
    // Schvalovací fronta nahoře + přímé prokliky na zdroje s čekajícími položkami.
    const approvals = base.filter((it) => it.id === 'approvals');
    const rest = base.filter((it) => it.id !== 'approvals');
    const approvalsTitle = dict?.admin?.tabApprovals || (isEn ? 'Approvals' : 'Ke schválení');
    const quick: Item[] = (approvalCounts?.sections || [])
      .filter((x) => x.count > 0)
      .map((x) => ({
        id: x.tab,
        key: `approval-${x.id}`,
        label: `${isEn ? 'Resolve' : 'Vyřídit'}: ${(APPROVAL_SECTION_LABELS as Record<string, { cs: string; en: string }>)[x.id]?.[isEn ? 'en' : 'cs'] || x.id}`,
        groupTitle: approvalsTitle,
        icon: ClipboardCheck,
        badge: x.count,
      }));
    return [...approvals, ...quick, ...rest];
  }, [approvalCounts, dict, isEn, permissions]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allItems;
    return allItems.filter(
      (it) => it.label?.toLowerCase().includes(q) || it.groupTitle?.toLowerCase().includes(q)
    );
  }, [allItems, query]);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActiveIndex(0);
    window.setTimeout(() => inputRef.current?.focus(), 0);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((i) => Math.min(filtered.length - 1, i + 1));
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((i) => Math.max(0, i - 1));
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        const item = filtered[activeIndex];
        if (!item) return;
        onSelectTab(item.id);
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeIndex, filtered, onClose, onSelectTab, open]);

  if (!open) return null;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      overlayClassName="fixed inset-0 z-[10001] flex items-start justify-center p-4 sm:p-8 bg-black/50 dark:bg-black/70"
      panelClassName="relative w-full max-w-2xl bg-white dark:bg-black rounded-[2rem] border-2 border-black dark:border-white overflow-hidden animate-in fade-in zoom-in-95 duration-200"
    >
          <div className="p-5 border-b-2 border-black dark:border-white flex items-center gap-3">
            <div className="w-10 h-10 bg-green-50 dark:bg-green-950 rounded-2xl border-2 border-green-600 dark:border-green-500 flex items-center justify-center text-green-600 dark:text-green-500">
              <Command size={18} />
            </div>
            <div className="flex-grow relative">
              <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-stone-400 dark:text-stone-500" size={18} />
              <input
                ref={inputRef}
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setActiveIndex(0);
                }}
                placeholder="Hledat modul…"
                className="w-full bg-white dark:bg-black border-2 border-black dark:border-white rounded-2xl pl-12 pr-4 py-4 font-bold text-black dark:text-white placeholder:text-stone-400 dark:placeholder:text-stone-500 focus:ring-2 focus:ring-green-500 transition outline-none"
              />
            </div>
            <div className="text-[10px] font-black uppercase tracking-widest text-stone-400 dark:text-stone-500 hidden sm:block">Esc</div>
          </div>

          <div className="max-h-[60vh] overflow-y-auto p-3">
            {filtered.length === 0 ? (
              <div className="p-10 text-center text-stone-400 dark:text-stone-500 font-bold uppercase tracking-widest text-xs">Nic nenalezeno</div>
            ) : (
              <div className="space-y-1">
                {filtered.map((it, idx) => (
                  <button
                    key={it.key || `${it.id}-${it.groupTitle}`}
                    type="button"
                    onClick={() => {
                      onSelectTab(it.id);
                      onClose();
                    }}
                    className={`w-full flex items-center gap-4 p-4 rounded-2xl text-left transition ${
                      idx === activeIndex
                        ? 'bg-green-50 dark:bg-green-950 border-2 border-green-600 dark:border-green-500'
                        : 'bg-white dark:bg-black border-2 border-transparent hover:border-black dark:hover:border-white hover:bg-green-50/50 dark:hover:bg-green-950/50'
                    }`}
                  >
                    <div className="w-10 h-10 rounded-2xl bg-white dark:bg-black border-2 border-black dark:border-white flex items-center justify-center text-green-600 dark:text-green-500 shrink-0">
                      <it.icon size={18} />
                    </div>
                    <div className="min-w-0 flex-grow">
                      <div className="font-black text-black dark:text-white">{it.label}</div>
                      <div className="text-[10px] font-black uppercase tracking-widest text-stone-400 dark:text-stone-500 truncate">{it.groupTitle}</div>
                    </div>
                    {typeof it.badge === 'number' ? (
                      <span
                        className={`shrink-0 px-2.5 py-1 rounded-full text-[10px] font-black ${
                          it.badge > 0 ? 'bg-amber-500 text-white' : 'bg-stone-100 text-stone-500 dark:bg-stone-900 dark:text-stone-400'
                        }`}
                      >
                        {it.badge}
                      </span>
                    ) : null}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="p-4 border-t-2 border-black dark:border-white text-[10px] font-black uppercase tracking-widest text-stone-400 dark:text-stone-500 flex items-center justify-between">
            <span>↑↓ výběr, Enter otevřít</span>
            <span>{dict?.admin?.tabAnalytics ? 'Ctrl+K / ⌘K' : 'Ctrl+K'}</span>
          </div>
    </Dialog>
  );
}
