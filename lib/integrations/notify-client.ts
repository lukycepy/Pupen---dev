'use client';

import { authJson } from '@/lib/http/auth-fetch';

/** Po publikaci v adminu požádá server o rozeslání webhooků (server ověří stav a deduplikuje). */
export function notifyPublished(kind: 'event' | 'news', id: string | null | undefined) {
  if (!id) return;
  void authJson('/api/admin/integrations/dispatch', { method: 'POST', json: { kind, id } }).catch(() => {});
}
