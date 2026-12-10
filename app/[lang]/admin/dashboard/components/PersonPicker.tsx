'use client';

import React, { useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import { authJson } from '@/lib/http/auth-fetch';

type Person = { id: string; email: string | null; first_name: string | null; last_name: string | null };

/** Vyhledání člena přes /api/admin/people (projekty / směny / tým akce). */
export default function PersonPicker({ placeholder, onPick, disabled }: { placeholder: string; onPick: (p: Person) => void; disabled?: boolean }) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<Person[]>([]);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const query = q.trim();
    if (query.length < 2) {
      setResults([]);
      return;
    }
    const timer = setTimeout(() => {
      authJson<{ users: Person[] }>(`/api/admin/people?query=${encodeURIComponent(query)}`)
        .then((r) => {
          setResults(r.users || []);
          setOpen(true);
        })
        .catch(() => setResults([]));
    }, 250);
    return () => clearTimeout(timer);
  }, [q]);

  return (
    <div className="relative">
      <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-300" size={14} aria-hidden />
      <input
        value={q}
        disabled={disabled}
        onChange={(e) => setQ(e.target.value)}
        onFocus={() => results.length && setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        placeholder={placeholder}
        aria-label={placeholder}
        className="w-full bg-stone-50 border border-stone-200 rounded-xl pl-8 pr-3 py-2 text-sm font-bold text-stone-800 outline-none focus:ring-2 focus:ring-green-500"
      />
      {open && results.length ? (
        <ul className="absolute z-20 mt-1 w-full max-h-64 overflow-y-auto rounded-xl border border-stone-200 bg-white shadow-lg">
          {results.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                className="w-full px-3 py-2 text-left text-sm hover:bg-stone-50"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onPick(p);
                  setQ('');
                  setResults([]);
                  setOpen(false);
                }}
              >
                <span className="font-bold text-stone-800">{[p.first_name, p.last_name].filter(Boolean).join(' ') || '—'}</span>
                <span className="ml-2 text-xs text-stone-400">{p.email}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
