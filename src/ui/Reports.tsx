import { useState } from 'react';
import { articleLabel } from '../core/matcher.ts';
import { checkDiff } from '../core/ops.ts';
import { exports } from '../core/exports.ts';
import { Bars, Btn, Card, clock, Empty, Field, fmtDate, H, LineChart, nf } from './kit.tsx';
import { useApp } from './ctx.tsx';

type Range = '7' | '30' | 'month' | '90' | 'year' | 'free';
const RANGES: [Range, string][] = [['7', 'Letzte 7 Tage'], ['30', 'Letzte 30 Tage'], ['month', 'Aktueller Monat'], ['90', 'Letzte 3 Monate'], ['year', 'Aktuelles Jahr'], ['free', 'Eigener Zeitraum']];
const iso = (t: Date) => `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;

export function ReportsPage() {
  const { d, ix, save, go } = useApp();
  const now = new Date();
  const [range, setRange] = useState<Range>('30');
  const [from, setFrom] = useState(iso(new Date(now.getTime() - 60 * 864e5)));
  const [to, setTo] = useState(iso(now));
  const runsAll = Object.values(d.runs).filter((r) => r.completedAt && r.snapshot);
  const scopes = [...new Set(runsAll.map((r) => r.scope))].sort();
  const [scope, setScope] = useState<string | null>(null);
  const sc = scope ?? runsAll.sort((a, b) => b.completedAt!.localeCompare(a.completedAt!))[0]?.scope ?? '';
  const [metric, setMetric] = useState<'units' | 'rollis' | 'articles'>('units');
  const [art, setArt] = useState('');
  const mid = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const a = range === 'month' ? new Date(now.getFullYear(), now.getMonth(), 1) : range === 'year' ? new Date(now.getFullYear(), 0, 1) : range === 'free' ? new Date(from + 'T00:00') : new Date(mid.getTime() - (Number(range) - 1) * 864e5);
  const b = range === 'free' ? new Date(to + 'T23:59:59') : now;
  const inR = (s: string) => Date.parse(s) >= a.getTime() && Date.parse(s) <= b.getTime();
  const runs = runsAll.filter((r) => r.scope === sc && inR(r.completedAt!)).sort((x, y) => x.completedAt!.localeCompare(y.completedAt!));
  const label = (id: string) => (d.articles[id] ? articleLabel(d.articles[id], ix.byId.values()) : id);
  const T = { units: 'Einzelstücke', rollis: 'Belegte Rollis', articles: 'Verschiedene Artikel' };
  const freq: Record<string, { n: number; s: number }> = {};
  for (const r of runs) for (const [id, q] of Object.entries(r.snapshot!.byArticle)) { const f = (freq[id] ??= { n: 0, s: 0 }); f.n++; f.s += q; }
  const top = Object.entries(freq).sort((x, y) => y[1].n - x[1].n || y[1].s - x[1].s).slice(0, 10);
  // Hartnäckig: in mindestens drei Durchgängen da und kaum weniger geworden
  const stuck = runs.length >= 3 ? Object.keys(freq).filter((id) => { const v = runs.slice(-4).map((r) => r.snapshot!.byArticle[id] ?? 0); return v.length >= 3 && v.every((x) => x > 0) && v[v.length - 1] >= v[0] * 0.8; }) : [];
  const recs = d.recordings.filter((r) => r.mode === 'full' && r.durationSec > 0 && inR(r.createdAt));
  const avg = recs.length ? Math.round(recs.reduce((s, r) => s + r.durationSec, 0) / recs.length) : null;
  const diffs = Object.values(d.checks).filter((c) => inR(c.startedAt)).flatMap((c) => Object.values(c.lines)).filter((l) => checkDiff(l)).length;
  const sel = art || top[0]?.[0] || '';
  const pts = (f: (r: (typeof runs)[number]) => number) => runs.map((r) => ({ at: Date.parse(r.completedAt!), v: f(r), label: '' }));
  const group = runs[runs.length - 1]?.snapshot!.byGroup ?? {};
  return (
    <div className="grid gap-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Zeitraum">{(id) => <select id={id} className="field" value={range} onChange={(e) => setRange(e.target.value as Range)}>{RANGES.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>}</Field>
        <Field label="Bereich">{(id) => <select id={id} className="field" value={sc} onChange={(e) => setScope(e.target.value)}>{(scopes.length ? scopes : ['']).map((s) => <option key={s} value={s}>{s || 'Alle Rollis'}</option>)}</select>}</Field>
        {range === 'free' && <><Field label="Von">{(id) => <input id={id} type="date" className="field" value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} />}</Field><Field label="Bis">{(id) => <input id={id} type="date" className="field" value={to} onChange={(e) => e.target.value && setTo(e.target.value)} />}</Field></>}
      </div>
      {!runs.length ? <Empty>In diesem Zeitraum gibt es keinen vollständigen Zähldurchgang. Teilaufnahmen werden bewusst nicht als Rückgang gewertet.<div className="mt-3"><Btn onClick={() => go('dashboard')}>Durchgang starten</Btn></div></Empty> : (
        <>
          <Card>
            <div className="mb-3"><select id="metric" aria-label="Kennzahl" className="field text-lg font-bold" value={metric} onChange={(e) => setMetric(e.target.value as typeof metric)}>{Object.entries(T).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></div>
            <LineChart unit={T[metric]} points={pts((r) => r.snapshot![metric])} />
            <details className="mt-2"><summary className="min-h-11 cursor-pointer py-2 text-link">Als Tabelle</summary><ul className="divide-y divide-line">{runs.map((r) => <li key={r.id} className="flex justify-between py-1.5"><span>{fmtDate(r.completedAt, false)}</span><b className="num">{nf(r.snapshot![metric])}</b></li>)}</ul></details>
          </Card>
          {stuck.length > 0 && <Card><H>Kommt immer wieder</H><p className="mb-3 text-base text-muted">Diese Artikel waren in jedem der letzten Durchgänge da und wurden kaum weniger. Prüfe Systembestand, Bestellparameter und Regalfläche.</p><ul className="divide-y divide-line">{stuck.map((id) => <li key={id} className="py-2"><b>{label(id)}</b><span className="num block text-muted">{runs.slice(-4).map((r) => r.snapshot!.byArticle[id] ?? 0).join(' → ')}</span></li>)}</ul></Card>}
          <Card><H>Häufigste Restanten</H><p className="mb-3 text-base text-muted">Stück im Schnitt und Anzahl der {runs.length} Durchgänge, in denen der Artikel vorkam</p><Bars rows={top.map(([id, f]) => ({ label: label(id), v: Math.round(f.s / f.n), note: `${f.n}×` }))} /></Card>
          {sel && <Card><H>Einzelner Artikel</H><select id="art" aria-label="Artikel" className="field mb-3" value={sel} onChange={(e) => setArt(e.target.value)}>{Object.keys(freq).sort((x, y) => label(x).localeCompare(label(y), 'de')).map((id) => <option key={id} value={id}>{label(id)}</option>)}</select><LineChart unit="Stück" points={pts((r) => r.snapshot!.byArticle[sel] ?? 0)} /></Card>}
          {Object.keys(group).length > 1 && <Card><H>Letzter Durchgang nach Warengruppe</H><Bars rows={Object.entries(group).sort((x, y) => y[1] - x[1]).map(([g, v]) => ({ label: g, v }))} /></Card>}
        </>
      )}
      <div className="grid grid-cols-2 gap-3">
        <Card><span className="num block text-3xl font-bold">{avg === null ? '–' : clock(avg)}</span><span className="text-base text-muted">Minuten pro Aufnahme im Schnitt</span></Card>
        <Card><span className="num block text-3xl font-bold">{diffs}</span><span className="text-base text-muted">Abweichungen festgestellt</span></Card>
      </div>
      <Btn icon="file" onClick={() => void save(exports.history(d), 'LagerPilot Historie')}>Historie als Excel</Btn>
    </div>
  );
}
