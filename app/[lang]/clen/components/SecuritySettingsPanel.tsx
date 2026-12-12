'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Image from 'next/image';
import { Fingerprint, KeyRound, Plus, ShieldCheck, Smartphone, Trash2 } from 'lucide-react';
import { browserSupportsWebAuthn, startRegistration } from '@simplewebauthn/browser';
import { supabase } from '@/lib/supabase';
import { useToast } from '@/app/context/ToastContext';
import { useDictionary } from '@/app/context/DictionaryContext';
import InlinePulse from '@/app/components/InlinePulse';
import ConfirmModal from '@/app/components/ConfirmModal';
import Dialog from '@/app/components/ui/Dialog';
import MemberPanel from './ui/MemberPanel';
import SessionsAndLoginPanel from '@/app/components/security/SessionsAndLoginPanel';

type PasskeyItem = {
  id: string;
  device_name: string | null;
  device_type: string | null;
  backed_up: boolean | null;
  created_at: string;
  last_used_at: string | null;
};

type TotpEnrollment = { factorId: string; qr: string; secret: string };

const TOTP_ISSUER = 'Pupen';

async function getAccessToken() {
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token || '';
}

/** Volání /api/auth/passkeys/** s Bearer tokenem; vrací { ok, status, json }. */
async function passkeyApi(path: string, init: { method: string; body?: unknown }) {
  const token = await getAccessToken();
  const res = await fetch(path, {
    method: init.method,
    headers: {
      ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    cache: 'no-store',
  });
  const json = (await res.json().catch(() => ({}))) as Record<string, any>;
  return { ok: res.ok, status: res.status, json };
}

/** Přepíše otpauth URI tak, aby se účet v autentizátoru zobrazoval jako „Pupen“. */
function brandOtpUri(rawUri: string, account: string) {
  try {
    const u = new URL(rawUri);
    if (u.protocol !== 'otpauth:') return rawUri;
    const type = u.hostname || 'totp';
    u.searchParams.set('issuer', TOTP_ISSUER);
    const label = account ? `${TOTP_ISSUER}:${account}` : TOTP_ISSUER;
    u.pathname = `/${type}/${encodeURIComponent(label)}`;
    return u.toString();
  } catch {
    return rawUri;
  }
}

async function logClientSecurityEvent(event: string, details: Record<string, unknown> = {}) {
  try {
    const token = await getAccessToken();
    if (!token) return;
    await fetch('/api/auth/security-log', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ event, details }),
    });
  } catch {}
}

/** Ohlásí změnu TOTP serveru, který stav ověří, zapíše událost a zařadí bezpečnostní e-mail. */
async function reportMfaEvent(event: 'MFA_ENABLED' | 'MFA_DISABLED', lang: string) {
  try {
    const token = await getAccessToken();
    if (!token) return;
    await fetch('/api/auth/security/mfa-event', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ event, lang: lang === 'en' ? 'en' : 'cs' }),
    });
  } catch {}
}

export default function SecuritySettingsPanel({ lang }: { lang: string }) {
  const dict = useDictionary();
  const t = dict.passkeys;
  const { showToast } = useToast();
  const dateLocale = lang === 'en' ? 'en-US' : 'cs-CZ';

  // ---------- Passkeys ----------
  const [passkeySupported, setPasskeySupported] = useState<boolean | null>(null);
  const [passkeys, setPasskeys] = useState<PasskeyItem[]>([]);
  const [passkeysLoading, setPasskeysLoading] = useState(true);
  const [passkeyBusy, setPasskeyBusy] = useState(false);
  const [deviceName, setDeviceName] = useState('');
  const [removeTarget, setRemoveTarget] = useState<PasskeyItem | null>(null);

  const apiErrorMessage = useCallback(
    (status: number, json: Record<string, any>) => {
      if (status === 503) return String(json?.message || json?.error || '') || t.readOnly;
      if (status === 429) return t.tooManyRequests;
      if (status === 409) return t.alreadyRegistered;
      return String(json?.error || '') || t.error;
    },
    [t],
  );

  const loadPasskeys = useCallback(async () => {
    setPasskeysLoading(true);
    try {
      const r = await passkeyApi('/api/auth/passkeys', { method: 'GET' });
      if (!r.ok) throw new Error(apiErrorMessage(r.status, r.json));
      setPasskeys(Array.isArray(r.json.passkeys) ? (r.json.passkeys as PasskeyItem[]) : []);
    } catch (e: unknown) {
      setPasskeys([]);
      showToast(e instanceof Error ? e.message : t.error, 'error');
    } finally {
      setPasskeysLoading(false);
    }
  }, [apiErrorMessage, showToast, t.error]);

  useEffect(() => {
    setPasskeySupported(browserSupportsWebAuthn());
    loadPasskeys();
  }, [loadPasskeys]);

  const addPasskey = async () => {
    if (!browserSupportsWebAuthn()) {
      showToast(t.unsupported, 'error');
      return;
    }
    setPasskeyBusy(true);
    try {
      const opt = await passkeyApi('/api/auth/passkeys/register/options', { method: 'POST', body: {} });
      if (!opt.ok || !opt.json.options || !opt.json.challengeId) throw new Error(apiErrorMessage(opt.status, opt.json));

      let attestation;
      try {
        attestation = await startRegistration({ optionsJSON: opt.json.options });
      } catch (e: any) {
        const name = String(e?.name || '');
        const code = String(e?.code || '');
        if (name === 'InvalidStateError' || code === 'ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED') throw new Error(t.alreadyRegistered);
        if (name === 'NotAllowedError' || name === 'AbortError') throw new Error(t.cancelled);
        throw e;
      }

      const ver = await passkeyApi('/api/auth/passkeys/register/verify', {
        method: 'POST',
        body: { challengeId: opt.json.challengeId, response: attestation, deviceName: deviceName.trim() || undefined },
      });
      if (!ver.ok) throw new Error(apiErrorMessage(ver.status, ver.json));

      setDeviceName('');
      showToast(t.added, 'success');
      await loadPasskeys();
    } catch (e: unknown) {
      showToast(e instanceof Error && e.message ? e.message : t.error, 'error');
    } finally {
      setPasskeyBusy(false);
    }
  };

  const confirmRemovePasskey = async () => {
    const target = removeTarget;
    setRemoveTarget(null);
    if (!target) return;
    setPasskeyBusy(true);
    try {
      const r = await passkeyApi(`/api/auth/passkeys?id=${encodeURIComponent(target.id)}`, { method: 'DELETE' });
      if (!r.ok && r.status !== 404) throw new Error(apiErrorMessage(r.status, r.json));
      showToast(t.removed, 'success');
      await loadPasskeys();
    } catch (e: unknown) {
      showToast(e instanceof Error && e.message ? e.message : t.error, 'error');
    } finally {
      setPasskeyBusy(false);
    }
  };

  const formatDate = (value: string | null) => {
    if (!value) return '';
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleString(dateLocale, { dateStyle: 'medium', timeStyle: 'short' });
  };

  // ---------- TOTP ----------
  const [totpLoading, setTotpLoading] = useState(true);
  const [totpBusy, setTotpBusy] = useState(false);
  const [totpFactorId, setTotpFactorId] = useState('');
  const [enrollment, setEnrollment] = useState<TotpEnrollment | null>(null);
  const [enrollCode, setEnrollCode] = useState('');
  const [disableOpen, setDisableOpen] = useState(false);
  const [disableCode, setDisableCode] = useState('');

  const refreshTotp = useCallback(async () => {
    setTotpLoading(true);
    try {
      const res = await supabase.auth.mfa.listFactors();
      if (res.error) throw res.error;
      const verified = (res.data?.all || []).find((f) => f.factor_type === 'totp' && f.status === 'verified');
      setTotpFactorId(verified?.id || '');
    } catch {
      setTotpFactorId('');
    } finally {
      setTotpLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshTotp();
  }, [refreshTotp]);

  const startTotpEnroll = async () => {
    setTotpBusy(true);
    try {
      await logClientSecurityEvent('MFA_ENROLL_START', { supported: true });

      // Rozpracované (neověřené) faktory z dřívějška by blokovaly nový zápis se stejným názvem.
      const existing = await supabase.auth.mfa.listFactors();
      for (const f of existing.data?.all || []) {
        if (f.factor_type === 'totp' && f.status !== 'verified') {
          await supabase.auth.mfa.unenroll({ factorId: f.id }).catch(() => null);
        }
      }

      let res = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: TOTP_ISSUER, issuer: TOTP_ISSUER });
      if (res.error && /friendly name/i.test(res.error.message || '')) {
        res = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: `${TOTP_ISSUER} ${Date.now()}`, issuer: TOTP_ISSUER });
      }
      if (res.error) throw res.error;
      const factorId = String(res.data?.id || '');
      const rawUri = String(res.data?.totp?.uri || '');
      if (!factorId || !rawUri) throw new Error(dict.common.enrollFailed);

      const { data: sessionData } = await supabase.auth.getSession();
      const account = String(sessionData.session?.user?.email || '').trim();
      const QRCode = await import('qrcode');
      const qr = await QRCode.toDataURL(brandOtpUri(rawUri, account), { margin: 1, width: 320 });
      setEnrollment({ factorId, qr, secret: String(res.data?.totp?.secret || '') });
      setEnrollCode('');
    } catch (e: unknown) {
      showToast(e instanceof Error && e.message ? e.message : t.totpUnsupported, 'error');
    } finally {
      setTotpBusy(false);
    }
  };

  const cancelTotpEnroll = async () => {
    const pending = enrollment;
    setEnrollment(null);
    setEnrollCode('');
    if (pending?.factorId) await supabase.auth.mfa.unenroll({ factorId: pending.factorId }).catch(() => null);
  };

  const verifyTotpEnroll = async () => {
    if (!enrollment) return;
    const code = enrollCode.replace(/\s+/g, '');
    if (!/^\d{6}$/.test(code)) {
      showToast(t.totpInvalidCode, 'error');
      return;
    }
    setTotpBusy(true);
    try {
      const res = await supabase.auth.mfa.challengeAndVerify({ factorId: enrollment.factorId, code });
      if (res.error) throw new Error(t.totpInvalidCode);
      setEnrollment(null);
      setEnrollCode('');
      await refreshTotp();
      await reportMfaEvent('MFA_ENABLED', lang);
      showToast(t.totpEnabledToast, 'success');
    } catch (e: unknown) {
      showToast(e instanceof Error && e.message ? e.message : t.totpInvalidCode, 'error');
    } finally {
      setTotpBusy(false);
    }
  };

  const confirmDisableTotp = async () => {
    if (!totpFactorId) return;
    const code = disableCode.replace(/\s+/g, '');
    if (!/^\d{6}$/.test(code)) {
      showToast(t.totpInvalidCode, 'error');
      return;
    }
    setTotpBusy(true);
    try {
      // Ověření kódu zvedne session na AAL2, bez které GoTrue ověřený faktor neodebere.
      const v = await supabase.auth.mfa.challengeAndVerify({ factorId: totpFactorId, code });
      if (v.error) throw new Error(t.totpInvalidCode);
      const res = await supabase.auth.mfa.unenroll({ factorId: totpFactorId });
      if (res.error) throw res.error;
      setDisableOpen(false);
      setDisableCode('');
      await refreshTotp();
      await reportMfaEvent('MFA_DISABLED', lang);
      showToast(t.totpDisabledToast, 'success');
    } catch (e: unknown) {
      showToast(e instanceof Error && e.message ? e.message : dict.common.errorGeneric, 'error');
    } finally {
      setTotpBusy(false);
    }
  };

  const totpEnabled = !!totpFactorId;
  const cardClass = 'bg-stone-50 dark:bg-stone-900/60 border border-stone-100 dark:border-stone-800 rounded-[2rem] p-6';
  const labelClass = 'text-[10px] font-black uppercase tracking-widest text-stone-400 dark:text-stone-500';
  const inputClass =
    'w-full bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-2xl px-5 py-4 font-bold text-stone-700 dark:text-stone-100 focus:ring-2 focus:ring-green-500 outline-none transition';
  const primaryBtn =
    'w-full py-4 bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 rounded-2xl font-black uppercase tracking-widest text-[10px] hover:bg-green-600 dark:hover:bg-green-500 transition disabled:opacity-50 flex items-center justify-center gap-2';
  const secondaryBtn =
    'w-full py-4 bg-white dark:bg-stone-900 text-stone-700 dark:text-stone-200 rounded-2xl font-black uppercase tracking-widest text-[10px] border border-stone-200 dark:border-stone-800 hover:bg-stone-50 dark:hover:bg-stone-800 transition disabled:opacity-50';

  return (
    <>
      <MemberPanel className="p-10 mt-8">
        <h2 className="text-2xl font-black mb-6 flex items-center gap-3 text-stone-900 dark:text-stone-100">
          <ShieldCheck className="text-stone-900 dark:text-stone-100" /> {dict.memberSettings.securityTitle}
        </h2>

        <div className="space-y-6">
          {/* Passkeys */}
          <section className={cardClass} data-testid="security-passkeys">
            <div className="flex items-start gap-3">
              <Fingerprint className="text-green-600 dark:text-green-400 shrink-0 mt-0.5" size={22} />
              <div className="min-w-0">
                <div className={labelClass}>{t.title}</div>
                <p className="mt-1 text-sm text-stone-600 dark:text-stone-300 font-medium">{t.subtitle}</p>
              </div>
            </div>

            <div className="mt-5 space-y-3">
              {passkeysLoading ? (
                <div className="flex justify-center py-4">
                  <InlinePulse size={14} />
                </div>
              ) : passkeys.length === 0 ? (
                <div className="text-sm font-bold text-stone-500 dark:text-stone-400">{t.empty}</div>
              ) : (
                <ul className="space-y-3">
                  {passkeys.map((pk) => (
                    <li
                      key={pk.id}
                      className="flex items-center justify-between gap-4 bg-white dark:bg-stone-950 border border-stone-100 dark:border-stone-800 rounded-2xl px-5 py-4"
                    >
                      <div className="min-w-0 flex items-center gap-3">
                        <KeyRound size={18} className="text-stone-400 dark:text-stone-500 shrink-0" />
                        <div className="min-w-0">
                          <div className="font-bold text-stone-800 dark:text-stone-100 truncate">
                            {pk.device_name || 'Passkey'}
                            <span className="ml-2 align-middle text-[9px] font-black uppercase tracking-widest px-2 py-0.5 rounded-full border border-stone-200 dark:border-stone-700 text-stone-500 dark:text-stone-400">
                              {pk.backed_up ? t.synced : t.deviceBound}
                            </span>
                          </div>
                          <div className="text-xs text-stone-500 dark:text-stone-400 font-medium">
                            {t.createdAt}: {formatDate(pk.created_at)} · {t.lastUsed}: {pk.last_used_at ? formatDate(pk.last_used_at) : t.neverUsed}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setRemoveTarget(pk)}
                        disabled={passkeyBusy}
                        className="shrink-0 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest text-red-600 dark:text-red-400 border border-red-200 dark:border-red-900 hover:bg-red-50 dark:hover:bg-red-950 transition disabled:opacity-50"
                      >
                        <Trash2 size={14} /> {t.removeButton}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {passkeySupported === false ? (
              <div className="mt-5 text-xs font-bold text-amber-700 dark:text-amber-400">{t.unsupported}</div>
            ) : (
              <div className="mt-5 grid sm:grid-cols-[1fr_auto] gap-3 items-end">
                <label className="block space-y-1">
                  <span className={`${labelClass} px-1`}>{t.deviceNameLabel}</span>
                  <input
                    value={deviceName}
                    onChange={(e) => setDeviceName(e.target.value.slice(0, 80))}
                    maxLength={80}
                    placeholder={t.deviceNamePlaceholder}
                    className={inputClass}
                    disabled={passkeyBusy}
                  />
                </label>
                <button type="button" onClick={addPasskey} disabled={passkeyBusy || passkeySupported === null} className={`${primaryBtn} sm:w-auto sm:px-6`}>
                  {passkeyBusy ? <InlinePulse className="bg-white/80" size={12} /> : <Plus size={14} />}
                  {passkeyBusy ? t.adding : t.addButton}
                </button>
              </div>
            )}
          </section>

          {/* TOTP */}
          <section className={cardClass} data-testid="security-totp">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <Smartphone className="text-green-600 dark:text-green-400 shrink-0 mt-0.5" size={22} />
                <div className="min-w-0">
                  <div className={labelClass}>{t.totpTitle}</div>
                  <p className="mt-1 text-sm text-stone-600 dark:text-stone-300 font-medium">{t.totpSubtitle}</p>
                </div>
              </div>
              {!totpLoading && (
                <span
                  className={
                    'shrink-0 text-[10px] font-black uppercase tracking-widest px-3 py-1 rounded-full border ' +
                    (totpEnabled
                      ? 'text-green-700 border-green-300 bg-green-50 dark:text-green-300 dark:border-green-800 dark:bg-green-950'
                      : 'text-stone-500 border-stone-200 dark:text-stone-400 dark:border-stone-700')
                  }
                >
                  {totpEnabled ? t.totpEnabled : t.totpDisabled}
                </span>
              )}
            </div>

            {enrollment ? (
              <div className="mt-6 grid md:grid-cols-2 gap-6 items-start">
                <div className="bg-white dark:bg-stone-950 border border-stone-100 dark:border-stone-800 rounded-2xl p-6 flex flex-col items-center justify-center gap-4">
                  <div className="flex items-center gap-2">
                    <Image src="/logo.png" alt="" width={32} height={32} className="logo-outline h-8 w-8 object-contain" />
                    <span className="text-lg font-black text-stone-900 dark:text-stone-100">{TOTP_ISSUER}</span>
                  </div>
                  <Image src={enrollment.qr} alt={`${TOTP_ISSUER} 2FA QR`} width={240} height={240} className="w-full max-w-[240px] rounded-xl bg-white p-2" unoptimized />
                  {enrollment.secret ? (
                    <div className="w-full text-center">
                      <div className={labelClass}>{t.totpManualKey}</div>
                      <code className="mt-1 block break-all text-xs font-mono font-bold text-stone-700 dark:text-stone-200 select-all">{enrollment.secret}</code>
                    </div>
                  ) : null}
                </div>
                <div className="space-y-4">
                  <div className="text-sm text-stone-600 dark:text-stone-300 font-medium">{t.totpScanHint}</div>
                  <label className="block space-y-1">
                    <span className={`${labelClass} px-1`}>{t.totpCodeLabel}</span>
                    <input
                      value={enrollCode}
                      onChange={(e) => setEnrollCode(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') verifyTotpEnroll();
                      }}
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={7}
                      className={inputClass}
                      placeholder="123456"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={verifyTotpEnroll}
                    disabled={totpBusy || !enrollCode.trim()}
                    className="w-full py-4 bg-green-600 text-white rounded-2xl font-bold hover:bg-green-700 transition shadow-lg shadow-green-600/20 flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    {totpBusy ? <InlinePulse className="bg-white/80" size={14} /> : <ShieldCheck size={18} />}
                    {t.totpVerify}
                  </button>
                  <button type="button" onClick={cancelTotpEnroll} disabled={totpBusy} className={secondaryBtn}>
                    {t.totpCancelSetup}
                  </button>
                </div>
              </div>
            ) : (
              <div className="mt-5">
                {totpEnabled ? (
                  <button
                    type="button"
                    onClick={() => {
                      setDisableCode('');
                      setDisableOpen(true);
                    }}
                    disabled={totpLoading || totpBusy}
                    className={secondaryBtn}
                  >
                    {t.totpDisable}
                  </button>
                ) : (
                  <button type="button" onClick={startTotpEnroll} disabled={totpLoading || totpBusy} className={primaryBtn}>
                    {totpBusy ? <InlinePulse className="bg-white/80" size={12} /> : <ShieldCheck size={14} />}
                    {t.totpEnable}
                  </button>
                )}
              </div>
            )}
          </section>
        </div>
      </MemberPanel>

      <ConfirmModal
        isOpen={!!removeTarget}
        onClose={() => setRemoveTarget(null)}
        onConfirm={confirmRemovePasskey}
        title={t.removeConfirmTitle}
        message={`${removeTarget?.device_name || 'Passkey'}: ${t.removeConfirmMessage}`}
        confirmLabel={t.removeButton}
        cancelLabel={t.cancel}
        variant="danger"
      />

      {disableOpen && (
        <Dialog
          open={disableOpen}
          onClose={() => setDisableOpen(false)}
          ariaLabel={t.totpDisableTitle}
          overlayClassName="fixed inset-0 bg-stone-900/60 backdrop-blur-sm z-[30000] flex items-center justify-center p-4"
          panelClassName="w-full max-w-md bg-white dark:bg-stone-950 rounded-[2rem] border border-stone-100 dark:border-stone-800 shadow-2xl p-6"
        >
          <div className="text-sm font-black text-stone-900 dark:text-stone-100">{t.totpDisableTitle}</div>
          <div className="mt-2 text-xs font-bold text-stone-500 dark:text-stone-400">{t.totpDisableHint}</div>
          <input
            value={disableCode}
            onChange={(e) => setDisableCode(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') confirmDisableTotp();
            }}
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={7}
            className="mt-4 w-full bg-stone-50 dark:bg-stone-900/60 border border-stone-200 dark:border-stone-800 rounded-2xl px-5 py-4 font-bold text-stone-700 dark:text-stone-100 focus:ring-2 focus:ring-green-500 outline-none transition"
            placeholder="123456"
          />
          <div className="mt-4 grid grid-cols-2 gap-3">
            <button type="button" onClick={() => setDisableOpen(false)} disabled={totpBusy} className={secondaryBtn}>
              {t.cancel}
            </button>
            <button
              type="button"
              onClick={confirmDisableTotp}
              disabled={totpBusy || !disableCode.trim()}
              className="w-full py-4 bg-red-600 text-white rounded-2xl font-black uppercase tracking-widest text-[10px] hover:bg-red-700 transition disabled:opacity-50"
            >
              {totpBusy ? dict.memberSettings.loading : t.totpDisable}
            </button>
          </div>
        </Dialog>
      )}
      <SessionsAndLoginPanel lang={lang} />
    </>
  );
}
