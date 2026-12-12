'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { QrCode, Download } from 'lucide-react';
import CopyButton from '@/app/components/CopyButton';
import Image from 'next/image';
import { useDictionary } from '@/app/context/DictionaryContext';
import { useToast } from '@/app/context/ToastContext';
import { authDownload, authJson } from '@/lib/http/auth-fetch';

export default function MemberCard({
  lang,
  user,
  profile,
}: {
  lang: string;
  user: any;
  profile: any;
}) {
  const dict = useDictionary();
  const locale = lang === 'en' ? 'en' : 'cs';
  const dateLocale = ({ cs: 'cs-CZ', en: 'en-US' } as const)[locale];
  const t = dict.memberComponents.memberCard;
  const tw = dict.wallet;
  const { showToast } = useToast();
  // Tlačítka Wallet jen se zapnutým modulem `wallet` a nakonfigurovanými klíči (jinak se nezobrazí).
  const [walletAvail, setWalletAvail] = useState<{ apple: boolean; google: boolean }>({ apple: false, google: false });
  useEffect(() => {
    if (!profile?.is_member) return;
    authJson<{ apple?: boolean; google?: boolean }>('/api/wallet/status', { cache: 'no-store' })
      .then((j) => setWalletAvail({ apple: j?.apple === true, google: j?.google === true }))
      .catch(() => {});
  }, [profile?.is_member]);
  const addApple = () => authDownload(`/api/member/card/wallet?provider=apple&lang=${locale}`, 'pupen-clenska-karta.pkpass').catch(() => showToast(tw.error, 'error'));
  const addGoogle = async () => {
    try {
      const r = await authJson<{ url: string }>(`/api/member/card/wallet?provider=google&format=json&lang=${locale}`);
      window.open(r.url, '_blank', 'noopener,noreferrer');
    } catch {
      showToast(tw.error, 'error');
    }
  };
  const payload = useMemo(() => {
    const name = [profile?.first_name, profile?.last_name].filter(Boolean).join(' ').trim();
    return JSON.stringify({
      v: 1,
      type: 'member',
      id: user?.id,
      email: user?.email,
      name: name || null,
      memberNo: profile?.member_no ?? null,
      memberExpiresAt: profile?.member_expires_at ?? null,
    });
  }, [profile?.first_name, profile?.last_name, profile?.member_no, profile?.member_expires_at, user?.email, user?.id]);

  const [qrUrl, setQrUrl] = useState('');

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const { default: QRCode } = await import('qrcode');
        const u = await QRCode.toDataURL(payload, { margin: 1, width: 640 });
        if (mounted) setQrUrl(u);
      } catch {
        if (mounted) setQrUrl('');
      }
    })();
    return () => {
      mounted = false;
    };
  }, [payload]);

  const downloadQr = () => {
    if (!qrUrl) return;
    const a = document.createElement('a');
    a.href = qrUrl;
    a.download = `pupen-member-${user?.id || 'card'}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  return (
    <div className="bg-white p-8 rounded-[3rem] border border-stone-100 shadow-sm">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 mb-8">
        <div>
          <h2 className="text-2xl font-black text-stone-900 tracking-tight flex items-center gap-3">
            <QrCode className="text-green-600" /> {t.title}
          </h2>
          <p className="text-stone-500 font-medium mt-2">{t.subtitle}</p>
        </div>
        <div className="flex items-center gap-3">
          <CopyButton value={user?.id || ''} idleLabel={t.copyId} className="border-stone-200 bg-white text-stone-700 hover:bg-stone-50" />
          <button
            type="button"
            onClick={downloadQr}
            disabled={!qrUrl}
            className="inline-flex items-center gap-2 rounded-xl px-4 py-3 text-[10px] font-black uppercase tracking-widest border border-stone-200 bg-white text-stone-700 hover:bg-stone-50 transition disabled:opacity-50"
          >
            <Download size={16} />
            {t.download}
          </button>
        </div>
      </div>

      <div className="grid lg:grid-cols-12 gap-8 items-start">
        <div className="lg:col-span-5">
          <div className="bg-stone-50 border border-stone-100 rounded-[2.5rem] p-8 flex items-center justify-center shadow-inner">
            {qrUrl ? (
              <Image
                src={qrUrl}
                alt="Member QR"
                width={256}
                height={256}
                unoptimized
                className="w-64 h-64 rounded-2xl bg-white p-4 border border-stone-100 shadow-sm"
              />
            ) : (
              <div className="w-64 h-64 rounded-2xl bg-white border border-stone-100 flex items-center justify-center text-stone-300 font-black uppercase tracking-widest text-xs">
                QR
              </div>
            )}
          </div>
        </div>
        <div className="lg:col-span-7 space-y-4">
          <div className="bg-stone-50 border border-stone-100 rounded-[2.5rem] p-8">
            <div className="text-[10px] font-black uppercase tracking-widest text-stone-400 mb-2">
              {t.member}
            </div>
            <div className="text-2xl font-black text-stone-900">
              {[profile?.first_name, profile?.last_name].filter(Boolean).join(' ') || user?.email}
            </div>
            <div className="mt-4 grid sm:grid-cols-2 gap-4">
              {profile?.member_no ? (
                <div className="bg-white border border-stone-100 rounded-2xl p-4 sm:col-span-2">
                  <div className="text-[10px] font-black uppercase tracking-widest text-stone-400 mb-1">
                    {t.memberNumber}
                  </div>
                  <div className="text-sm font-bold text-stone-700 truncate">{String(profile.member_no)}</div>
                </div>
              ) : null}
              {profile?.member_expires_at ? (
                <div className="bg-white border border-stone-100 rounded-2xl p-4 sm:col-span-2">
                  <div className="text-[10px] font-black uppercase tracking-widest text-stone-400 mb-1">
                    {t.validUntil}
                  </div>
                  <div className="text-sm font-bold text-stone-700 truncate">
                    {new Date(String(profile.member_expires_at)).toLocaleDateString(dateLocale)}
                  </div>
                </div>
              ) : null}
              <div className="bg-white border border-stone-100 rounded-2xl p-4">
                <div className="text-[10px] font-black uppercase tracking-widest text-stone-400 mb-1">Email</div>
                <div className="text-sm font-bold text-stone-700 truncate">{user?.email}</div>
              </div>
              <div className="bg-white border border-stone-100 rounded-2xl p-4">
                <div className="text-[10px] font-black uppercase tracking-widest text-stone-400 mb-1">ID</div>
                <div className="text-sm font-bold text-stone-700 truncate">{user?.id}</div>
              </div>
            </div>
            <div className="mt-4 text-[10px] font-bold text-stone-400 uppercase tracking-widest">
              {t.qrNote}
            </div>
            {walletAvail.apple || walletAvail.google ? (
              <div className="mt-4 grid gap-2 sm:grid-cols-2">
                {walletAvail.apple ? (
                  <button type="button" onClick={addApple} className="inline-flex items-center justify-center rounded-xl px-4 py-3 text-xs font-black bg-black text-white hover:bg-stone-800 transition dark:ring-1 dark:ring-stone-600">
                    {tw.addApple}
                  </button>
                ) : null}
                {walletAvail.google ? (
                  <button type="button" onClick={addGoogle} className="inline-flex items-center justify-center rounded-xl px-4 py-3 text-xs font-black bg-stone-800 text-white hover:bg-stone-700 transition dark:ring-1 dark:ring-stone-600">
                    {tw.addGoogle}
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
