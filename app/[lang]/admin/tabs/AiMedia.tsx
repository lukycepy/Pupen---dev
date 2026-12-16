'use client';

import React, { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { inputClass, labelClass, smallButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary } from '@/app/context/DictionaryContext';
import { useToast } from '@/app/context/ToastContext';
import { authFetch } from '@/lib/auth-fetch';
import { useAdminErrorMessage } from '../useAdminErrorMessage';
import { EditorCard } from './editor';

type Caps = { vision: boolean; embed: boolean; stt: boolean; image: boolean };
type Hit = { title: string; url: string; text: string };
const TASKS = ['alt', 'tags', 'equipment', 'product', 'receipt', 'dates'] as const;

/** Nástroje nad fotkami, zvukem a vektory; zobrazí se jen ty, pro které je nastavený model. */
export default function AiMedia({ canRun }: { canRun: boolean }) {
  const t = useDictionary().admin.aiMedia;
  const errorMessage = useAdminErrorMessage();
  const { showToast } = useToast();
  const caps = useQuery({ queryKey: ['admin', 'ai', 'media'], queryFn: () => authFetch<Caps>('/api/admin/ai/media') });
  const [output, setOutput] = useState('');
  const [busy, setBusy] = useState(false);
  const [recording, setRecording] = useState(false);
  const [hits, setHits] = useState<Hit[] | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const c = caps.data;
  if (!c) return null;
  const fail = (e: unknown) => showToast(errorMessage(e), 'error');

  const run = async (body: BodyInit) => {
    setBusy(true);
    setOutput('');
    try {
      const { id } = await authFetch<{ id: string }>('/api/admin/ai/media', { method: 'POST', body });
      for (let i = 0; i < 120; i++) {
        const job = await authFetch<{ status: string; output: string }>(`/api/admin/ai?job=${id}`);
        if (job.status === 'done') return setOutput(job.output);
        if (job.status === 'error') break;
        await new Promise((r) => setTimeout(r, 2500));
      }
      showToast(t.failed, 'error');
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };
  const upload = (task: string, file: Blob, name: string) => {
    const form = new FormData();
    form.set('task', task);
    form.set('file', file, name);
    void run(form);
  };
  const record = async () => {
    if (recording) return recorder.current?.stop();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const parts: Blob[] = [];
      const media = new MediaRecorder(stream);
      media.ondataavailable = (e) => parts.push(e.data);
      media.onstop = () => {
        stream.getTracks().forEach((track) => track.stop());
        setRecording(false);
        upload('audio', new Blob(parts, { type: media.mimeType }), 'poznamka.webm');
      };
      recorder.current = media;
      media.start();
      setRecording(true);
    } catch {
      showToast(t.noMic, 'error');
    }
  };
  const off = !canRun || busy;

  return (
    <EditorCard title={t.title} hint={t.hint}>
      {!c.vision && !c.stt && !c.image && !c.embed ? <p className="text-sm font-medium text-black dark:text-white">{t.none}</p> : null}
      {c.vision ? (
        <>
          <div className="grid gap-2 sm:grid-cols-2">
            {TASKS.map((task) => (
              <label key={task} className={labelClass}>{t.tasks[task]}
                <input type="file" accept="image/jpeg,image/png,image/webp" disabled={off} className="block text-sm" onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(task, f, f.name); e.target.value = ''; }} />
              </label>
            ))}
          </div>
          <button type="button" className={smallButtonClass} disabled={off} onClick={() => void run(JSON.stringify({ action: 'gallery' }))}>{t.gallery}</button>
        </>
      ) : null}
      {c.stt ? (
        <div className="flex flex-wrap items-end gap-2">
          <label className={labelClass}>{t.audioFile}<input type="file" accept="audio/*" disabled={off} className="block text-sm" onChange={(e) => { const f = e.target.files?.[0]; if (f) upload('audio', f, f.name); e.target.value = ''; }} /></label>
          <button type="button" aria-pressed={recording} className={smallButtonClass} disabled={off && !recording} onClick={() => void record()}>{recording ? t.stop : t.record}</button>
        </div>
      ) : null}
      {c.image ? (
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); void run(JSON.stringify({ action: 'image', prompt: new FormData(e.currentTarget).get('prompt') })); }}>
          <label className={labelClass}>{t.imagePrompt}<input name="prompt" required minLength={3} maxLength={500} className={inputClass} /></label>
          <button type="submit" className={smallButtonClass} disabled={off}>{t.generate}</button>
        </form>
      ) : null}
      {c.embed ? (
        <>
          <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); void authFetch<{ hits: Hit[] }>('/api/admin/ai/media', { method: 'POST', body: JSON.stringify({ action: 'search', query: new FormData(e.currentTarget).get('query') }) }).then((r) => setHits(r.hits)).catch(fail); }}>
            <label className={labelClass}>{t.query}<input name="query" required minLength={3} maxLength={300} className={inputClass} /></label>
            <button type="submit" className={smallButtonClass} disabled={!canRun}>{t.search}</button>
            <button type="button" className={smallButtonClass} disabled={off} onClick={() => void run(JSON.stringify({ action: 'reindex' }))}>{t.reindex}</button>
          </form>
          {hits?.map((h, i) => <p key={i} className="text-sm text-black dark:text-white"><strong>{h.url ? <a href={h.url} className="underline">{h.title}</a> : h.title}</strong> {h.text}</p>)}
          {hits && !hits.length ? <p className="text-sm text-black dark:text-white">{t.nothing}</p> : null}
        </>
      ) : null}
      {busy ? <p role="status" className="text-sm font-bold text-black dark:text-white">{t.working}</p> : null}
      {output ? (
        <div className="space-y-2">
          <textarea readOnly value={output} rows={6} aria-label={t.result} className={inputClass} />
          <button type="button" className={smallButtonClass} onClick={() => void authFetch('/api/admin/ai/media', { method: 'POST', body: JSON.stringify({ action: 'task', title: output.split('\n')[0].slice(0, 200), description: output.slice(0, 8000) }) }).then(() => showToast(t.taskCreated, 'success')).catch(fail)}>{t.toTask}</button>
          <p className="text-xs font-bold text-black dark:text-white">{t.verify}</p>
        </div>
      ) : null}
    </EditorCard>
  );
}
