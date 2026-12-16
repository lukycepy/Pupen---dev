'use client';

import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { smallButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary } from '@/app/context/DictionaryContext';
import { authFetch } from '@/lib/auth-fetch';
import { EditorCard } from './editor';
import { INVENTORY_KEY, LoanForm, type InventoryData } from './InventoryTab';

/** Vybavení rezervované pro akci (INV-025). Bez oprávnění ke skladu se sekce neukáže. */
export default function EventEquipment({ eventId, startsAt }: { eventId: string; startsAt: string | null }) {
  const t = useDictionary().admin.inventory;
  const [adding, setAdding] = useState(false);
  const query = useQuery({ queryKey: INVENTORY_KEY, queryFn: () => authFetch<InventoryData>('/api/admin/inventory'), retry: false });
  if (!query.data) return null;
  const loans = query.data.loans.filter((l) => l.event_id === eventId && !['rejected', 'cancelled'].includes(l.status));
  return (
    <EditorCard title={t.eventTitle}>
      {loans.map((l) => (
        <p key={l.id} className="text-sm font-medium text-black dark:text-white">
          {t.loanStatuses[l.status]}: {l.items.map((i) => `${i.qty}× ${i.name}`).join(', ')} ({l.borrower_name})
        </p>
      ))}
      {adding ? (
        <LoanForm data={query.data} eventId={eventId} startsAt={startsAt} onDone={() => setAdding(false)} />
      ) : (
        <button type="button" className={smallButtonClass} onClick={() => setAdding(true)}>
          <Plus size={14} aria-hidden="true" />
          {t.newLoan}
        </button>
      )}
    </EditorCard>
  );
}
