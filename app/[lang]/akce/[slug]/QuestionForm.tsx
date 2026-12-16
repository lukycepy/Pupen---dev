'use client';

import React, { useState } from 'react';
import Notice from '@/app/components/ui/Notice';
import { inputClass, labelClass, primaryButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary } from '@/app/context/DictionaryContext';

/** Dotaz pro hosta akce předem (EVT-044). */
export default function QuestionForm({ slug }: { slug: string }) {
  const t = useDictionary().eventsPage.questions;
  const [question, setQuestion] = useState('');
  const [name, setName] = useState('');
  const [website, setWebsite] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const id = React.useId();

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setState('sending');
    try {
      const res = await fetch(`/api/public/events/${slug}/questions`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ question: question.trim(), author_name: name.trim(), website }) });
      if (!res.ok) throw new Error(String(res.status));
      setQuestion('');
      setState('sent');
    } catch {
      setState('error');
    }
  };

  return (
    <form onSubmit={submit} className="space-y-3">
      <div>
        <label htmlFor={`${id}-q`} className={labelClass}>{t.question}</label>
        <textarea id={`${id}-q`} rows={3} minLength={5} maxLength={500} required value={question} onChange={(e) => setQuestion(e.target.value)} className={inputClass} />
      </div>
      <div>
        <label htmlFor={`${id}-n`} className={labelClass}>{t.name}</label>
        <input id={`${id}-n`} maxLength={80} value={name} onChange={(e) => setName(e.target.value)} className={inputClass} />
      </div>
      <input type="text" name="website" tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} className="hidden" aria-hidden="true" />
      {state === 'sent' ? <Notice tone="success">{t.sent}</Notice> : null}
      {state === 'error' ? <Notice tone="error">{t.error}</Notice> : null}
      <button type="submit" className={primaryButtonClass} disabled={state === 'sending'}>{t.send}</button>
    </form>
  );
}
