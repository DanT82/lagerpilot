/**
 * Alle Änderungen am Datenbestand. Reine Funktionen ohne Netzwerk und ohne KI.
 * Dieselben Regeln stehen serverseitig in supabase/migrations (Funktion apply_op).
 */
import { emptyData, sum, uid, type AppData, type Article, type CheckLine, type CountRun, type OpenPosition, type Recording, type RecordingMode, type Rolli, type RunSnapshot, type Settings } from './types.ts';

export type Op = { id: string; at: string; by: string } & (
  | { kind: 'article'; row: Article }
  | { kind: 'articles'; rows: Article[] }
  | { kind: 'articles_delete'; ids: string[] }
  | { kind: 'rolli'; row: Omit<Rolli, 'items' | 'countedAt' | 'countedBy'>; expected: number }
  | { kind: 'rolli_delete'; rolliId: string; deleted: boolean }
  | {
      kind: 'book';
      rolliId: string;
      mode: Exclude<RecordingMode, 'move'>;
      /** genannte Mengen; bei add addieren, sonst absolut */
      lines: Record<string, number>;
      transcript: string;
      durationSec: number;
      open: OpenPosition[];
      /** erwartete Rolli-Version; null = bewusst ohne Prüfung */
      expected: number | null;
    }
  | { kind: 'move'; fromId: string; toId: string; articleId: string; qty: number }
  | { kind: 'open_resolve'; openId: string; articleId: string | null; qty: number }
  | { kind: 'run_start'; run: CountRun }
  | { kind: 'run_finish'; runId: string }
  | { kind: 'run_cancel'; runId: string }
  | { kind: 'check_start'; checkId: string; title: string; lines: CheckLine[] }
  | { kind: 'check_line'; checkId: string; line: CheckLine }
  | { kind: 'check_finish'; checkId: string }
  | { kind: 'settings'; settings: Settings }
);
export type OpKind = Op['kind'];
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
export type NewOp = DistributiveOmit<Op, 'id' | 'at' | 'by'>;

export class OpError extends Error {
  code: 'conflict' | 'invalid';
  constructor(code: 'conflict' | 'invalid', msg: string) {
    super(msg);
    this.code = code;
  }
}

export const makeOp = (op: NewOp, by: string): Op => ({ ...op, id: uid(), at: new Date().toISOString(), by }) as Op;

const clean = (items: Record<string, number>): Record<string, number> => {
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(items)) {
    if (!Number.isInteger(v) || v < 0) throw new OpError('invalid', 'Mengen müssen ganze Zahlen ab 0 sein.');
    if (v > 0) out[k] = v;
  }
  return out;
};

export function resultingItems(current: Record<string, number>, mode: RecordingMode, lines: Record<string, number>): Record<string, number> {
  if (mode === 'clear') return {};
  if (mode === 'full' || mode === 'restore') return clean(lines);
  const next = { ...current };
  for (const [id, q] of Object.entries(lines)) next[id] = mode === 'add' ? (next[id] ?? 0) + q : q;
  return clean(next);
}

export function applyOp(d: AppData, op: Op): AppData {
  // Doppelte Zustellung derselben Aufnahme ist wirkungslos.
  if ((op.kind === 'book' || op.kind === 'move' || op.kind === 'open_resolve') && d.recordings.some((r) => r.id === op.id || r.id === op.id + ':b')) return d;
  const live = (id: string): Rolli => {
    const r = d.rollis[id];
    if (!r) throw new OpError('invalid', 'Rolli nicht gefunden.');
    return r;
  };
  const rec = (r: Rolli, mode: RecordingMode, lines: Record<string, number>, after: Record<string, number>, extra: Partial<Recording> = {}): Recording => ({
    id: op.id, rolliId: r.id, rolliNumber: r.number, mode, lines, after, transcript: '', durationSec: 0, createdAt: op.at, by: op.by, ...extra,
  });
  switch (op.kind) {
    case 'article':
    case 'articles': {
      const articles = { ...d.articles };
      for (const row of op.kind === 'article' ? [op.row] : op.rows) {
        const cur = articles[row.id];
        if (cur && cur.version !== row.version) throw new OpError('conflict', `„${row.brand} ${row.name}“ wurde inzwischen geändert.`);
        articles[row.id] = { ...row, version: row.version + 1, updatedAt: op.at };
      }
      return { ...d, articles };
    }
    case 'articles_delete': {
      const articles = { ...d.articles };
      for (const id of op.ids) {
        const a = articles[id];
        if (!a) continue;
        // Mit Bestand oder Historie nur ausblenden, damit alte Aufnahmen lesbar bleiben
        if (articleInUse(d, id)) articles[id] = { ...a, active: false, version: a.version + 1, updatedAt: op.at };
        else delete articles[id];
      }
      return { ...d, articles };
    }
    case 'rolli': {
      const cur = d.rollis[op.row.id];
      if (cur && cur.version !== op.expected) throw new OpError('conflict', `Rolli ${cur.number} wurde inzwischen geändert.`);
      if (Object.values(d.rollis).some((r) => r.id !== op.row.id && !r.deletedAt && r.number === op.row.number)) throw new OpError('invalid', `Rolli ${op.row.number} gibt es schon.`);
      const base = cur ?? { items: {}, countedAt: null, countedBy: null };
      return { ...d, rollis: { ...d.rollis, [op.row.id]: { ...base, ...op.row, version: (cur?.version ?? 0) + 1, updatedAt: op.at } } };
    }
    case 'rolli_delete': {
      const r = live(op.rolliId);
      if (!op.deleted && Object.values(d.rollis).some((x) => x.id !== r.id && !x.deletedAt && x.number === r.number)) throw new OpError('invalid', `Rolli ${r.number} gibt es schon.`);
      return { ...d, rollis: { ...d.rollis, [r.id]: { ...r, deletedAt: op.deleted ? op.at : null, version: r.version + 1, updatedAt: op.at } } };
    }
    case 'book': {
      const r = live(op.rolliId);
      if (r.deletedAt) throw new OpError('invalid', 'Dieser Rolli wurde gelöscht.');
      // Addieren ist immer verträglich; Ersetzen und Korrigieren nur auf bekanntem Stand.
      if (op.mode !== 'add' && op.expected !== null && op.expected !== r.version)
        throw new OpError('conflict', `Rolli ${r.number} wurde inzwischen von ${lastBy(d, r.id)} geändert.`);
      const items = resultingItems(r.items, op.mode, op.lines);
      const counted = op.mode === 'full' || op.mode === 'clear';
      const open = { ...d.open };
      // Eine Neuaufnahme ersetzt auch alte offene Positionen dieses Rollis.
      if (op.mode === 'full' || op.mode === 'clear' || op.mode === 'restore') for (const o of Object.values(open)) if (o.rolliId === r.id) delete open[o.id];
      for (const o of op.open) open[o.id] = o;
      const next: Rolli = { ...r, items, version: r.version + 1, updatedAt: op.at, status: 'done', ...(counted ? { countedAt: op.at, countedBy: op.by } : {}) };
      return { ...d, open, rollis: { ...d.rollis, [r.id]: next }, recordings: [...d.recordings, rec(r, op.mode, op.lines, items, { transcript: op.transcript, durationSec: op.durationSec })] };
    }
    case 'move': {
      const a = live(op.fromId);
      const b = live(op.toId);
      const have = a.items[op.articleId] ?? 0;
      if (a.id === b.id || b.deletedAt || !Number.isInteger(op.qty) || op.qty <= 0) throw new OpError('invalid', 'Verschieben nicht möglich.');
      if (have < op.qty) throw new OpError('conflict', `Auf Rolli ${a.number} sind nur noch ${have} Stück hinterlegt.`);
      const ai = clean({ ...a.items, [op.articleId]: have - op.qty });
      const bi = clean({ ...b.items, [op.articleId]: (b.items[op.articleId] ?? 0) + op.qty });
      const line = { [op.articleId]: op.qty };
      return {
        ...d,
        rollis: { ...d.rollis, [a.id]: { ...a, items: ai, version: a.version + 1, updatedAt: op.at }, [b.id]: { ...b, items: bi, version: b.version + 1, updatedAt: op.at } },
        recordings: [...d.recordings, rec(a, 'move', line, ai, { transcript: `Verschoben nach Rolli ${b.number}` }), rec(b, 'move', line, bi, { id: op.id + ':b', transcript: `Verschoben von Rolli ${a.number}` })],
      };
    }
    case 'open_resolve': {
      const o = d.open[op.openId];
      if (!o) return d;
      const open = { ...d.open };
      delete open[o.id];
      if (!op.articleId) return { ...d, open };
      const r = live(o.rolliId);
      const mode = o.mode === 'correct' ? 'correct' : 'add';
      const lines = { [op.articleId]: op.qty };
      const items = resultingItems(r.items, mode, lines);
      return { ...d, open, rollis: { ...d.rollis, [r.id]: { ...r, items, version: r.version + 1, updatedAt: op.at } }, recordings: [...d.recordings, rec(r, mode, lines, items, { transcript: `Geklärt: „${o.raw}“` })] };
    }
    case 'run_start': {
      if (Object.values(d.runs).some((r) => !r.completedAt && r.scope === op.run.scope)) throw new OpError('invalid', 'Dieser Zähldurchgang läuft bereits.');
      return { ...d, runs: { ...d.runs, [op.run.id]: { ...op.run, startedAt: op.at, startedBy: op.by, completedAt: null, snapshot: null } } };
    }
    case 'run_cancel': {
      const runs = { ...d.runs };
      if (!runs[op.runId]?.completedAt) delete runs[op.runId];
      return { ...d, runs };
    }
    case 'run_finish': {
      const run = d.runs[op.runId];
      if (!run || run.completedAt) return d;
      const p = runProgress(d, run);
      if (p.missing.length) throw new OpError('invalid', `Es fehlen noch ${p.missing.length} Rollis.`);
      return { ...d, runs: { ...d.runs, [run.id]: { ...run, completedAt: op.at, snapshot: snapshot(d, run.scope) } } };
    }
    case 'check_start':
      return { ...d, checks: { ...d.checks, [op.checkId]: { id: op.checkId, title: op.title, startedAt: op.at, by: op.by, completedAt: null, lines: Object.fromEntries(op.lines.map((l) => [l.articleId, l])) } } };
    case 'check_line': {
      const c = d.checks[op.checkId];
      if (!c) throw new OpError('invalid', 'Kontrolle nicht gefunden.');
      return { ...d, checks: { ...d.checks, [c.id]: { ...c, lines: { ...c.lines, [op.line.articleId]: op.line } } } };
    }
    case 'check_finish': {
      const c = d.checks[op.checkId];
      return c ? { ...d, checks: { ...d.checks, [c.id]: { ...c, completedAt: op.at } } } : d;
    }
    case 'settings':
      return { ...d, settings: op.settings };
  }
}

export const articleInUse = (d: AppData, id: string): boolean =>
  Object.values(d.rollis).some((r) => r.items[id]) || Object.values(d.checks).some((c) => c.lines[id]) || d.recordings.some((r) => id in r.after || id in r.lines);
export const lastBy = (d: AppData, rolliId: string): string => [...d.recordings].reverse().find((r) => r.rolliId === rolliId)?.by ?? 'jemand anderem';
export const activeRollis = (d: AppData): Rolli[] => Object.values(d.rollis).filter((r) => !r.deletedAt).sort((a, b) => a.number - b.number);
export const inScope = (r: Rolli, scope: string): boolean => !scope || r.group === scope;

export function snapshot(d: AppData, scope: string): RunSnapshot {
  const rollis = activeRollis(d).filter((r) => inScope(r, scope));
  const byArticle: Record<string, number> = {};
  const byGroup: Record<string, number> = {};
  let full = 0;
  for (const r of rollis) {
    if (Object.keys(r.items).length) full++;
    for (const [id, q] of Object.entries(r.items)) {
      byArticle[id] = (byArticle[id] ?? 0) + q;
      const g = d.articles[id]?.group || 'Ohne Gruppe';
      byGroup[g] = (byGroup[g] ?? 0) + q;
    }
  }
  return { rollis: full, units: sum(byArticle), articles: Object.keys(byArticle).length, byArticle, byGroup };
}

/** Welche Rollis wurden seit Beginn des Durchgangs vollständig aufgenommen? */
export function runProgress(d: AppData, run: CountRun): { done: Rolli[]; missing: Rolli[] } {
  const all = activeRollis(d).filter((r) => inScope(r, run.scope));
  const openIds = new Set(Object.values(d.open).map((o) => o.rolliId));
  const ok = (r: Rolli) => !!r.countedAt && Date.parse(r.countedAt) >= Date.parse(run.startedAt) && !openIds.has(r.id);
  return { done: all.filter(ok), missing: all.filter((r) => !ok(r)) };
}

export const checkTotal = (l: CheckLine): number | null => (l.shelf === null ? null : l.stock + l.shelf + (l.extra ?? 0));
export const checkDiff = (l: CheckLine): number | null => {
  const t = checkTotal(l);
  return t === null || l.system === null ? null : t - l.system;
};

export type Age = 'fresh' | 'aging' | 'stale' | 'none';
export function ageOf(at: string | null, s: Settings, now = Date.now()): { age: Age; days: number } {
  if (!at) return { age: 'none', days: -1 };
  // Kalendertage, damit "gestern" auch nach 20 Stunden als 1 Tag zählt
  const day = (t: number) => {
    const x = new Date(t);
    return Date.UTC(x.getFullYear(), x.getMonth(), x.getDate()) / 864e5;
  };
  const days = Math.max(0, day(now) - day(Date.parse(at)));
  return { days, age: days <= s.freshDays ? 'fresh' : days <= s.staleDays ? 'aging' : 'stale' };
}
export { emptyData };
