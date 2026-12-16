'use client';

import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { authFetch } from '@/lib/auth-fetch';
import { fmt } from '@/lib/format';
import { EditorCard } from './editor';

/** Rozpočet akce přímo v detailu (EVT-026); bez oprávnění k financím se nezobrazí. */
export default function EventBudget({ eventId }: { eventId: string }) {
  const t = useDictionary().extrasPage.budget;
  const lang = useLang();
  const query = useQuery({ queryKey: ['admin', 'events', eventId, 'budget'], queryFn: () => authFetch<{ planned: number; income: number; expense: number }>(`/api/admin/events/${eventId}/budget`), retry: false });
  if (!query.data) return null;
  const money = (n: number) => `${n.toLocaleString(lang === 'en' ? 'en-GB' : 'cs-CZ')} Kč`;
  const d = query.data;
  return (
    <EditorCard title={t.title} hint={t.hint}>
      <p className="text-sm font-bold text-black dark:text-white">{fmt(t.row, { planned: money(d.planned), income: money(d.income), expense: money(d.expense), balance: money(d.income - d.expense) })}</p>
    </EditorCard>
  );
}
