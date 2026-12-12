'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { ClipboardCheck } from 'lucide-react';
import { APPROVAL_SECTION_LABELS, fetchApprovals } from '@/lib/approvals/client';
import { buildAdminMenuGroups, flattenAdminTabs } from './adminMenu';
import { CommandPaletteDialog, type PaletteItem } from '@/app/components/CommandPalette';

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
  const [approvalCounts, setApprovalCounts] = useState<{ total: number; sections: Array<{ id: string; tab: string; count: number }> } | null>(null);
  const isEn = typeof window !== 'undefined' && window.location.pathname.startsWith('/en');

  const canSeeApprovals = useMemo(
    () => flattenAdminTabs(buildAdminMenuGroups(dict, permissions)).some((it) => it.id === 'approvals' && it.visible),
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
    // Hledá se i v podzáložkách hubů (např. „E-mail fronta“ uvnitř „E-maily & automatizace“).
    const hubLabel = new Map(groups.flatMap((g) => g.items.map((it) => [it.id, it.label] as const)));
    const base: Item[] = flattenAdminTabs(groups)
      .filter((it) => !!it.visible)
      .map((it) => ({
        id: it.id,
        label: it.label,
        groupTitle: it.parentId !== it.id ? `${it.groupTitle} · ${hubLabel.get(it.parentId) || ''}` : it.groupTitle,
        icon: it.icon,
        badge: it.id === 'approvals' ? approvalCounts?.total : undefined,
      }));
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

  const lang = isEn ? 'en' : 'cs';
  const localItems = useMemo<PaletteItem[]>(
    () =>
      allItems.map((it) => ({
        id: it.key || `${it.id}-${it.groupTitle}`,
        type: 'admin' as const,
        title: it.label,
        subtitle: it.groupTitle,
        href: `/${lang}/admin/dashboard#${it.id}`,
        badge: it.badge,
        icon: it.icon,
        onSelect: () => onSelectTab(it.id),
      })),
    [allItems, lang, onSelectTab],
  );

  return (
    <CommandPaletteDialog
      open={open}
      onClose={onClose}
      lang={lang}
      scope="admin"
      localItems={localItems}
      localGroupTitle={dict?.globalSearch?.modules || (isEn ? 'Modules' : 'Moduly')}
    />
  );
}
