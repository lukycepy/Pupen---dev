'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { supabase } from '@/lib/supabase';
import { ShieldCheck, Save, Loader2, Landmark, Mail, Key, Globe, CreditCard, Hash, HeartHandshake, Inbox } from 'lucide-react';
import { resolveIban, formatIban } from '@/lib/payments/spd';
import { useToast } from '@/app/context/ToastContext';
import { SkeletonTabContent } from '@/app/[lang]/components/Skeleton';
import AdminModuleHeader from './ui/AdminModuleHeader';
import AdminPanel from './ui/AdminPanel';

export default function PaymentSettingsTab({ dict }: { dict: any }) {
  const { showToast } = useToast();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [settings, setSettings] = useState<Record<string, any>>({
    bank_account: '',
    integration_type: 'mail', // 'fio' | 'mail' | 'vs'
    fio_api_token: '',
    notification_email: '',
    iban: '',
    bic: '',
    recipient_name: 'Studentský spolek Pupen, z.s.',
    donation_presets: [100, 200, 500, 1000],
    donation_vs: '',
    donation_message: 'Dar spolku Pupen',
    membership_fee_amount: 0,
    membership_fee_months: 12,
    bank_imap_enabled: false,
    bank_imap_folder: 'INBOX',
    bank_imap_senders: ['automat@fio.cz'],
    bank_imap_lookback_days: 14,
    bank_imap_mark_seen: false,
  });
  const [presetsText, setPresetsText] = useState('100, 200, 500, 1000');
  const [sendersText, setSendersText] = useState('automat@fio.cz');
  const [hasFioToken, setHasFioToken] = useState(false);
  const [clearFioToken, setClearFioToken] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  // Texty z `adminPaymentsWave4`; Proxy vrací název klíče, kdyby klíč ve slovníku chyběl (žádný pád renderu).
  const w: Record<string, string> = useMemo(() => {
    const src = (dict?.adminPaymentsWave4 || {}) as Record<string, string>;
    return new Proxy(src, { get: (o, k: string) => (typeof o[k] === 'string' ? o[k] : k) });
  }, [dict]);

  const applyServer = useCallback((data: Record<string, any> | null | undefined) => {
    if (!data || typeof data !== 'object') return;
    setSettings((prev) => ({ ...prev, ...Object.fromEntries(Object.entries(data).filter(([k, v]) => v !== null && k !== 'has_fio_token')), fio_api_token: '' }));
    setHasFioToken(!!data.has_fio_token);
    setClearFioToken(false);
    if (Array.isArray(data.donation_presets)) setPresetsText(data.donation_presets.join(', '));
    if (Array.isArray(data.bank_imap_senders)) setSendersText(data.bank_imap_senders.join(', '));
  }, []);

  const authHeaders = async (): Promise<Record<string, string>> => {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    return token ? { Authorization: `Bearer ${token}` } : {};
  };

  const fetchSettings = useCallback(async () => {
    setLoading(true);
    setLoadFailed(false);
    try {
      const res = await fetch('/api/admin/payment-settings', { headers: await authHeaders(), cache: 'no-store' });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) throw new Error(json?.error || `HTTP ${res.status}`);
      applyServer(json.settings);
    } catch {
      setLoadFailed(true);
    } finally {
      setLoading(false);
    }
  }, [applyServer]);

  useEffect(() => {
    void fetchSettings();
  }, [fetchSettings]);

  const errorText: Record<string, string> = {
    INVALID_IBAN: w.invalidIban,
    INVALID_ACCOUNT: w.invalidAccount,
    INVALID_VS: w.invalidVs,
    INVALID_EMAIL: w.invalidEmail,
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const ibanInput = String(settings.iban || '').trim();
      if (ibanInput && !resolveIban(ibanInput)) throw new Error(w.invalidIban);
      if (!ibanInput && settings.bank_account && !resolveIban(settings.bank_account)) throw new Error(w.invalidAccount);
      const presets = presetsText
        .split(/[,;\s]+/)
        .map((v) => Number(v.replace(',', '.')))
        .filter((v) => Number.isFinite(v) && v > 0)
        .slice(0, 8);
      const senders = sendersText
        .split(/[,;\s]+/)
        .map((v) => v.trim().toLowerCase())
        .filter(Boolean)
        .slice(0, 20);
      const donationVs = String(settings.donation_vs || '').replace(/\D/g, '');
      if (donationVs.length > 10) throw new Error(w.invalidVs);
      const res = await fetch('/api/admin/payment-settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...(await authHeaders()) },
        body: JSON.stringify({
          ...settings,
          donation_presets: presets,
          donation_vs: donationVs,
          bank_imap_senders: senders,
          clear_fio_token: clearFioToken,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) throw new Error(errorText[json?.error] || json?.error || `HTTP ${res.status}`);
      applyServer(json.settings);
      setLoadFailed(false);
      showToast(dict.admin.paymentSettings?.saveSuccess || 'Nastavení plateb uloženo', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Error', 'error');
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <SkeletonTabContent />;

  const t = dict?.admin?.paymentSettings;

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <AdminModuleHeader
        title={t?.title || 'Platební nastavení'}
        description={t?.subtitle || 'Správa bankovního účtu a automatizace plateb'}
        actions={
          <div className="flex items-center gap-2 px-4 py-2 bg-stone-50 rounded-xl border border-stone-100">
            <ShieldCheck size={16} className="text-green-600" />
            <span className="text-[10px] font-black uppercase tracking-widest text-stone-500">{t?.superAdminAccess || 'SuperAdmin přístup'}</span>
          </div>
        }
      />

      {loadFailed ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-5 py-4 text-sm font-bold text-amber-800">
          <span>{w.loadError}</span>
          <button type="button" onClick={() => void fetchSettings()} className="rounded-xl bg-white px-4 py-2 text-xs font-black uppercase tracking-widest text-amber-800 border border-amber-200 hover:bg-amber-100">
            {w.retry}
          </button>
        </div>
      ) : null}

      <form onSubmit={handleSave} className="space-y-6">
        {/* BANK ACCOUNT */}
        <AdminPanel className="p-8 space-y-6">
          <h3 className="text-lg font-bold flex items-center gap-2 text-stone-900">
            <Landmark className="text-green-600" size={20} />
            {t?.bankAccountTitle || 'Bankovní účet spolku'}
          </h3>
          <div className="max-w-md">
            <label className="text-[10px] font-black uppercase tracking-widest text-stone-400 px-1">{t?.bankAccountLabel || 'Číslo účtu (včetně kódu banky)'}</label>
            <div className="relative mt-1">
              <CreditCard className="absolute left-4 top-1/2 -translate-y-1/2 text-stone-400" size={18} />
              <input 
                type="text" 
                value={settings.bank_account || ''}
                onChange={e => setSettings({...settings, bank_account: e.target.value})}
                placeholder={t?.bankAccountPlaceholder || "Např. 123456789/2010"}
                className="w-full bg-stone-50 border-none pl-12 pr-4 py-4 rounded-2xl font-bold text-stone-700 focus:ring-2 focus:ring-green-500 transition shadow-inner"
              />
            </div>
            <p className="text-[10px] text-stone-400 mt-2 px-1">{t?.bankAccountHelp || 'Tento účet se bude zobrazovat členům v přihlášce a na výzvách k platbě.'}</p>
          </div>
          <div className="grid md:grid-cols-3 gap-4">
            <Field label={w.iban} help={settings.iban ? (resolveIban(settings.iban) ? formatIban(resolveIban(settings.iban) as string) : w.invalidIban) : (resolveIban(settings.bank_account || '') ? `${w.ibanDerived}: ${formatIban(resolveIban(settings.bank_account) as string)}` : w.ibanHelp)}>
              <input value={settings.iban || ''} onChange={(e) => setSettings({ ...settings, iban: e.target.value })} placeholder="CZ65 0800 0000 1920 0014 5399" className={inputCls} />
            </Field>
            <Field label={w.bic}>
              <input value={settings.bic || ''} onChange={(e) => setSettings({ ...settings, bic: e.target.value })} placeholder="FIOBCZPPXXX" className={inputCls} />
            </Field>
            <Field label={w.recipientName}>
              <input value={settings.recipient_name || ''} maxLength={35} onChange={(e) => setSettings({ ...settings, recipient_name: e.target.value })} className={inputCls} />
            </Field>
          </div>
        </AdminPanel>

        {/* MEMBERSHIP FEES + DONATIONS */}
        <AdminPanel className="p-8 space-y-6">
          <h3 className="text-lg font-bold flex items-center gap-2 text-stone-900">
            <HeartHandshake className="text-green-600" size={20} />
            {w.feesTitle}
          </h3>
          <div className="grid md:grid-cols-2 gap-4">
            <Field label={w.feeAmount} help={w.feeAmountHelp}>
              <input type="number" min={0} step="1" value={settings.membership_fee_amount ?? 0} onChange={(e) => setSettings({ ...settings, membership_fee_amount: e.target.value })} className={inputCls} />
            </Field>
            <Field label={w.feeMonths}>
              <input type="number" min={1} max={60} value={settings.membership_fee_months ?? 12} onChange={(e) => setSettings({ ...settings, membership_fee_months: e.target.value })} className={inputCls} />
            </Field>
            <Field label={w.donationPresets} help={w.donationPresetsHelp}>
              <input value={presetsText} onChange={(e) => setPresetsText(e.target.value)} className={inputCls} />
            </Field>
            <Field label={w.donationVs}>
              <input value={settings.donation_vs || ''} inputMode="numeric" onChange={(e) => setSettings({ ...settings, donation_vs: e.target.value })} className={inputCls} />
            </Field>
            <Field label={w.donationMessage}>
              <input value={settings.donation_message || ''} maxLength={40} onChange={(e) => setSettings({ ...settings, donation_message: e.target.value })} className={inputCls} />
            </Field>
          </div>
        </AdminPanel>

        {/* IMAP BANK NOTIFICATIONS */}
        <AdminPanel className="p-8 space-y-6">
          <h3 className="text-lg font-bold flex items-center gap-2 text-stone-900">
            <Inbox className="text-green-600" size={20} />
            {w.imapTitle}
          </h3>
          <p className="text-xs text-stone-500 font-medium">{w.imapHelp}</p>
          <label className="flex items-center gap-3 text-sm font-bold text-stone-700">
            <input type="checkbox" checked={!!settings.bank_imap_enabled} onChange={(e) => setSettings({ ...settings, bank_imap_enabled: e.target.checked })} />
            {w.imapEnabled}
          </label>
          <div className="grid md:grid-cols-2 gap-4">
            <Field label={w.imapFolder}>
              <input value={settings.bank_imap_folder || 'INBOX'} onChange={(e) => setSettings({ ...settings, bank_imap_folder: e.target.value })} className={inputCls} />
            </Field>
            <Field label={w.imapLookback}>
              <input type="number" min={1} max={90} value={settings.bank_imap_lookback_days ?? 14} onChange={(e) => setSettings({ ...settings, bank_imap_lookback_days: e.target.value })} className={inputCls} />
            </Field>
            <Field label={w.imapSenders} help={w.imapSendersHelp}>
              <input value={sendersText} onChange={(e) => setSendersText(e.target.value)} className={inputCls} />
            </Field>
            <label className="flex items-center gap-3 text-sm font-bold text-stone-700 self-end pb-4">
              <input type="checkbox" checked={!!settings.bank_imap_mark_seen} onChange={(e) => setSettings({ ...settings, bank_imap_mark_seen: e.target.checked })} />
              {w.imapMarkSeen}
            </label>
          </div>
        </AdminPanel>

        {/* INTEGRATION TYPE */}
        <AdminPanel className="p-8 space-y-6">
          <h3 className="text-lg font-bold flex items-center gap-2 text-stone-900">
            <Globe className="text-green-600" size={20} />
            {t?.pairingTitle || 'Způsob párování plateb'}
          </h3>
          
          <div className="grid md:grid-cols-3 gap-4">
            {/* MAIL OPTION */}
            <button 
              type="button"
              onClick={() => setSettings({...settings, integration_type: 'mail'})}
              className={`p-6 rounded-[2rem] border-2 text-left transition-all duration-300 ${
                settings.integration_type === 'mail' 
                  ? 'border-green-600 bg-green-50/30 ring-4 ring-green-100' 
                  : 'border-stone-100 bg-stone-50 hover:bg-white hover:border-stone-200'
              }`}
            >
              <div className="flex items-center gap-4 mb-4">
                <div className={`w-12 h-12 rounded-xl flex items-center justify-center transition-colors ${
                  settings.integration_type === 'mail' ? 'bg-green-600 text-white' : 'bg-white text-stone-400 border border-stone-100'
                }`}>
                  <Mail size={24} />
                </div>
                <div>
                  <h4 className="font-black text-stone-900 leading-none">{t?.pairingMailTitle || 'E-mailová komunikace'}</h4>
                  <p className="text-[10px] font-black uppercase tracking-widest text-stone-400 mt-1">{t?.pairingMailSub || 'Manuální potvrzení'}</p>
                </div>
              </div>
              <p className="text-xs text-stone-500 font-medium leading-relaxed">
                {t?.pairingMailDesc || 'Platby jsou potvrzovány ručně administrátorem na základě e-mailových notifikací z banky.'}
              </p>
            </button>

            {/* VS OPTION */}
            <button 
              type="button"
              onClick={() => setSettings({...settings, integration_type: 'vs'})}
              className={`p-6 rounded-[2rem] border-2 text-left transition-all duration-300 ${
                settings.integration_type === 'vs' 
                  ? 'border-green-600 bg-green-50/30 ring-4 ring-green-100' 
                  : 'border-stone-100 bg-stone-50 hover:bg-white hover:border-stone-200'
              }`}
            >
              <div className="flex items-center gap-4 mb-4">
                <div className={`w-12 h-12 rounded-xl flex items-center justify-center transition-colors ${
                  settings.integration_type === 'vs' ? 'bg-green-600 text-white' : 'bg-white text-stone-400 border border-stone-100'
                }`}>
                  <Hash size={24} />
                </div>
                <div>
                  <h4 className="font-black text-stone-900 leading-none">{t?.pairingVsTitle || 'Automaticky dle VS'}</h4>
                  <p className="text-[10px] font-black uppercase tracking-widest text-stone-400 mt-1">{t?.pairingVsSub || 'Číslo objednávky'}</p>
                </div>
              </div>
              <p className="text-xs text-stone-500 font-medium leading-relaxed">
                {t?.pairingVsDesc || 'Platby jsou párovány automaticky na základě variabilního symbolu vstupenek.'}
              </p>
            </button>

            {/* FIO OPTION */}
            <button 
              type="button"
              onClick={() => setSettings({...settings, integration_type: 'fio'})}
              className={`p-6 rounded-[2rem] border-2 text-left transition-all duration-300 ${
                settings.integration_type === 'fio' 
                  ? 'border-green-600 bg-green-50/30 ring-4 ring-green-100' 
                  : 'border-stone-100 bg-stone-50 hover:bg-white hover:border-stone-200'
              }`}
            >
              <div className="flex items-center gap-4 mb-4">
                <div className={`w-12 h-12 rounded-xl flex items-center justify-center transition-colors ${
                  settings.integration_type === 'fio' ? 'bg-green-600 text-white' : 'bg-white text-stone-400 border border-stone-100'
                }`}>
                  <Key size={24} />
                </div>
                <div>
                  <h4 className="font-black text-stone-900 leading-none">{t?.pairingFioTitle || 'Fio API (Automaticky)'}</h4>
                  <p className="text-[10px] font-black uppercase tracking-widest text-stone-400 mt-1">{t?.pairingFioSub || 'Plně automatizováno'}</p>
                </div>
              </div>
              <p className="text-xs text-stone-500 font-medium leading-relaxed">
                {t?.pairingFioDesc || 'Systém se automaticky spojí s Fio bankou a spáruje platby podle variabilního symbolu.'}
              </p>
            </button>
          </div>

          {/* DYNAMIC FIELDS BASED ON SELECTION */}
          <div className="mt-8 pt-8 border-t border-stone-100 animate-in fade-in duration-500">
            {settings.integration_type === 'fio' ? (
              <div className="max-w-md space-y-4">
                <h4 className="text-sm font-black uppercase tracking-widest text-stone-900">{t?.configApi || 'API Konfigurace'}</h4>
                <div>
                  <label className="text-[10px] font-black uppercase tracking-widest text-stone-400 px-1">{t?.configApiTokenLabel || 'Fio API Token (Read-only)'}</label>
                  <div className="relative mt-1">
                    <Key className="absolute left-4 top-1/2 -translate-y-1/2 text-stone-400" size={18} />
                    <input 
                      type="password" 
                      value={settings.fio_api_token || ''}
                      autoComplete="off"
                      onChange={e => setSettings({...settings, fio_api_token: e.target.value})}
                      placeholder={t?.configApiTokenPlaceholder || "Váš API token z IB Fio banky"}
                      className="w-full bg-stone-50 border-none pl-12 pr-4 py-4 rounded-2xl font-bold text-stone-700 focus:ring-2 focus:ring-green-500 transition shadow-inner"
                    />
                  </div>
                  {hasFioToken ? (
                    <div className="mt-2 px-1 space-y-2">
                      <p className="text-[10px] font-bold text-green-700">{w.fioTokenSet}</p>
                      <label className="flex items-center gap-2 text-[11px] font-bold text-stone-600">
                        <input type="checkbox" checked={clearFioToken} onChange={(e) => setClearFioToken(e.target.checked)} />
                        {w.fioTokenClear}
                      </label>
                    </div>
                  ) : null}
                  <p className="text-[9px] text-stone-400 mt-2 px-1">{t?.configApiTokenHelp || 'Token naleznete v nastavení Fio banky v sekci API. Doporučujeme použít token pouze pro čtení.'}</p>
                </div>
              </div>
            ) : (
              <div className="max-w-md space-y-4">
                <h4 className="text-sm font-black uppercase tracking-widest text-stone-900">{t?.configNotifications || 'Konfigurace notifikací'}</h4>
                <div>
                  <label className="text-[10px] font-black uppercase tracking-widest text-stone-400 px-1">{t?.configEmailLabel || 'E-mail pro zasílání výpisů'}</label>
                  <input 
                    type="email" 
                    value={settings.notification_email || ''}
                    onChange={e => setSettings({...settings, notification_email: e.target.value})}
                    placeholder="pokladnik@pupen.org"
                    className="w-full bg-stone-50 border-none px-4 py-4 rounded-2xl font-bold text-stone-700 focus:ring-2 focus:ring-green-500 transition shadow-inner"
                  />
                </div>
              </div>
            )}
          </div>
        </AdminPanel>

        {/* SAVE BUTTON */}
        <div className="flex justify-end pt-4">
          <button 
            type="submit"
            disabled={saving}
            className="bg-green-600 text-white px-12 py-5 rounded-[2rem] font-black uppercase tracking-widest text-xs hover:bg-green-700 transition-all shadow-xl shadow-green-600/20 flex items-center gap-3 disabled:opacity-50"
          >
            {saving ? <Loader2 size={20} className="animate-spin" /> : <Save size={20} />}
            {t?.btnSave || 'Uložit konfiguraci plateb'}
          </button>
        </div>
      </form>
    </div>
  );
}

const inputCls = 'w-full bg-stone-50 border-none px-4 py-4 rounded-2xl font-bold text-stone-700 focus:ring-2 focus:ring-green-500 transition shadow-inner';

function Field({ label, help, children }: { label: string; help?: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="text-[10px] font-black uppercase tracking-widest text-stone-400 px-1">{label}</label>
      <div className="mt-1">{children}</div>
      {help ? <p className="text-[10px] text-stone-400 mt-2 px-1">{help}</p> : null}
    </div>
  );
}
