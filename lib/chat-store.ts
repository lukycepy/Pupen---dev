/** Úložiště klíče v prohlížeči (IndexedDB) a zapamatované otisky protistran. */
export type Identity = { publicKey: string; key: CryptoKey };

function db(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('pupen-chat', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('keys');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function store<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const base = await db();
  return new Promise((resolve, reject) => {
    const req = run(base.transaction('keys', mode).objectStore('keys'));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
export const loadIdentity = (userId: string) => store<Identity | undefined>('readonly', (s) => s.get(userId) as IDBRequest<Identity | undefined>);
export const saveIdentity = (userId: string, identity: Identity) => store('readwrite', (s) => s.put(identity, userId));

/** Vrací true, když se klíč protistrany od minula změnil (možná podvržený). */
export function keyChanged(userId: string, publicKey: string): boolean {
  const name = `pupen_chat_pin_${userId}`;
  const known = window.localStorage.getItem(name);
  if (!known) window.localStorage.setItem(name, publicKey);
  return !!known && known !== publicKey;
}
export const trustKey = (userId: string, publicKey: string) => window.localStorage.setItem(`pupen_chat_pin_${userId}`, publicKey);
