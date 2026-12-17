'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ImagePlus, KeyRound, LogOut, Send, X } from 'lucide-react';
import TrustboxMessages from '@/app/components/trustbox/TrustboxMessages';
import Notice from '@/app/components/ui/Notice';
import { inputClass, labelClass, primaryButtonClass, secondaryButtonClass, smallButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary } from '@/app/context/DictionaryContext';
import { useToast } from '@/app/context/ToastContext';
import { fmt } from '@/lib/format';
import { CODE_RE, normalizeCode, TRUSTBOX_MAX_IMAGES, TRUSTBOX_MESSAGE_MAX, type TrustboxInfoField, type TrustboxThread } from '@/lib/trustbox';

const STORAGE_KEY = 'pupen_trustbox_code';
const noopSubscribe = () => () => undefined;

/** Požadavky bez Refereru; cookie jde jen kvůli kontrole viditelnosti modulu, server identitu neukládá. */
async function post(path: string, body: BodyInit, json = true): Promise<Response> {
  return fetch(path, {
    method: 'POST',
    body,
    headers: json ? { 'Content-Type': 'application/json' } : undefined,
    credentials: 'same-origin',
    cache: 'no-store',
    referrerPolicy: 'no-referrer',
  });
}

export default function TrustboxThreadView() {
  const dict = useDictionary();
  const t = dict.trustboxPage;
  const errors = dict.admin.errors as Record<string, string>;
  const { showToast } = useToast();
  const id = React.useId();
  const [codeInput, setCodeInput] = useState('');
  const [code, setCode] = useState<string | null>(null);
  const [thread, setThread] = useState<TrustboxThread | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const hydrated = React.useSyncExternalStore(noopSubscribe, () => true, () => false);

  const load = useCallback(
    async (value: string) => {
      setLoading(true);
      setError(null);
      try {
        const res = await post('/api/trustbox/thread', JSON.stringify({ code: value }));
        const body = await res.json().catch(() => ({}));
        if (!res.ok) {
          setError(res.status === 404 ? t.notFound : (errors[(body as { error?: string }).error ?? ''] ?? errors.server_error));
          setThread(null);
          return;
        }
        sessionStorage.setItem(STORAGE_KEY, value);
        setCode(value);
        setThread(body as TrustboxThread);
      } catch {
        setError(errors.server_error);
      } finally {
        setLoading(false);
      }
    },
    [t.notFound, errors],
  );

  // Kód z odkazu v e-mailu je ve fragmentu (#kod=…), na server se v URL nikdy nedostane. Hned se z adresy smaže.
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const fromHash = new URLSearchParams(window.location.hash.slice(1)).get('kod');
    if (fromHash) window.history.replaceState(window.history.state, '', window.location.pathname);
    const candidate = normalizeCode(fromHash ?? sessionStorage.getItem(STORAGE_KEY) ?? '');
    if (CODE_RE.test(candidate)) void load(candidate);
  }, [load]);

  const forget = () => {
    sessionStorage.removeItem(STORAGE_KEY);
    setCode(null);
    setThread(null);
    setCodeInput('');
  };

  const loadImage = async (messageId: string, index: number) => {
    const res = await post('/api/trustbox/attachments', JSON.stringify({ code, message_id: messageId, index }));
    if (!res.ok) throw new Error('image');
    return res.blob();
  };

  if (!thread || !code) {
    return (
      <form
        className="space-y-4 rounded-2xl border-2 border-black bg-white p-5 dark:border-white dark:bg-black"
        onSubmit={(e) => {
          e.preventDefault();
          const value = normalizeCode(codeInput);
          if (!CODE_RE.test(value)) setError(t.notFound);
          else void load(value);
        }}
      >
        {error ? <Notice tone="error">{error}</Notice> : null}
        <div>
          <label htmlFor={`${id}-code`} className={labelClass}>
            {t.codeLabel}
          </label>
          <input
            id={`${id}-code`}
            autoComplete="off"
            spellCheck={false}
            maxLength={40}
            placeholder={t.codePlaceholder}
            value={codeInput}
            onChange={(e) => setCodeInput(e.target.value)}
            className={`${inputClass} font-mono uppercase tracking-[0.12em]`}
          />
        </div>
        <button type="submit" className={primaryButtonClass} disabled={loading || !hydrated}>
          <KeyRound size={16} aria-hidden="true" />
          {loading ? t.opening : t.open}
        </button>
      </form>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-black bg-white p-4 dark:border-white dark:bg-black">
        <p className="text-sm font-bold text-black dark:text-white">
          {t.categories[thread.category]} · {t.statusLabel}: <span className="text-green-700 dark:text-green-400">{t.statuses[thread.status]}</span>
        </p>
        <button type="button" className={smallButtonClass} onClick={forget}>
          <LogOut size={14} aria-hidden="true" />
          {t.forget}
        </button>
      </div>
      <TrustboxMessages messages={thread.messages} viewer="reporter" loadImage={loadImage} />
      {thread.pendingRequest ? <InfoForm code={code} fields={thread.pendingRequest.fields} onDone={() => void load(code)} /> : null}
      <ReplyForm
        code={code}
        onDone={() => {
          showToast(t.replySent, 'success');
          void load(code);
        }}
      />
      <p className="text-xs font-medium text-stone-500 dark:text-stone-400">{t.noReplyHint}</p>
    </div>
  );
}

function InfoForm({ code, fields, onDone }: { code: string; fields: TrustboxInfoField[]; onDone: () => void }) {
  const dict = useDictionary();
  const t = dict.trustboxPage;
  const errors = dict.admin.errors as Record<string, string>;
  const id = React.useId();
  const [answers, setAnswers] = useState<Partial<Record<TrustboxInfoField, string>>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="space-y-4 rounded-2xl border-2 border-amber-500 bg-amber-50 p-5 dark:border-amber-400 dark:bg-amber-950"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        const data = new FormData();
        data.set('code', code);
        data.set('kind', 'info_response');
        data.set('answers', JSON.stringify(answers));
        const res = await post('/api/trustbox/messages', data, false).catch(() => null);
        setBusy(false);
        if (!res?.ok) {
          const body = res ? ((await res.json().catch(() => ({}))) as { error?: string }) : {};
          setError(body.error === 'unauthorized' ? t.loginRequired : (errors[body.error ?? ''] ?? errors.server_error));
          return;
        }
        onDone();
      }}
    >
      <p className="text-base font-extrabold text-black dark:text-white">{t.infoRequestTitle}</p>
      <p className="text-xs font-medium text-stone-700 dark:text-stone-300">{t.infoSkip}</p>
      {error ? <Notice tone="error">{error}</Notice> : null}
      {fields.map((f) => (
        <div key={f}>
          <label htmlFor={`${id}-${f}`} className={labelClass}>
            {t.infoFields[f]}
          </label>
          <input id={`${id}-${f}`} maxLength={1000} value={answers[f] ?? ''} onChange={(e) => setAnswers((a) => ({ ...a, [f]: e.target.value }))} className={inputClass} />
        </div>
      ))}
      <button type="submit" className={secondaryButtonClass} disabled={busy}>
        {t.infoSubmit}
      </button>
    </form>
  );
}

function ReplyForm({ code, onDone }: { code: string; onDone: () => void }) {
  const dict = useDictionary();
  const t = dict.trustboxPage;
  const errors = dict.admin.errors as Record<string, string>;
  const id = React.useId();
  const fileRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  const [images, setImages] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="space-y-4 rounded-2xl border-2 border-black bg-white p-5 dark:border-white dark:bg-black"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        const data = new FormData();
        data.set('code', code);
        data.set('kind', 'message');
        data.set('text', text);
        for (const f of images) data.append('images', f);
        const res = await post('/api/trustbox/messages', data, false).catch(() => null);
        setBusy(false);
        if (!res?.ok) {
          const body = res ? ((await res.json().catch(() => ({}))) as { error?: string }) : {};
          setError(body.error === 'unauthorized' ? t.loginRequired : (errors[body.error ?? ''] ?? errors.server_error));
          return;
        }
        setText('');
        setImages([]);
        if (fileRef.current) fileRef.current.value = '';
        onDone();
      }}
    >
      {error ? <Notice tone="error">{error}</Notice> : null}
      <div>
        <label htmlFor={`${id}-reply`} className={labelClass}>
          {t.reply}
        </label>
        <textarea id={`${id}-reply`} required maxLength={TRUSTBOX_MESSAGE_MAX} rows={4} value={text} onChange={(e) => setText(e.target.value)} className={inputClass} />
      </div>
      <input
        ref={fileRef}
        type="file"
        multiple
        accept="image/jpeg,image/png,image/webp"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => setImages(Array.from(e.target.files ?? []).slice(0, TRUSTBOX_MAX_IMAGES))}
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button type="button" className={smallButtonClass} onClick={() => fileRef.current?.click()}>
            <ImagePlus size={14} aria-hidden="true" />
            {t.chooseImages}
          </button>
          {images.length ? (
            <>
              <span className="text-xs font-bold text-black dark:text-white">{fmt(t.imagesSelected, { count: images.length })}</span>
              <button type="button" className={smallButtonClass} aria-label={t.removeImages} onClick={() => setImages([])}>
                <X size={14} aria-hidden="true" />
              </button>
            </>
          ) : null}
        </div>
        <button type="submit" className={primaryButtonClass} disabled={busy || !text.trim()}>
          <Send size={16} aria-hidden="true" />
          {t.replySubmit}
        </button>
      </div>
    </form>
  );
}
