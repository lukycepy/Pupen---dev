import { getSupabase } from '@/lib/supabase';

/** Stažení souboru s tokenem přihlášeného (prohlížeč). S `body` se pošle POST s JSON. false = chyba. */
export async function downloadWithAuth(url: string, fallbackName: string, body?: unknown, preview = false): Promise<boolean> {
  // Okno náhledu se musí otevřít ještě v rámci kliknutí, jinak ho prohlížeč zablokuje.
  const tab = preview ? window.open('', '_blank') : null;
  const { data } = await getSupabase().auth.getSession();
  const res = await fetch(url, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${data.session?.access_token ?? ''}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  }).catch(() => null);
  if (!res?.ok) {
    tab?.close();
    return false;
  }
  const href = URL.createObjectURL(await res.blob());
  if (tab) {
    tab.location.href = href;
  } else {
    const name = res.headers.get('Content-Disposition')?.match(/filename\*=UTF-8''([^;]+)/)?.[1];
    const a = document.createElement('a');
    a.href = href;
    a.download = name ? decodeURIComponent(name) : fallbackName;
    a.click();
  }
  setTimeout(() => URL.revokeObjectURL(href), 60_000);
  return true;
}
