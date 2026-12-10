'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BadgeCheck, CreditCard, Loader2 } from 'lucide-react';
import { useDictionary } from '@/app/context/DictionaryContext';
import { useToast } from '@/app/context/ToastContext';
import PaymentQrCard from '@/app/components/payments/PaymentQrCard';
import { authJson } from '@/lib/http/auth-fetch';

type FeeState = {
  feeAmount: number;
  feeMonths: number;
  paymentConfigured: boolean;
  profile: { member_expires_at?: string | null; member_since?: string | null; member_no?: string | null } | null;
  pending: { id: string; vs: string; amount: number; months: number; created_at: string } | null;
  payments: Array<{ id: string; paid_at: string; amount: number; currency: string; period_end: string | null; provider: string }>;
};

export default function MembershipFeeTab({ lang }: { lang: string }) {
  const dict = useDictionary();
  const t = dict.memberFees;
  const { showToast } = useToast();
  const qc = useQueryClient();
  const [creating, setCreating] = useState(false);
  const locale = lang === 'en' ? 'en-US' : 'cs-CZ';

  const q = useQuery({
    queryKey: ['member_membership_fee'],
    queryFn: () => authJson<FeeState>('/api/member/membership-fee'),
  });

  const createRequest = async () => {
    setCreating(true);
    try {
      await authJson('/api/member/membership-fee', { method: 'POST', json: {} });
      await qc.invalidateQueries({ queryKey: ['member_membership_fee'] });
    } catch (e) {
      const code = e instanceof Error ? e.message : '';
      showToast(code === 'FEE_NOT_CONFIGURED' ? t.feeNotConfigured : code === 'PAYMENT_NOT_CONFIGURED' ? t.paymentNotConfigured : code || dict.common.errorGeneric, 'error');
    } finally {
      setCreating(false);
    }
  };

  const data = q.data;
  const expires = data?.profile?.member_expires_at ? new Date(data.profile.member_expires_at) : null;
  const active = !!expires && expires.getTime() > Date.now();
  const money = (v: number) => new Intl.NumberFormat(locale, { style: 'currency', currency: 'CZK', maximumFractionDigits: 2 }).format(v || 0);

  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      <div className="bg-white dark:bg-stone-950 p-8 rounded-[3rem] border border-stone-100 dark:border-stone-800 shadow-sm">
        <h2 className="text-2xl font-black text-stone-900 dark:text-stone-100 tracking-tight flex items-center gap-3">
          <CreditCard className="text-green-600" />
          {t.title}
        </h2>
        <p className="text-stone-500 font-medium mt-2">{t.subtitle}</p>

        {q.isLoading ? (
          <div className="py-10 flex justify-center"><Loader2 className="animate-spin text-stone-300" /></div>
        ) : q.error ? (
          <div className="mt-6 text-sm font-bold text-red-600">{(q.error as Error).message}</div>
        ) : data ? (
          <div className="mt-6 grid md:grid-cols-2 gap-4">
            <div className="rounded-2xl border border-stone-100 dark:border-stone-800 bg-stone-50 dark:bg-stone-900 p-5">
              <div className="text-[10px] font-black uppercase tracking-widest text-stone-400">{t.status}</div>
              <div className={`mt-1 text-lg font-black flex items-center gap-2 ${active ? 'text-green-700' : 'text-amber-700'}`}>
                {active ? <BadgeCheck size={18} /> : null}
                {active ? t.statusActive : t.statusInactive}
              </div>
              <div className="mt-2 text-sm font-bold text-stone-600 dark:text-stone-300">
                {expires ? `${t.validUntil}: ${expires.toLocaleDateString(locale)}` : t.noExpiry}
              </div>
            </div>
            <div className="rounded-2xl border border-stone-100 dark:border-stone-800 bg-stone-50 dark:bg-stone-900 p-5">
              <div className="text-[10px] font-black uppercase tracking-widest text-stone-400">{t.fee}</div>
              <div className="mt-1 text-lg font-black text-stone-900 dark:text-stone-100">
                {data.feeAmount > 0 ? `${money(data.feeAmount)} / ${data.feeMonths} ${t.months}` : t.feeNotConfigured}
              </div>
              {data.feeAmount > 0 && !data.pending ? (
                <button
                  type="button"
                  onClick={createRequest}
                  disabled={creating || !data.paymentConfigured}
                  className="mt-3 inline-flex items-center gap-2 rounded-xl px-4 py-3 text-[10px] font-black uppercase tracking-widest bg-green-600 text-white hover:bg-green-700 transition disabled:opacity-50"
                >
                  {creating ? <Loader2 size={14} className="animate-spin" /> : <CreditCard size={14} />}
                  {t.renew}
                </button>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>

      {data?.pending ? (
        <div className="bg-white dark:bg-stone-950 p-6 rounded-[2rem] border border-stone-100 dark:border-stone-800 shadow-sm space-y-3">
          <div className="font-black text-stone-900 dark:text-stone-100">{t.pendingTitle}</div>
          <p className="text-sm text-stone-500 font-medium">{t.pendingHint}</p>
          <PaymentQrCard
            lang={lang}
            amount={Number(data.pending.amount)}
            vs={data.pending.vs}
            message={t.qrMessage}
            title={t.qrTitle}
          />
        </div>
      ) : null}

      {data?.payments?.length ? (
        <div className="bg-white dark:bg-stone-950 p-6 rounded-[2rem] border border-stone-100 dark:border-stone-800 shadow-sm">
          <div className="font-black text-stone-900 dark:text-stone-100 mb-3">{t.history}</div>
          <div className="divide-y divide-stone-100 dark:divide-stone-800">
            {data.payments.map((p) => (
              <div key={p.id} className="py-3 flex items-center justify-between gap-3 text-sm">
                <div className="font-bold text-stone-700 dark:text-stone-200">{new Date(p.paid_at).toLocaleDateString(locale)}</div>
                <div className="text-stone-500 font-medium">{p.period_end ? `${t.validUntil}: ${new Date(p.period_end).toLocaleDateString(locale)}` : ''}</div>
                <div className="font-black text-stone-900 dark:text-stone-100">{money(Number(p.amount))}</div>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
