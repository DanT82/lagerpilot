/**
 * Datenhaltung der App.
 *   base   = letzter bekannter Serverstand (auf dem Gerät zwischengespeichert)
 *   outbox = eigene Änderungen, die der Server noch nicht bestätigt hat
 *   view   = base + outbox, das sieht der Benutzer sofort
 * Jede Änderung liegt auf dem Gerät, BEVOR sie als gespeichert gemeldet wird.
 */
import { DEFAULT_SETTINGS, emptyData, type AppData } from '../core/types.ts';
import { applyOp, makeOp, OpError, type NewOp, type Op } from '../core/ops.ts';
import { demoData } from '../core/demo.ts';

export interface Remote {
  load(): Promise<AppData>;
  /** wirft RemoteError bei fachlicher Ablehnung, sonst beliebigen Fehler (= Verbindung) */
  send(op: Op): Promise<void>;
  subscribe(cb: () => void): () => void;
}
export class RemoteError extends Error {
  code: 'conflict' | 'invalid' | 'denied';
  constructor(code: 'conflict' | 'invalid' | 'denied', msg: string) {
    super(msg);
    this.code = code;
  }
}
export interface Cache {
  get<T>(k: string): Promise<T | undefined>;
  set(k: string, v: unknown): Promise<void>;
  del(k: string): Promise<void>;
  list<T>(prefix: string): Promise<T[]>;
}
export interface Blocked {
  op: Op;
  code: 'conflict' | 'invalid' | 'denied';
  message: string;
}
export interface StoreState {
  data: AppData;
  ready: boolean;
  pending: number;
  offline: boolean;
  blocked: Blocked | null;
}
interface Queued {
  key: string;
  op: Op;
}

const fill = (d: AppData): AppData => ({ ...emptyData(), ...d, settings: { ...DEFAULT_SETTINGS, ...d.settings } });

export class Store {
  state: StoreState = { data: emptyData(), ready: false, pending: 0, offline: false, blocked: null };
  private base: AppData = emptyData();
  private outbox: Queued[] = [];
  private subs = new Set<() => void>();
  private flushing: Promise<void> | null = null;
  private again = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private seq = 0;
  private stop: (() => void) | null = null;
  private closed = false;
  readonly ns: string;
  user: string;
  private cache: Cache;
  private remote: Remote | null;

  /** remote = null: Demomodus, alles bleibt auf diesem Gerät. */
  constructor(ns: string, user: string, cache: Cache, remote: Remote | null) {
    this.ns = ns;
    this.user = user;
    this.cache = cache;
    this.remote = remote;
  }
  get demo() {
    return !this.remote;
  }
  subscribe = (f: () => void) => {
    this.subs.add(f);
    return () => this.subs.delete(f);
  };
  getState = () => this.state;
  private emit(p: Partial<StoreState> = {}) {
    let data = this.base;
    for (const q of this.outbox) {
      try {
        data = applyOp(data, q.op);
      } catch {
        /* passt nicht mehr zum Serverstand; wird beim Senden als Konflikt gemeldet */
      }
    }
    this.state = { ...this.state, ...p, data, pending: this.outbox.length };
    this.subs.forEach((f) => f());
  }

  async init() {
    const cached = await this.cache.get<AppData>(`base:${this.ns}`);
    if (!this.remote) {
      this.base = cached ? fill(cached) : demoData();
      this.emit({ ready: true });
      return;
    }
    this.outbox = await this.cache.list<Queued>(`op:${this.ns}:`);
    if (cached) {
      this.base = fill(cached);
      this.emit({ ready: true });
    }
    await this.refresh();
    this.emit({ ready: true });
    this.stop = this.remote.subscribe(() => void this.sync());
    if (typeof addEventListener === 'function') {
      addEventListener('online', this.sync);
      document.addEventListener('visibilitychange', this.onVisible);
    }
    void this.sync();
  }
  dispose() {
    this.closed = true;
    this.stop?.();
    clearTimeout(this.timer);
    if (typeof removeEventListener === 'function') {
      removeEventListener('online', this.sync);
      document.removeEventListener('visibilitychange', this.onVisible);
    }
  }
  private onVisible = () => {
    if (document.visibilityState === 'visible') void this.sync();
  };

  private async refresh(): Promise<boolean> {
    if (!this.remote) return true;
    try {
      const d = fill(await this.remote.load());
      this.base = d;
      this.emit({ offline: false });
      await this.cache.set(`base:${this.ns}`, d);
      return true;
    } catch {
      this.emit({ offline: true });
      return false;
    }
  }

  /** Änderung prüfen, auf dem Gerät sichern, anzeigen, im Hintergrund senden. */
  async dispatch(n: NewOp): Promise<Op> {
    const op = makeOp(n, this.user);
    applyOp(this.state.data, op); // wirft OpError, wenn unzulässig
    if (!this.remote) {
      const next = applyOp(this.base, op);
      await this.cache.set(`base:${this.ns}`, next);
      this.base = next;
      this.emit();
      return op;
    }
    const key = `op:${this.ns}:${String(Date.now()).padStart(15, '0')}:${String(this.seq++).padStart(5, '0')}:${op.id.slice(0, 8)}`;
    const q = { key, op };
    await this.cache.set(key, q);
    this.outbox.push(q);
    this.emit();
    void this.sync();
    return op;
  }

  sync = (): Promise<void> => {
    if (!this.remote || this.closed) return Promise.resolve();
    if (this.flushing) {
      this.again = true;
      return this.flushing;
    }
    clearTimeout(this.timer);
    this.flushing = this.flush().finally(() => {
      this.flushing = null;
      if (this.again && !this.closed) {
        this.again = false;
        void this.sync();
      }
    });
    return this.flushing;
  };
  private async flush() {
    while (this.outbox.length && !this.state.blocked) {
      const q = this.outbox[0];
      try {
        await this.remote!.send(q.op);
      } catch (e) {
        if (e instanceof RemoteError) {
          await this.refresh();
          this.emit({ blocked: { op: q.op, code: e.code, message: e.message } });
          return;
        }
        this.emit({ offline: true });
        this.timer = setTimeout(this.sync, 5000);
        return;
      }
      try {
        this.base = applyOp(this.base, q.op);
      } catch {
        /* der folgende Abruf bringt den echten Stand */
      }
      this.outbox = this.outbox.filter((x) => x !== q);
      await this.cache.del(q.key);
      this.emit({ offline: false });
    }
    if (!(await this.refresh())) this.timer = setTimeout(this.sync, 15000);
  }

  /** Entscheidung bei Konflikt: eigene Fassung durchsetzen oder verwerfen. */
  async resolveBlocked(force: boolean) {
    const b = this.state.blocked;
    if (!b) return;
    const i = this.outbox.findIndex((q) => q.op.id === b.op.id);
    const q = this.outbox[i];
    if (q && force) {
      const op = rebase(q.op, this.base);
      this.outbox[i] = { ...q, op };
      await this.cache.set(q.key, this.outbox[i]);
    } else if (q) {
      this.outbox.splice(i, 1);
      await this.cache.del(q.key);
    }
    this.emit({ blocked: null });
    await this.sync();
  }

  async resetDemo() {
    if (this.remote) return;
    this.base = demoData();
    await this.cache.set(`base:${this.ns}`, this.base);
    this.emit();
  }
  async emptyDemo() {
    if (this.remote) return;
    this.base = emptyData();
    await this.cache.set(`base:${this.ns}`, this.base);
    this.emit();
  }
}

function rebase(op: Op, base: AppData): Op {
  if (op.kind === 'book') return { ...op, expected: null };
  if (op.kind === 'rolli') return { ...op, expected: base.rollis[op.row.id]?.version ?? 0 };
  if (op.kind === 'article') return { ...op, row: { ...op.row, version: base.articles[op.row.id]?.version ?? 0 } };
  if (op.kind === 'articles') return { ...op, rows: op.rows.map((r) => ({ ...r, version: base.articles[r.id]?.version ?? 0 })) };
  return op;
}
export { OpError };
