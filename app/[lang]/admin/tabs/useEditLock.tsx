'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { smallButtonClass } from '@/app/components/ui/formStyles';
import Notice from '@/app/components/ui/Notice';
import { useDictionary } from '@/app/context/DictionaryContext';
import { authFetch } from '@/lib/auth-fetch';
import { fmt } from '@/lib/format';

type Reply = { ok: boolean; held_by?: string };

/**
 * Zámek úprav (heartbeat 20 s, platnost 60 s). Když záznam upravuje někdo jiný, `blocked` je true a editor se zamkne;
 * superadmin může zámek převzít. Zámek se uvolní při zavření editoru. Selhání sítě editor neblokuje.
 */
export function useEditLock(resource: 'news' | 'events', id: string | undefined, enabled: boolean, isSuperadmin: boolean) {
  const t = useDictionary().admin.editor;
  const [heldBy, setHeldBy] = useState<string | null>(null);

  const call = useCallback(
    async (action: 'acquire' | 'takeover' | 'release') => {
      if (!id) return;
      try {
        const r = await authFetch<Reply>('/api/admin/locks', { method: 'POST', body: JSON.stringify({ resource, id, action }) });
        setHeldBy(r.ok ? null : (r.held_by ?? '?'));
      } catch {
        /* síť nebo oprávnění: editor zůstává použitelný */
      }
    },
    [resource, id],
  );

  useEffect(() => {
    if (!id || !enabled) return;
    void call('acquire');
    const timer = window.setInterval(() => void call('acquire'), 20_000);
    return () => {
      window.clearInterval(timer);
      void call('release');
    };
  }, [id, enabled, call]);

  const notice = heldBy ? (
    <Notice tone="error">
      <span>{fmt(t.lockedBy, { name: heldBy })}</span>{' '}
      {isSuperadmin ? (
        <button type="button" className={smallButtonClass} onClick={() => void call('takeover')}>
          {t.takeover}
        </button>
      ) : null}
    </Notice>
  ) : null;
  return { blocked: heldBy !== null, notice };
}
