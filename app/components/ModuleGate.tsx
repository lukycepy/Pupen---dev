'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Lock } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import type { ModuleVisibility } from '@/lib/site/modules';

/** Brána pro moduly v režimu „Jen členové“: obsah vykreslí jen přihlášenému členovi (nebo adminovi). */
export default function ModuleGate({ visibility, lang, children }: { visibility: ModuleVisibility; lang: string; children: React.ReactNode }) {
  const [state, setState] = useState<'loading' | 'ok' | 'denied'>(visibility === 'members_only' ? 'loading' : 'ok');

  useEffect(() => {
    if (visibility !== 'members_only') return;
    let alive = true;
    (async () => {
      try {
        const { data } = await supabase.auth.getSession();
        const uid = data.session?.user?.id;
        if (!uid) return alive && setState('denied');
        const prof = await supabase.from('profiles').select('is_member, is_admin').eq('id', uid).maybeSingle();
        const p = (prof.data || {}) as { is_member?: boolean; is_admin?: boolean };
        if (alive) setState(p.is_member || p.is_admin ? 'ok' : 'denied');
      } catch {
        if (alive) setState('denied');
      }
    })();
    return () => {
      alive = false;
    };
  }, [visibility]);

  if (state === 'ok') return <>{children}</>;
  if (state === 'loading') return <div className="min-h-[50vh]" aria-busy="true" />;
  const en = lang === 'en';
  return (
    <div className="mx-auto flex min-h-[60vh] max-w-lg flex-col items-center justify-center gap-4 px-6 text-center">
      <div className="rounded-2xl bg-green-100 p-4 text-green-700 dark:bg-green-950 dark:text-green-400"><Lock size={28} aria-hidden="true" /></div>
      <h1 className="text-2xl font-black text-stone-900 dark:text-white">{en ? 'Members only' : 'Jen pro členy'}</h1>
      <p className="text-stone-600 dark:text-stone-300">{en ? 'This section is available to signed-in Pupen members.' : 'Tato sekce je dostupná přihlášeným členům spolku Pupen.'}</p>
      <Link href={`/${lang}/login`} className="rounded-2xl bg-green-600 px-6 py-3 text-sm font-black uppercase tracking-widest text-white hover:bg-green-700">
        {en ? 'Sign in' : 'Přihlásit se'}
      </Link>
    </div>
  );
}
