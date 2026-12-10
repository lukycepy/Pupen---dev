'use client';

import React, { useState } from 'react';
import { Lock } from 'lucide-react';

export default function LinkPasswordForm({ slug, title }: { slug: string; title?: string | null }) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/links/unlock', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug, password }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.url) throw new Error(json?.error || 'Nesprávné heslo.');
      window.location.assign(String(json.url));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Chyba');
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-5">
      <div className="mx-auto h-14 w-14 rounded-2xl border-2 border-green-600 bg-green-50 text-green-700 flex items-center justify-center">
        <Lock size={26} />
      </div>
      <h1 className="text-2xl font-black text-black dark:text-white">{title || 'Chráněný odkaz'}</h1>
      <p className="text-stone-500 font-medium">Odkaz je chráněný heslem. / This link is password protected.</p>
      <input
        type="password"
        autoFocus
        autoComplete="off"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        aria-label="Heslo / Password"
        placeholder="Heslo / Password"
        className="w-full rounded-2xl border-2 border-black dark:border-white bg-white dark:bg-black px-5 py-4 font-bold text-black dark:text-white outline-none focus:ring-2 focus:ring-green-500"
      />
      {error ? <div className="text-sm font-bold text-red-600" role="alert">{error}</div> : null}
      <button
        type="submit"
        disabled={busy || !password}
        className="w-full rounded-2xl bg-green-600 px-6 py-4 font-black text-white hover:bg-green-700 transition disabled:opacity-50"
      >
        {busy ? 'Ověřuji…' : 'Pokračovat / Continue'}
      </button>
    </form>
  );
}
