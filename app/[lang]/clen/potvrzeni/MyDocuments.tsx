'use client';

import React from 'react';
import { useQuery } from '@tanstack/react-query';
import Notice from '@/app/components/ui/Notice';
import { smallButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary } from '@/app/context/DictionaryContext';
import { authFetch } from '@/lib/auth-fetch';
import { linkedInUrl, type Issued } from '@/lib/office';
import { downloadWithAuth } from '@/lib/office-client';

type Data = { issued: (Issued & { verifyUrl: string })[]; files: { id: string; title: string; folder: string }[] };
const card = 'flex flex-wrap items-center justify-between gap-2 rounded-xl border-2 border-black p-3 text-sm font-bold dark:border-white';

export default function MyDocuments() {
  const t = useDictionary().officePage;
  const query = useQuery({ queryKey: ['office', 'my'], queryFn: () => authFetch<Data>('/api/office/my') });
  if (query.isPending) return <p className="text-sm font-bold">{t.loading}</p>;
  if (query.isError) return <Notice tone="error">{t.error}</Notice>;
  const { issued, files } = query.data;
  return (
    <div className="space-y-6">
      <section className="space-y-2">
        {issued.length ? null : <p className="text-sm font-bold">{t.empty}</p>}
        {issued.map((d) => (
          <div key={d.id} className={card}>
            <span>{d.title} · {d.number} {d.revoked_at ? `· ${t.states.revoked}` : ''}</span>
            {d.revoked_at ? null : (
              <span className="flex flex-wrap gap-2">
                <button type="button" className={smallButtonClass} onClick={() => void downloadWithAuth(`/api/office/download?issued=${d.id}`, `${d.number}.pdf`)}>PDF</button>
                <a href={linkedInUrl(d, d.verifyUrl)} target="_blank" rel="noopener noreferrer" className={smallButtonClass}>{t.linkedIn}</a>
              </span>
            )}
          </div>
        ))}
      </section>
      {files.length ? (
        <section className="space-y-2">
          <h2 className="text-xl font-extrabold">{t.files}</h2>
          {files.map((f) => (
            <div key={f.id} className={card}>
              <span>{f.folder ? `${f.folder} / ` : ''}{f.title}</span>
              <button type="button" className={smallButtonClass} onClick={() => void downloadWithAuth(`/api/office/download?file=${f.id}`, f.title)}>{t.download}</button>
            </div>
          ))}
        </section>
      ) : null}
    </div>
  );
}
