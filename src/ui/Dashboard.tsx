import { useState } from 'react';
import { sum, uid } from '../core/types.ts';
import { activeRollis, ageOf, inScope, runProgress, snapshot } from '../core/ops.ts';
import { openPieces, type DictOpen } from '../core/dictation.ts';
import type { OpenPosition } from '../core/types.ts';
import { OpenCard } from './Review.tsx';
import { AgeBadge, Btn, Card, Empty, Field, fmtDate, H, LineChart, Modal, nf, Progress } from './kit.tsx';
import { useApp, type Page } from './ctx.tsx';

export function Dashboard() {
  const { d, go, record, canWrite } = useApp();
  const rollis = activeRollis(d);
  const snap = snapshot(d, '');
  const used = rollis.filter((r) => r.kind === 'regular' && sum(r.items) > 0).length;
  const stale = rollis.filter((r) => ['stale', 'none'].includes(ageOf(r.countedAt, d.settings).age));
  const open = Object.values(d.open);
  const checks = Object.values(d.checks).filter((c) => !c.completedAt).length;
  const s = d.settings;
  const red = s.startRollis ? Math.round(((s.startRollis - used) / s.startRollis) * 100) : 0;
  const goal = s.startRollis > s.targetRollis ? ((s.startRollis - used) / (s.startRollis - s.targetRollis)) * 100 : 0;
  const unitGoal = s.startUnits && s.targetUnits !== null && s.startUnits > s.targetUnits ? ((s.startUnits - snap.units) / (s.startUnits - s.targetUnits)) * 100 : null;
  const done = Object.values(d.runs).filter((r) => r.completedAt && r.snapshot).sort((a, b) => a.completedAt!.localeCompare(b.completedAt!));
  const last = done[done.length - 1];
  const same = done.filter((r) => last && r.scope === last.scope);
  const prev = same[same.length - 2];
  const delta = last && prev && prev.snapshot!.units ? Math.round(((last.snapshot!.units - prev.snapshot!.units) / prev.snapshot!.units) * 100) : null;
  const Tile = ({ n, t, to, alert }: { n: number; t: string; to: Page; alert?: boolean }) => (
    <button type="button" onClick={() => go(to)} className={`rounded-2xl border p-4 text-left ${alert && n ? 'border-warn bg-warnbg text-warn' : 'border-line bg-card'}`}><span className="num block text-3xl font-bold leading-none">{nf(n)}</span><span className={`mt-1.5 block text-base leading-tight ${alert && n ? '' : 'text-muted'}`}>{t}</span></button>
  );
  if (!Object.keys(d.articles).length)
    return <Empty><p className="mb-4 text-lg text-ink">Willkommen bei LagerPilot. Sprich zuerst deine Artikel am Regal ein, danach kannst du Rollis diktieren.</p>{canWrite && <Btn tone="primary" big icon="mic" onClick={() => record('catalog')}>Ersten Sortimentsblock einsprechen</Btn>}</Empty>;
  return (
    <div className="grid gap-4">
      <Card>
        <div className="flex items-end justify-between gap-3"><div><p className="text-base text-muted">Belegte Restantenrollis</p><p className="num text-5xl font-bold leading-none">{used}</p></div><p className="text-right text-base text-muted">Ziel {s.targetRollis}<br />Start {s.startRollis}</p></div>
        <div className="mt-3"><Progress value={goal} label="Fortschritt zum Lagerziel" /></div>
        <p className="mt-2 font-semibold">{used <= s.targetRollis ? 'Ziel erreicht. ' : `Noch ${used - s.targetRollis} bis zum Ziel. `}{red >= 0 ? `${red} Prozent weniger als am Start.` : `${-red} Prozent mehr als am Start.`}</p>
        {unitGoal !== null && <div className="mt-4 border-t border-line pt-3"><p className="mb-2 text-base">Einzelstücke: <b className="num">{nf(snap.units)}</b> (Ziel {nf(s.targetUnits!)})</p><Progress value={unitGoal} label="Fortschritt Einzelstücke" /></div>}
      </Card>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <Tile n={snap.units} t="Einzelstücke im Lager" to="rollis" />
        <Tile n={snap.articles} t="verschiedene Artikel" to="rollis" />
        <Tile n={rollis.length} t="aktive Rollis" to="rollis" />
        <Tile n={stale.length} t="Aufnahmen veraltet" to="rollis" alert />
        <Tile n={open.length} t="Zuordnungen offen" to="dashboard" alert />
        <Tile n={checks} t="Kontrollen offen" to="kontrolle" alert />
      </div>
      {open.length > 0 && <OpenList list={open} />}
      <Runs />
      {same.length > 0 && (
        <Card>
          <H>{delta === null ? 'Letzter voller Durchgang' : delta <= 0 ? `${-delta} Prozent weniger Stück` : `${delta} Prozent mehr Stück`}</H>
          <p className="mb-2 text-base text-muted">{last.scope || 'Alle Rollis'}: {prev ? `${nf(prev.snapshot!.units)} → ` : ''}{nf(last.snapshot!.units)} Stück, nur vollständige Zähldurchgänge</p>
          <LineChart unit="Stück" points={same.map((r) => ({ at: Date.parse(r.completedAt!), v: r.snapshot!.units, label: '' }))} />
        </Card>
      )}
      {stale.length > 0 && <Card><H>Wieder dran</H><ul className="divide-y divide-line">{stale.map((r) => <li key={r.id}><button type="button" className="flex min-h-13 w-full items-center justify-between gap-2 text-left" onClick={() => go('rollis', r.id)}><span className="font-semibold">Rolli {r.number}{r.label && ` – ${r.label}`}</span><AgeBadge at={r.countedAt} settings={s} /></button></li>)}</ul></Card>}
    </div>
  );
}

function Runs() {
  const { d, run, canWrite, go } = useApp();
  const [neu, setNeu] = useState(false);
  const [scope, setScope] = useState('');
  const act = Object.values(d.runs).filter((r) => !r.completedAt);
  const groups = [...new Set(activeRollis(d).map((r) => r.group).filter(Boolean))].sort();
  return (
    <Card>
      <H right={canWrite && <Btn tone="quiet" icon="plus" onClick={() => setNeu(true)}>Starten</Btn>}>Zähldurchgang</H>
      {!act.length && <p className="text-base text-muted">Starte einen Durchgang, wenn du einen Bereich komplett neu zählst. Nur vollständige Durchgänge werden miteinander verglichen.</p>}
      {act.map((r) => {
        const p = runProgress(d, r);
        const all = p.done.length + p.missing.length;
        return (
          <div key={r.id} className="mt-2 grid gap-2 border-t border-line pt-3 first:mt-0 first:border-0 first:pt-0">
            <p><b>{r.scope || 'Alle Rollis'}</b>: {p.done.length} von {all} gezählt</p>
            <Progress value={(p.done.length / Math.max(1, all)) * 100} label="Gezählte Rollis" />
            {p.missing.length > 0 && <div className="flex flex-wrap gap-2">{p.missing.map((x) => <Btn key={x.id} onClick={() => go('rollis', x.id)}>Rolli {x.number}</Btn>)}</div>}
            {canWrite && <div className="flex gap-2"><Btn tone="ok" icon="tick" className="flex-1" disabled={p.missing.length > 0 || !all} onClick={() => void run({ kind: 'run_finish', runId: r.id }, 'Zähldurchgang gespeichert')}>Abschließen</Btn><Btn tone="quiet" onClick={() => void run({ kind: 'run_cancel', runId: r.id }, 'Durchgang abgebrochen')}>Abbrechen</Btn></div>}
            <p className="text-sm text-muted">Gestartet {fmtDate(r.startedAt)} von {r.startedBy}</p>
          </div>
        );
      })}
      {neu && <Modal title="Zähldurchgang starten" onClose={() => setNeu(false)}><div className="grid gap-3"><Field label="Bereich">{(id) => <select id={id} className="field" value={scope} onChange={(e) => setScope(e.target.value)}><option value="">Alle Rollis</option>{groups.map((g) => <option key={g}>{g}</option>)}</select>}</Field><p>{activeRollis(d).filter((r) => inScope(r, scope)).length} Rollis gehören dazu. Nimm jeden davon neu auf.</p><Btn tone="ok" big onClick={async () => { if (await run({ kind: 'run_start', run: { id: uid(), scope, startedAt: '', startedBy: '', completedAt: null, snapshot: null } }, 'Durchgang gestartet')) setNeu(false); }}>Starten</Btn></div></Modal>}
    </Card>
  );
}

function OpenList({ list }: { list: OpenPosition[] }) {
  const { d, run, canWrite } = useApp();
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const [qty, setQty] = useState<Record<string, number>>({});
  if (!canWrite) return null;
  const resolve = async (o: OpenPosition, id: string, q: number | null, per?: number | null) => {
    const n = openPieces({ qty: q, packs: o.packs, extra: o.extra ?? 0 }, per ?? d.articles[id]?.unitsPerPack);
    if (n === null) return setChosen({ ...chosen, [o.id]: id });
    await run({ kind: 'open_resolve', openId: o.id, articleId: id, qty: n }, `${n} Stück auf Rolli ${d.rollis[o.rolliId]?.number} gebucht`);
  };
  return (
    <section className="grid gap-3">
      <H>Offene Zuordnungen</H>
      {list.map((o) => {
        const id = chosen[o.id];
        const q = qty[o.id] ?? o.qty;
        const known = id || (o.candidates.length === 1 && (q === null || (o.packs && !d.articles[o.candidates[0]]?.unitsPerPack)) ? o.candidates[0] : '');
        const x: DictOpen = { key: o.id, raw: o.raw, name: '', qty: q, packs: o.packs, extra: o.extra ?? 0, set: false, candidates: known ? [known] : o.candidates, problem: known ? (q === null ? 'quantity' : 'packsize') : o.candidates.length ? 'ambiguous' : 'unknown' };
        return (
          <div key={o.id + x.problem}>
            <p className="mb-1 text-base text-muted">Rolli {d.rollis[o.rolliId]?.number}, {fmtDate(o.createdAt)}, {o.by}</p>
            <OpenCard o={x} onPick={(a) => void resolve(o, a, q)} onDrop={() => void run({ kind: 'open_resolve', openId: o.id, articleId: null, qty: 0 }, 'Position verworfen')}
              onNumber={async (n, keep) => {
                if (q === null) { setQty({ ...qty, [o.id]: n }); return void resolve(o, known, n); }
                const a = d.articles[known];
                if (keep && a) await run({ kind: 'article', row: { ...a, unitsPerPack: n } });
                await resolve(o, known, q, n);
              }} />
          </div>
        );
      })}
    </section>
  );
}
