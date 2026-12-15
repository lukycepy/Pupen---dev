'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Send } from 'lucide-react';
import FormField from '@/app/components/ui/FormField';
import Notice from '@/app/components/ui/Notice';
import { checkboxClass, primaryButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary } from '@/app/context/DictionaryContext';

/** Dotazník zpětné vazby po akci (EVT-031): hodnocení 1–5, doporučení a komentář. */
export default function FeedbackForm({ token }: { token: string }) {
  const t = useDictionary().ticketPage.feedback;
  const router = useRouter();
  const [rating, setRating] = useState(0);
  const [recommend, setRecommend] = useState(true);
  const [comment, setComment] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'done' | 'error'>('idle');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rating) return;
    setState('sending');
    try {
      const res = await fetch(`/api/public/tickets/${encodeURIComponent(token)}/feedback`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rating, would_recommend: recommend, comment }),
        cache: 'no-store',
      });
      if (res.ok || res.status === 409) {
        setState('done');
        router.refresh();
        return;
      }
      setState('error');
    } catch {
      setState('error');
    }
  };

  if (state === 'done') return <Notice tone="success">{t.thanks}</Notice>;
  return (
    <form onSubmit={submit} className="space-y-4">
      {state === 'error' ? <Notice tone="error">{t.error}</Notice> : null}
      <fieldset>
        <legend className="mb-2 text-sm font-bold text-black dark:text-white">{t.ratingLabel}</legend>
        <div className="flex flex-wrap gap-2">
          {[1, 2, 3, 4, 5].map((n) => (
            <label key={n} className={`cursor-pointer rounded-xl border-2 px-4 py-2 text-sm font-extrabold ${rating === n ? 'border-green-600 bg-green-600 text-white dark:border-green-500 dark:bg-green-500 dark:text-black' : 'border-black text-black dark:border-white dark:text-white'}`}>
              <input type="radio" name="rating" value={n} checked={rating === n} onChange={() => setRating(n)} className="sr-only" />
              {n}
            </label>
          ))}
        </div>
      </fieldset>
      <label className="flex items-start gap-3 text-sm font-bold text-black dark:text-white">
        <input type="checkbox" className={`${checkboxClass} mt-0.5`} checked={recommend} onChange={(e) => setRecommend(e.target.checked)} />
        <span>{t.recommend}</span>
      </label>
      <FormField label={t.comment} value={comment} onChange={(e) => setComment(e.target.value)} maxLength={2000} hint={t.anonymous} />
      <button type="submit" className={primaryButtonClass} disabled={!rating || state === 'sending'}>
        <Send size={16} aria-hidden="true" />
        {state === 'sending' ? t.sending : t.submit}
      </button>
    </form>
  );
}
