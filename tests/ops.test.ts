/** Verbindliche Funktionstests aus Abschnitt 25 (Bestandslogik). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoData } from '../src/core/demo.ts';
import { sum, type AppData, type CheckLine } from '../src/core/types.ts';
import { ageOf, applyOp, checkDiff, checkTotal, makeOp, OpError, runProgress, type NewOp, type Op } from '../src/core/ops.ts';

const A = 'demo-a-albi-orange';
const B = 'demo-a-albi-banane';
const total = (d: AppData) => Object.values(d.rollis).filter((r) => !r.deletedAt).reduce((s, r) => s + sum(r.items), 0);
const go = (d: AppData, o: NewOp) => applyOp(d, makeOp(o, 'Daniel'));
const book = (d: AppData, mode: 'full' | 'add' | 'correct', lines: Record<string, number>, rolliId = 'demo-r-8', expected: number | null = d.rollis[rolliId].version): NewOp => ({ kind: 'book', rolliId, mode, lines, transcript: '', durationSec: 1, open: [], expected });

test('1/9: 7 und ergänzend 3 ergeben 10', () => {
  let d = go(demoData(), book(demoData(), 'full', { [A]: 7 }));
  d = go(d, book(d, 'add', { [A]: 3 }));
  assert.equal(d.rollis['demo-r-8'].items[A], 10);
});
test('3/12: 42 im Lager plus 13 im Regal ergeben 55; ungezähltes Regal ergibt keine Summe', () => {
  const l: CheckLine = { articleId: A, stock: 7 * 6, shelf: 13, extra: null, system: 60, done: false };
  assert.equal(checkTotal(l), 55);
  assert.equal(checkDiff(l), -5);
  assert.equal(checkTotal({ ...l, shelf: null }), null);
  assert.equal(checkDiff({ ...l, shelf: null }), null);
  assert.equal(checkTotal({ ...l, shelf: 0 }), 42);
});
test('5: Korrektur von 10 auf 6', () => {
  let d = go(demoData(), book(demoData(), 'full', { [A]: 10, [B]: 2 }));
  d = go(d, book(d, 'correct', { [A]: 6 }));
  assert.deepEqual(d.rollis['demo-r-8'].items, { [A]: 6, [B]: 2 });
});
test('8: Neuerfassung ersetzt, alte Aufnahme bleibt in der Historie', () => {
  let d = demoData();
  const old = d.rollis['demo-r-1'].items;
  d = go(d, book(d, 'full', { [B]: 4 }, 'demo-r-1'));
  assert.deepEqual(d.rollis['demo-r-1'].items, { [B]: 4 });
  assert.deepEqual(d.recordings.find((r) => r.id === 'demo-rec-1')!.after, old);
});
test('11: gleichzeitige Bearbeitung wird erkannt, Ergänzen bleibt erlaubt', () => {
  let d = demoData();
  const seen = d.rollis['demo-r-1'].version;
  d = go(d, book(d, 'full', { [A]: 1 }, 'demo-r-1'));
  assert.throws(() => go(d, book(d, 'full', { [A]: 9 }, 'demo-r-1', seen)), (e: OpError) => e.code === 'conflict');
  assert.equal(go(d, book(d, 'add', { [A]: 9 }, 'demo-r-1', seen)).rollis['demo-r-1'].items[A], 10);
  assert.equal(go(d, book(d, 'full', { [A]: 9 }, 'demo-r-1', null)).rollis['demo-r-1'].items[A], 9);
});
test('13: Historie eines gelöschten Rollis bleibt, Wiederherstellen möglich', () => {
  let d = demoData();
  d = go(d, { kind: 'rolli_delete', rolliId: 'demo-r-1', deleted: true });
  assert.ok(d.rollis['demo-r-1'].deletedAt);
  assert.equal(d.recordings.filter((r) => r.rolliId === 'demo-r-1').length, 1);
  d = go(d, { kind: 'rolli_delete', rolliId: 'demo-r-1', deleted: false });
  assert.equal(d.rollis['demo-r-1'].items[A], 9);
});
test('14: Verschieben ändert den Gesamtbestand nicht', () => {
  const d = demoData();
  const n = go(d, { kind: 'move', fromId: 'demo-r-1', toId: 'demo-r-7', articleId: A, qty: 4 });
  assert.equal(total(n), total(d));
  assert.deepEqual([n.rollis['demo-r-1'].items[A], n.rollis['demo-r-7'].items[A]], [5, 4]);
  assert.throws(() => go(d, { kind: 'move', fromId: 'demo-r-1', toId: 'demo-r-7', articleId: A, qty: 99 }));
});
test('15: dieselbe Aufnahme wird nie doppelt gebucht', () => {
  const d = demoData();
  const op: Op = makeOp(book(d, 'add', { [A]: 5 }), 'Daniel');
  const once = applyOp(d, op);
  assert.equal(applyOp(applyOp(once, op), op).rollis['demo-r-8'].items[A], 5);
});
test('Zähldurchgang zählt nur vollständig: offene Rollis verhindern den Abschluss', () => {
  let d = demoData();
  d = go(d, { kind: 'run_start', run: { id: 'r', scope: 'Limonade', startedAt: '', startedBy: '', completedAt: null, snapshot: null } });
  assert.equal(runProgress(d, d.runs.r).missing.length, 2);
  assert.throws(() => go(d, { kind: 'run_finish', runId: 'r' }));
  for (const id of ['demo-r-3', 'demo-r-5']) d = go(d, book(d, 'full', { [A]: 5 }, id));
  d = go(d, { kind: 'run_finish', runId: 'r' });
  assert.deepEqual([d.runs.r.snapshot!.units, d.runs.r.snapshot!.rollis], [10, 2]);
});
test('Aktualität: grün bis 3, orange 4 bis 7, rot darüber, grau ohne Aufnahme', () => {
  const s = demoData().settings;
  const now = new Date(2027, 0, 20, 8).getTime();
  const at = (n: number) => new Date(2027, 0, 20 - n, 18).toISOString();
  assert.deepEqual([0, 3, 4, 7, 8].map((n) => ageOf(at(n), s, now).age), ['fresh', 'fresh', 'aging', 'aging', 'stale']);
  assert.equal(ageOf(null, s).age, 'none');
});

test('Artikel löschen: unbenutzte weg, benutzte ausgeblendet, rückgängig möglich', () => {
  const d = demoData();
  const M = 'demo-a-albi-maracuja';
  const n = go(d, { kind: 'articles_delete', ids: [M, A] });
  assert.equal(n.articles[M], undefined);
  assert.equal(n.articles[A].active, false);
  assert.equal(total(n), total(d));
  const u = go(n, { kind: 'articles', rows: [d.articles[M], { ...n.articles[A], active: true }] });
  assert.ok(u.articles[M].active && u.articles[A].active);
});
