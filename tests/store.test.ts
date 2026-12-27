import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { demoData } from '../src/core/demo.ts';
import { applyOp, type Op } from '../src/core/ops.ts';
import { RemoteError, Store, type Cache, type Remote } from '../src/data/store.ts';
import { Segmenter } from '../src/speech/segmenter.ts';
import { ServerEngine } from '../src/speech/engines.ts';
import { buildXlsx } from '../src/core/xlsx.ts';
import { exports } from '../src/core/exports.ts';

const A = 'demo-a-albi-orange';
const memCache = (m = new Map<string, unknown>()): Cache => ({
  get: async <T>(k: string) => m.get(k) as T | undefined,
  set: async (k, v) => void m.set(k, structuredClone(v)),
  del: async (k) => void m.delete(k),
  list: async <T>(p: string) => [...m.keys()].filter((k) => k.startsWith(p)).sort().map((k) => m.get(k) as T),
});
class Fake implements Remote {
  data = demoData();
  up = true;
  loseReply = false;
  seen = new Set<string>();
  async load() {
    if (!this.up) throw new Error('offline');
    return structuredClone(this.data);
  }
  async send(op: Op) {
    if (!this.up) throw new Error('offline');
    if (!this.seen.has(op.id)) {
      try {
        this.data = applyOp(this.data, op);
      } catch (e) {
        throw new RemoteError((e as { code: 'conflict' }).code, (e as Error).message);
      }
      this.seen.add(op.id);
    }
    if (this.loseReply) {
      this.loseReply = false;
      throw new Error('Antwort verloren');
    }
  }
  subscribe() {
    return () => {};
  }
}
const add = (qty: number) => ({ kind: 'book' as const, rolliId: 'demo-r-8', mode: 'add' as const, lines: { [A]: qty }, transcript: '', durationSec: 0, open: [], expected: null });

test('10: Verbindungsabbruch, App-Neustart, danach genau einmal gebucht', async () => {
  const srv = new Fake();
  const disk = new Map<string, unknown>();
  let s = new Store('m', 'Daniel', memCache(disk), srv);
  await s.init();
  await s.sync();
  srv.up = false;
  await s.dispatch(add(5));
  await s.dispatch(add(2));
  await s.sync();
  assert.deepEqual([s.state.data.rollis['demo-r-8'].items[A], s.state.pending, s.state.offline], [7, 2, true]);
  s.dispose();
  s = new Store('m', 'Daniel', memCache(disk), srv);
  await s.init();
  assert.deepEqual([s.state.data.rollis['demo-r-8'].items[A], s.state.pending], [7, 2], 'nach Neustart ohne Netz noch da');
  srv.up = true;
  srv.loseReply = true;
  await s.sync();
  await s.sync();
  assert.deepEqual([srv.data.rollis['demo-r-8'].items[A], s.state.pending, s.state.offline], [7, 0, false]);
  s.dispose();
});
test('11: Konflikt wird gemeldet, nichts wird still überschrieben', async () => {
  const srv = new Fake();
  const s = new Store('m', 'Daniel', memCache(), srv);
  await s.init();
  await s.sync();
  const full = (by: string, n: number) => ({ id: by, at: new Date().toISOString(), by, kind: 'book' as const, rolliId: 'demo-r-1', mode: 'full' as const, lines: { [A]: n }, transcript: '', durationSec: 0, open: [], expected: 1 });
  await srv.send(full('Philipp', 3));
  const { id: _i, at: _a, by: _b, ...mine } = full('', 9);
  await s.dispatch(mine);
  await s.sync();
  assert.equal(s.state.blocked?.code, 'conflict');
  assert.match(s.state.blocked!.message, /Philipp/);
  assert.equal(srv.data.rollis['demo-r-1'].items[A], 3);
  await s.resolveBlocked(true);
  assert.deepEqual([srv.data.rollis['demo-r-1'].items[A], s.state.blocked, s.state.pending], [9, null, 0]);
  s.dispose();
});

test('Tonzerlegung: Pausen trennen, kein Stück geht verloren, Dauerlärm wird begrenzt', () => {
  const rate = 48000;
  const run = (sig: (t: number) => number, sec: number) => {
    const out: number[] = [];
    const s = new Segmenter(rate, (_w, d) => out.push(d));
    for (let i = 0; i < sec * rate; i += 480) s.push(Float32Array.from({ length: 480 }, (_, k) => sig((i + k) / rate)));
    s.flush();
    return out;
  };
  const tone = (t: number) => Math.sin(t * 1400) * 0.2;
  const hiss = (t: number) => Math.sin(t * 9000) * 0.003;
  const a = run((t) => ((t > 1 && t < 3) || (t > 4.5 && t < 6) ? tone(t) : hiss(t)), 8);
  assert.equal(a.length, 2);
  assert.ok(a[0] > 2 && a[0] < 3.6, String(a));
  assert.equal(run(hiss, 5).length, 0);
  const noisy = run(tone, 70);
  assert.ok(noisy.every((d) => d <= 26.1) && noisy.reduce((x, y) => x + y, 0) > 68, String(noisy));
});
test('Serverpfad: Texte landen trotz Netzfehler in richtiger Reihenfolge, Ton wird gelöscht', async () => {
  const got: Record<number, string> = {};
  const stored = new Set<number>();
  let n = 0;
  let seq = 0;
  const e = new ServerEngine(
    { final: (s, t) => void (got[s] = t), interim() {}, error() {}, waiting() {} },
    () => seq++,
    async (w) => {
      const i = Number(await w.text());
      if (i === 0 && n++ < 1) throw new Error('Netz');
      await new Promise((r) => setTimeout(r, (4 - i) * 5));
      return `teil ${i}`;
    },
    { put: async (s) => void stored.add(s), del: async (s) => void stored.delete(s) },
  );
  for (let i = 0; i < 4; i++) e.enqueue(seq++, new Blob([String(i)]));
  await e.drained();
  assert.deepEqual(got, { 0: 'teil 0', 1: 'teil 1', 2: 'teil 2', 3: 'teil 3' });
  assert.equal(stored.size, 0);
});
test('Excel-Datei: lesbar, Filter vorhanden, EAN behält führende Nullen', () => {
  const d = demoData();
  d.articles[A] = { ...d.articles[A], ean: '0040123456789', name: 'Orange & <Test>' };
  const f = join(mkdtempSync(join(tmpdir(), 'lp-')), 'x.xlsx');
  writeFileSync(f, buildXlsx([...exports.articles(d), ...exports.stock(d), ...exports.summary(d), ...exports.checks(d), ...exports.history(d), ...exports.rolli(d, d.rollis['demo-r-1'])]));
  let out = '';
  try {
    out = execFileSync('python3', ['-c', `import openpyxl,sys\nw=openpyxl.load_workbook(sys.argv[1])\ns=w['Artikelstamm']\nr=[x for x in s.iter_rows(values_only=True) if x[1]=='Orange & <Test>'][0]\nprint(r[2],type(r[2]).__name__,s.auto_filter.ref,s.freeze_panes,r[17].year>2000,w.sheetnames,w['Rolli 01'].max_row)`, f]).toString();
  } catch (e) {
    if (/openpyxl/.test(String(e))) return;
    throw e;
  }
  assert.match(out, /^0040123456789 str A1:S28 A2 True .*'Rolli 01'\] 6/);
});
