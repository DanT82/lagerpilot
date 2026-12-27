/** Kleiner Gerätespeicher (IndexedDB). Ohne Zugriff darauf wird im Arbeitsspeicher gehalten. */
const mem = new Map<string, unknown>();
let dbp: Promise<IDBDatabase | null> | null = null;

function open(): Promise<IDBDatabase | null> {
  dbp ??= new Promise((res) => {
    try {
      const r = indexedDB.open('lagerpilot', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('kv');
      r.onsuccess = () => res(r.result);
      r.onerror = () => res(null);
      r.onblocked = () => res(null);
    } catch {
      res(null);
    }
  });
  return dbp;
}
async function tx<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>, fallback: () => T): Promise<T> {
  const db = await open();
  if (!db) return fallback();
  return new Promise((res, rej) => {
    const t = db.transaction('kv', mode);
    const q = f(t.objectStore('kv'));
    // Erst nach Abschluss der Transaktion gilt der Wert als gespeichert.
    t.oncomplete = () => res(q.result);
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error);
  });
}
const range = (p: string) => IDBKeyRange.bound(p, p + '\uffff');
export const kv = {
  get: <T>(k: string) => tx<T | undefined>('readonly', (s) => s.get(k), () => mem.get(k) as T | undefined),
  set: (k: string, v: unknown) => tx<unknown>('readwrite', (s) => s.put(v, k) as IDBRequest<unknown>, () => (mem.set(k, v), undefined)).then(() => {}),
  del: (k: string) => tx<unknown>('readwrite', (s) => s.delete(k) as IDBRequest<unknown>, () => (mem.delete(k), undefined)).then(() => {}),
  list: <T>(prefix: string) =>
    tx<T[]>('readonly', (s) => s.getAll(range(prefix)), () => [...mem.keys()].filter((k) => k.startsWith(prefix)).sort().map((k) => mem.get(k) as T)),
  clear: (prefix: string) =>
    tx<unknown>('readwrite', (s) => s.delete(range(prefix)) as IDBRequest<unknown>, () => ([...mem.keys()].filter((k) => k.startsWith(prefix)).forEach((k) => mem.delete(k)), undefined)).then(() => {}),
};
