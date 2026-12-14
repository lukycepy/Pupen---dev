'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Plus, Save, Trash2, Upload } from 'lucide-react';
import FormField from '@/app/components/ui/FormField';
import Notice from '@/app/components/ui/Notice';
import { checkboxClass, dangerButtonClass, inputClass, labelClass, primaryButtonClass, smallButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary } from '@/app/context/DictionaryContext';
import { useToast } from '@/app/context/ToastContext';
import { authFetch } from '@/lib/auth-fetch';
import {
  BLOCK_PAGE_LIMITS as L,
  IMAGE_MAX_BYTES,
  IMAGE_MIME_TYPES,
  isEmailAddress,
  isSafeButtonUrl,
  isSafeImageUrl,
  parseBlockPage,
  renderBlockPage,
  type BlockPageButton,
  type BlockPageLang,
  type BlockPageSettings,
} from '@/lib/block-page';
import { fmt } from '@/lib/format';
import { useAdminErrorMessage } from '../useAdminErrorMessage';

const PREVIEW_IP = '203.0.113.42'; // dokumentační adresa (RFC 5737)
const fieldsetClass = 'space-y-4 rounded-2xl border-2 border-black p-5 dark:border-white';
const legendClass = 'px-2 text-xs font-black uppercase tracking-[0.12em] text-black dark:text-white';
const hintClass = 'text-xs font-medium text-stone-500 dark:text-stone-400';

type Props = {
  saved: BlockPageSettings;
  clientIp: string | null;
  mailMode: 'smtp' | 'direct' | 'none';
  editable: boolean;
  saving: boolean;
  onSave: (value: BlockPageSettings) => void;
};

export default function BlockPageEditor({ saved, clientIp, mailMode, editable, saving, onSave }: Props) {
  const admin = useDictionary().admin;
  const t = admin.settings.blockPage;
  const errorMessage = useAdminErrorMessage();
  const { showToast } = useToast();
  const [draft, setDraft] = useState(saved);
  const [uploading, setUploading] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [previewLang, setPreviewLang] = useState<BlockPageLang>('cs');
  const [previewTheme, setPreviewTheme] = useState<'light' | 'dark'>('light');

  useEffect(() => setDraft(saved), [saved]);

  const set = <K extends keyof BlockPageSettings>(key: K, value: BlockPageSettings[K]) => setDraft((d) => ({ ...d, [key]: value }));
  const setButton = (index: number, patch: Partial<BlockPageButton>) =>
    setDraft((d) => ({ ...d, buttons: d.buttons.map((b, i) => (i === index ? { ...b, ...patch } : b)) }));
  const move = (index: number, by: -1 | 1) =>
    setDraft((d) => {
      const buttons = [...d.buttons];
      [buttons[index], buttons[index + by]] = [buttons[index + by], buttons[index]];
      return { ...d, buttons };
    });
  const addButton = () =>
    setDraft((d) => ({
      ...d,
      // crypto.randomUUID není na http (mimo localhost), proto čas + náhoda.
      buttons: [...d.buttons, { id: `b${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, label_cs: '', label_en: '', url: '', variant: 'primary' }],
    }));

  const imageUrl = draft.image_url?.trim() ?? '';
  const imageError = imageUrl && !isSafeImageUrl(imageUrl) ? t.invalidImageUrl : null;

  const previewHtml = useMemo(
    () => renderBlockPage({ settings: parseBlockPage(draft), lang: previewLang, theme: previewTheme, clientIp: clientIp ?? PREVIEW_IP, preview: true }),
    [draft, previewLang, previewTheme, clientIp],
  );

  const upload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    if (!IMAGE_MIME_TYPES.some((type) => type === file.type)) return showToast(admin.errors.invalid_image, 'error');
    if (file.size > IMAGE_MAX_BYTES) return showToast(admin.errors.file_too_large, 'error');
    setUploading(true);
    try {
      const body = new FormData();
      body.append('file', file);
      const { url } = await authFetch<{ url: string }>('/api/admin/settings/whitelist-image', { method: 'POST', body });
      set('image_url', url);
    } catch (error) {
      showToast(errorMessage(error), 'error');
    } finally {
      setUploading(false);
    }
  };

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    const from = draft.request_from_email.trim();
    const badAddress = !isEmailAddress(draft.request_recipient_email.trim()) || (from !== '' && !isEmailAddress(from));
    if (badAddress || imageError || draft.buttons.some((b) => !b.label_cs.trim() || !isSafeButtonUrl(b.url.trim()))) {
      showToast(admin.errors.invalid_input, 'error');
      return;
    }
    onSave({ ...draft, image_url: imageUrl || null });
  };

  const check = (key: 'show_client_ip' | 'allow_ip_request', label: string) => (
    <label className="flex items-start gap-3 text-sm font-bold text-black dark:text-white">
      <input type="checkbox" className={`${checkboxClass} mt-0.5`} checked={draft[key]} disabled={!editable} onChange={(e) => set(key, e.target.checked)} />
      <span>{label}</span>
    </label>
  );

  const toggleGroup = <V extends string>(label: string, value: V, options: [V, string][], onChange: (v: V) => void) => (
    <div role="group" aria-label={label} className="flex gap-1">
      {options.map(([option, text]) => (
        <button
          key={option}
          type="button"
          aria-pressed={value === option}
          onClick={() => onChange(option)}
          className={`${smallButtonClass} ${value === option ? '!border-green-600 !bg-green-600 !text-white dark:!border-green-500 dark:!bg-green-500 dark:!text-black' : ''}`}
        >
          {text}
        </button>
      ))}
    </div>
  );

  return (
    <div className="mt-8 border-t-2 border-black pt-8 dark:border-white" data-testid="block-page-editor">
      <h3 className="text-base font-extrabold text-black dark:text-white">{t.title}</h3>
      <p className="mt-2 text-sm font-medium text-stone-600 dark:text-stone-300">{t.hint}</p>

      <div className="mt-6 grid gap-6 xl:grid-cols-2">
        <form onSubmit={onSubmit} noValidate className="space-y-5">
          {check('show_client_ip', t.showIp)}

          <fieldset className={fieldsetClass}>
            <legend className={legendClass}>{t.requestTitle}</legend>
            {check('allow_ip_request', t.allowRequest)}
            <p className={hintClass}>{t.requestHint}</p>
            {mailMode === 'none' ? <Notice tone="error">{t.mailNotConfigured}</Notice> : null}
            {mailMode === 'direct' ? <Notice tone="info">{t.mailDirect}</Notice> : null}
            {(['request_recipient_email', 'request_from_email'] as const).map((key) => (
              <FormField
                key={key}
                type="email"
                label={key === 'request_recipient_email' ? t.recipient : t.sender}
                value={draft[key]}
                maxLength={L.email}
                disabled={!editable}
                hint={key === 'request_from_email' ? t.senderHint : undefined}
                error={isEmailAddress(draft[key].trim()) || (key === 'request_from_email' && !draft[key].trim()) ? null : t.invalidEmail}
                onChange={(e) => set(key, e.target.value)}
              />
            ))}
          </fieldset>

          {(['cs', 'en'] as const).map((lang) => (
            <fieldset key={lang} className={fieldsetClass}>
              <legend className={legendClass}>{lang === 'cs' ? t.languageCs : t.languageEn}</legend>
              <FormField label={t.badge} value={draft[`badge_${lang}`]} maxLength={L.badge} disabled={!editable} onChange={(e) => set(`badge_${lang}`, e.target.value)} />
              <FormField label={t.headline} value={draft[`title_${lang}`]} maxLength={L.title} disabled={!editable} onChange={(e) => set(`title_${lang}`, e.target.value)} />
              <div>
                <label htmlFor={`block-message-${lang}`} className={labelClass}>
                  {t.message}
                </label>
                <textarea
                  id={`block-message-${lang}`}
                  rows={3}
                  maxLength={L.message}
                  value={draft[`message_${lang}`]}
                  disabled={!editable}
                  onChange={(e) => set(`message_${lang}`, e.target.value)}
                  className={inputClass}
                />
              </div>
            </fieldset>
          ))}
          <p className={hintClass}>{t.fallbackHint}</p>

          <fieldset className={fieldsetClass}>
            <legend className={legendClass}>{t.imageTitle}</legend>
            {imageUrl && !imageError ? (
              // Libovolná externí URL, next/image by vyžadoval seznam povolených domén.
              // eslint-disable-next-line @next/next/no-img-element
              <img src={imageUrl} alt={draft.image_alt_cs} referrerPolicy="no-referrer" className="max-h-40 rounded-xl border-2 border-black dark:border-white" />
            ) : null}
            {editable ? (
              <div className="flex flex-wrap gap-2">
                <label className={`${smallButtonClass} cursor-pointer focus-within:ring-2 focus-within:ring-green-500`}>
                  <Upload size={14} aria-hidden="true" />
                  {uploading ? t.imageUploading : t.imageUpload}
                  <input type="file" accept={IMAGE_MIME_TYPES.join(',')} className="sr-only" disabled={uploading} onChange={upload} />
                </label>
                {draft.image_url ? (
                  <button type="button" onClick={() => set('image_url', null)} className={dangerButtonClass}>
                    <Trash2 size={14} aria-hidden="true" />
                    {t.imageRemove}
                  </button>
                ) : null}
              </div>
            ) : null}
            <p className={hintClass}>{t.imageHint}</p>
            <FormField label={t.imageUrl} type="url" value={draft.image_url ?? ''} maxLength={L.url} disabled={!editable} error={imageError} onChange={(e) => set('image_url', e.target.value || null)} />
            <FormField label={t.imageAltCs} value={draft.image_alt_cs} maxLength={L.alt} disabled={!editable} onChange={(e) => set('image_alt_cs', e.target.value)} />
            <FormField label={t.imageAltEn} value={draft.image_alt_en} maxLength={L.alt} disabled={!editable} onChange={(e) => set('image_alt_en', e.target.value)} />
          </fieldset>

          <fieldset className={fieldsetClass}>
            <legend className={legendClass}>{t.buttonsTitle}</legend>
            {draft.buttons.length === 0 ? <p className={hintClass}>{t.buttonsEmpty}</p> : null}
            {draft.buttons.map((button, index) => (
              <div key={button.id} role="group" aria-label={fmt(t.buttonNumber, { number: index + 1 })} className="space-y-3 border-b border-stone-200 pb-4 dark:border-stone-800">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-bold text-black dark:text-white">{fmt(t.buttonNumber, { number: index + 1 })}</p>
                  {editable ? (
                    <div className="flex gap-1">
                      <button type="button" onClick={() => move(index, -1)} disabled={index === 0} aria-label={t.moveUp} className={smallButtonClass}>
                        <ArrowUp size={14} aria-hidden="true" />
                      </button>
                      <button type="button" onClick={() => move(index, 1)} disabled={index === draft.buttons.length - 1} aria-label={t.moveDown} className={smallButtonClass}>
                        <ArrowDown size={14} aria-hidden="true" />
                      </button>
                      <button type="button" onClick={() => set('buttons', draft.buttons.filter((_, i) => i !== index))} aria-label={t.remove} className={dangerButtonClass}>
                        <Trash2 size={14} aria-hidden="true" />
                      </button>
                    </div>
                  ) : null}
                </div>
                <FormField
                  label={t.buttonLabelCs}
                  value={button.label_cs}
                  maxLength={L.label}
                  disabled={!editable}
                  error={submitted && !button.label_cs.trim() ? t.labelRequired : null}
                  onChange={(e) => setButton(index, { label_cs: e.target.value })}
                />
                <FormField label={t.buttonLabelEn} value={button.label_en} maxLength={L.label} disabled={!editable} onChange={(e) => setButton(index, { label_en: e.target.value })} />
                <FormField
                  label={t.buttonUrl}
                  value={button.url}
                  maxLength={L.url}
                  disabled={!editable}
                  error={(submitted || button.url) && !isSafeButtonUrl(button.url.trim()) ? t.invalidUrl : null}
                  onChange={(e) => setButton(index, { url: e.target.value })}
                />
                <div>
                  <label htmlFor={`block-variant-${button.id}`} className={labelClass}>
                    {t.buttonStyle}
                  </label>
                  <select
                    id={`block-variant-${button.id}`}
                    value={button.variant}
                    disabled={!editable}
                    onChange={(e) => setButton(index, { variant: e.target.value === 'secondary' ? 'secondary' : 'primary' })}
                    className={inputClass}
                  >
                    <option value="primary">{t.buttonPrimary}</option>
                    <option value="secondary">{t.buttonSecondary}</option>
                  </select>
                </div>
              </div>
            ))}
            <p className={hintClass}>{t.buttonUrlHint}</p>
            {editable ? (
              <button type="button" onClick={addButton} disabled={draft.buttons.length >= L.buttons} className={smallButtonClass}>
                <Plus size={14} aria-hidden="true" />
                {t.buttonAdd}
              </button>
            ) : null}
          </fieldset>

          {editable ? (
            <button type="submit" disabled={saving || uploading} className={primaryButtonClass}>
              <Save size={16} aria-hidden="true" />
              {saving ? admin.settings.saving : admin.settings.save}
            </button>
          ) : null}
        </form>

        <div className={`space-y-3 xl:self-start ${draft.allow_ip_request ? '' : 'xl:sticky xl:top-24'}`}>
          <p className={labelClass}>{t.previewTitle}</p>
          <div className="flex flex-wrap justify-between gap-2">
            {toggleGroup<BlockPageLang>(t.previewLanguage, previewLang, [['cs', 'CS'], ['en', 'EN']], setPreviewLang)}
            {toggleGroup<'light' | 'dark'>(t.previewTheme, previewTheme, [['light', t.previewLight], ['dark', t.previewDark]], setPreviewTheme)}
          </div>
          <iframe title={t.previewTitle} sandbox="" srcDoc={previewHtml} className={`${draft.allow_ip_request ? 'h-[72rem]' : 'h-[36rem]'} w-full rounded-2xl border-2 border-black dark:border-white`} />
        </div>
      </div>
    </div>
  );
}
