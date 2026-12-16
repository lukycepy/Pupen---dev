/** Vstupenky a průkaz uložené v zařízení pro čtení bez signálu (DEV-008). Maže se při odhlášení. */
export const OFFLINE_KEY = 'pupen_offline';
export type OfflineItem = { url: string; title: string; image: string; savedAt: number };

export function readOffline(): OfflineItem[] {
  try {
    const list = JSON.parse(localStorage.getItem(OFFLINE_KEY) ?? '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export function keepOffline(item: Omit<OfflineItem, 'savedAt'>): void {
  try {
    const list = [{ ...item, savedAt: Date.now() }, ...readOffline().filter((i) => i.url !== item.url)].slice(0, 12);
    localStorage.setItem(OFFLINE_KEY, JSON.stringify(list));
  } catch {
    /* plné úložiště: offline kopie prostě nebude */
  }
}
