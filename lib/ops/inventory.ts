export const INVENTORY_CATEGORIES = ['tech', 'stand', 'promo', 'gastro', 'other'] as const;
export const INVENTORY_STATUSES = ['ok', 'damaged', 'missing', 'retired'] as const;
export const LOAN_STATUSES = ['requested', 'borrowed', 'returned', 'overdue', 'rejected'] as const;

export const INVENTORY_CATEGORY_LABELS: Record<string, { cs: string; en: string }> = {
  tech: { cs: 'Technika', en: 'Tech' },
  stand: { cs: 'Stánek', en: 'Stand' },
  promo: { cs: 'Propagace', en: 'Promo' },
  gastro: { cs: 'Gastro', en: 'Gastro' },
  other: { cs: 'Ostatní', en: 'Other' },
};
export const INVENTORY_STATUS_LABELS: Record<string, { cs: string; en: string }> = {
  ok: { cs: 'V pořádku', en: 'OK' },
  damaged: { cs: 'Poškozeno', en: 'Damaged' },
  missing: { cs: 'Chybí', en: 'Missing' },
  retired: { cs: 'Vyřazeno', en: 'Retired' },
};
export const LOAN_STATUS_LABELS: Record<string, { cs: string; en: string }> = {
  requested: { cs: 'Žádost', en: 'Requested' },
  borrowed: { cs: 'Půjčeno', en: 'Borrowed' },
  returned: { cs: 'Vráceno', en: 'Returned' },
  overdue: { cs: 'Po termínu', en: 'Overdue' },
  rejected: { cs: 'Zamítnuto', en: 'Rejected' },
};

export const ARCHIVE_CATEGORIES = ['minutes', 'annual_report', 'statutes', 'contract', 'template'] as const;
export const ARCHIVE_VISIBILITIES = ['public', 'members', 'board'] as const;
export const ARCHIVE_CATEGORY_LABELS: Record<string, { cs: string; en: string }> = {
  minutes: { cs: 'Zápisy', en: 'Minutes' },
  annual_report: { cs: 'Výroční zprávy', en: 'Annual reports' },
  statutes: { cs: 'Stanovy a směrnice', en: 'Statutes & bylaws' },
  contract: { cs: 'Smlouvy', en: 'Contracts' },
  template: { cs: 'Šablony', en: 'Templates' },
};
export const ARCHIVE_VISIBILITY_LABELS: Record<string, { cs: string; en: string }> = {
  public: { cs: 'Veřejné', en: 'Public' },
  members: { cs: 'Členové', en: 'Members' },
  board: { cs: 'Výbor', en: 'Board' },
};

export const todayIso = () => new Date().toISOString().slice(0, 10);

type LoanLike = { item_id: string; qty: number; status: string; date_from: string; date_to: string };

/** Počet ks, které jsou ve sledovaném období (včetně) půjčené nebo po termínu. */
export function reservedQty(loans: LoanLike[], itemId: string, from: string, to: string, excludeId?: string & {}) {
  return loans
    .filter((l) => l.item_id === itemId && (l.status === 'borrowed' || l.status === 'overdue') && l.date_from <= to && l.date_to >= from && (l as any).id !== excludeId)
    .reduce((s, l) => s + l.qty, 0);
}

/** Aktuálně venku = půjčeno + po termínu. */
export function outQty(loans: LoanLike[], itemId: string) {
  return loans.filter((l) => l.item_id === itemId && (l.status === 'borrowed' || l.status === 'overdue')).reduce((s, l) => s + l.qty, 0);
}
