/** Prüfen, Rückfragen klären und speichern – das Ende jeder Bestandsaufnahme. */
import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { sum, uid, type OpenPosition, type Rolli } from '../core/types.ts';
import { openPieces, parseAnswer, question, type DictOpen, type DictResult } from '../core/dictation.ts';
import { articleLabel } from '../core/matcher.ts';
import { OpError } from '../core/ops.ts';
import { recorder } from '../speech/recorder.ts';
import { ArticlePicker } from './Articles.tsx';
import { Btn, Card, H, Icon, Modal, nf, Note, Stepper } from './kit.tsx';
import { useApp } from './ctx.tsx';

export type StockMode = 'full' | 'add' | 'correct';

/** Eine unklare Position mit Vorschlägen; wird auch auf dem Dashboard benutzt. */
export function OpenCard({ o, onPick, onNumber, onDrop }: { o: DictOpen; onPick: (articleId: string, remember: boolean) => void; onNumber: (n: number, remember: boolean) => void; onDrop: () => void }) {
  const { ix } = useApp();
  const [n, setN] = useState<number | null>(null);
  const learnable = (o.problem === 'uncertain' || o.problem === 'unknown') && !!o.name && o.name.split(' ').length <= 4;
  const [remember, setRemember] = useState(o.problem === 'packsize' || (learnable && o.name.split(' ').length <= 3));
  const [pick, setPick] = useState(false);
  const asksNumber = o.problem === 'packsize' || o.problem === 'quantity';
  return (
    <div className="rounded-2xl border-2 border-warn bg-card p-4">
      <p className="text-[15px] text-muted">Gesagt: „{o.raw}“</p>
      <p className="mt-1 text-lg font-bold">{question(o, ix)}</p>
      {asksNumber ? (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <Stepper label={o.problem === 'packsize' ? 'Stück pro Karton' : 'Menge'} value={n} onChange={setN} nullable />
          <Btn tone="primary" icon="tick" disabled={!n} onClick={() => n && onNumber(n, remember)}>Übernehmen</Btn>
        </div>
      ) : (
        <div className="mt-3 grid gap-2">
          {o.candidates.slice(0, 6).map((id) => (
            <Btn key={id} tone="primary" className="justify-start! text-left" onClick={() => onPick(id, learnable && remember)}>{articleLabel(ix.byId.get(id)!, ix.byId.values())}</Btn>
          ))}
          <Btn icon="search" className="justify-start!" onClick={() => setPick(true)}>Anderer oder neuer Artikel</Btn>
        </div>
      )}
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        {o.problem === 'packsize' || learnable ? (
          <label className="flex min-h-11 items-center gap-2 text-base"><input type="checkbox" className="size-6 accent-navy" checked={remember} onChange={(e) => setRemember(e.target.checked)} />{o.problem === 'packsize' ? 'Im Artikelstamm merken' : 'Bezeichnung merken'}</label>
        ) : <span />}
        <Btn tone="quiet" icon="trash" className="text-bad!" onClick={onDrop}>Verwerfen</Btn>
      </div>
      {pick && <ArticlePicker hint={o.name} onClose={() => setPick(false)} onPick={(id) => { setPick(false); onPick(id, learnable && remember); }} />}
    </div>
  );
}

interface St {
  lines: { id: string; qty: number }[];
  open: DictOpen[];
  packs: Record<string, number>;
  aliases: Record<string, string[]>;
}

export function Review({ res, rolli, mode, seconds, transcript, version, onSaved, onBack }: { res: DictResult; rolli: Rolli | null; mode: StockMode; seconds: number; transcript: string; version: number | null; onSaved: () => void; onBack: () => void }) {
  const app = useApp();
  const { d, ix } = app;
  const s = useRef<St>({ lines: res.lines.map((l) => ({ id: l.articleId, qty: l.qty })), open: [...res.open], packs: {}, aliases: {} });
  const [, draw] = useReducer((n: number) => n + 1, 0);
  const [add, setAdd] = useState(false);
  const [conflict, setConflict] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [talking, setTalking] = useState(false);
  const label = (id: string) => (d.articles[id] ? articleLabel(d.articles[id], ix.byId.values()) : id);
  const cur = s.current;
  const total = cur.lines.reduce((a, l) => a + l.qty, 0);
  const before = rolli ? sum(rolli.items) : 0;
  const after = useMemo(() => {
    const m = new Map(Object.entries(rolli?.items ?? {}));
    if (mode === 'full') return total;
    for (const l of cur.lines) m.set(l.id, mode === 'add' ? (m.get(l.id) ?? 0) + l.qty : l.qty);
    return [...m.values()].reduce((a, b) => a + b, 0);
  }, [total, mode, rolli, cur.lines.length]);

  const book = (id: string, qty: number, set: boolean) => {
    const l = cur.lines.find((x) => x.id === id);
    if (l) l.qty = set ? qty : l.qty + qty;
    else cur.lines.push({ id, qty });
  };
  const per = (id: string) => cur.packs[id] ?? d.articles[id]?.unitsPerPack;
  const pick = (o: DictOpen, id: string, remember: boolean) => {
    if (remember && o.name) (cur.aliases[id] ??= []).push(o.name);
    settle({ ...o, candidates: [id] }, id);
  };
  const settle = (o: DictOpen, id: string) => {
    const n = openPieces(o, per(id));
    const i = cur.open.findIndex((x) => x.key === o.key);
    if (n === null) cur.open[i] = { ...o, problem: o.qty === null ? 'quantity' : 'packsize' };
    else {
      cur.open.splice(i, 1);
      book(id, n, o.set);
    }
    draw();
  };
  const number = (o: DictOpen, n: number, remember: boolean) => {
    const id = o.candidates[0];
    if (o.problem === 'quantity') settle({ ...o, qty: n, packs: false }, id);
    else {
      const pieces = openPieces(o, n);
      if (pieces === null) return app.toast('Das ergibt keine ganze Stückzahl.', 'bad');
      if (remember) cur.packs[id] = n;
      cur.open.splice(cur.open.findIndex((x) => x.key === o.key), 1);
      book(id, pieces, o.set);
      draw();
    }
  };
  const drop = (o: DictOpen) => {
    cur.open = cur.open.filter((x) => x.key !== o.key);
    draw();
  };

  const save = async (force = false) => {
    if (!rolli || busy) return;
    setBusy(true);
    try {
      const now = new Date().toISOString();
      for (const id of new Set([...Object.keys(cur.packs), ...Object.keys(cur.aliases)])) {
        const a = app.store.state.data.articles[id];
        if (!a) continue;
        const aliases = [...new Set([...a.aliases, ...(cur.aliases[id] ?? [])])];
        if (aliases.length !== a.aliases.length || (cur.packs[id] && cur.packs[id] !== a.unitsPerPack)) await app.store.dispatch({ kind: 'article', row: { ...a, aliases, unitsPerPack: cur.packs[id] ?? a.unitsPerPack } });
      }
      const open: OpenPosition[] = cur.open.map((o) => ({ id: uid(), rolliId: rolli.id, mode, raw: o.raw, qty: o.qty, packs: o.packs, extra: o.extra, candidates: o.candidates, createdAt: now, by: app.store.user }));
      await app.store.dispatch({ kind: 'book', rolliId: rolli.id, mode, lines: Object.fromEntries(cur.lines.map((l) => [l.id, l.qty])), transcript, durationSec: seconds, open, expected: force ? null : (version ?? rolli.version) });
      app.toast(`Rolli ${rolli.number} gespeichert: ${nf(total)} Stück`);
      onSaved();
    } catch (e) {
      if (e instanceof OpError && e.code === 'conflict') setConflict(e.message);
      else app.toast(e instanceof Error ? e.message : 'Speichern fehlgeschlagen.', 'bad');
      setBusy(false);
    }
  };
  const saveRef = useRef(save);
  saveRef.current = save;

  // ── Rückfragen per Sprache ──
  const alive = useRef(true);
  const talk = async (tries = 0) => {
    if (!alive.current || !recorder.micOpen) return setTalking(false);
    setTalking(true);
    const o = s.current.open[0];
    if (!o) {
      if (!rolli) return void end();
      const t = s.current.lines.reduce((a, l) => a + l.qty, 0);
      return recorder.ask(`${res.open.length ? 'Alles geklärt. ' : ''}${nf(t)} Stück auf Rolli ${rolli.number}. Speichern?`, (a) => {
        if (/\b(ja|jo|speichern|genau|passt|ok|okay)\b/i.test(a)) {
          void end();
          void saveRef.current();
        } else void end();
      });
    }
    await recorder.ask(tries ? `Das habe ich nicht verstanden. ${question(o, ix)}` : question(o, ix), (a) => {
      const r = parseAnswer(a, o, ix);
      recorder.dialog = null;
      if (!r) return void (tries ? skip(o) : talk(1));
      if ('articleId' in r) pick(o, r.articleId, false);
      else if ('number' in r) number(o, r.number, o.problem === 'packsize');
      else if ('drop' in r) drop(o);
      else return void skip(o);
      void talk();
    });
  };
  const skipped = useRef(new Set<string>());
  const skip = (o: DictOpen) => {
    skipped.current.add(o.key);
    s.current.open = [...s.current.open.filter((x) => x.key !== o.key), o];
    draw();
    if (s.current.open.every((x) => skipped.current.has(x.key))) void end();
    else void talk();
  };
  const end = async () => {
    setTalking(false);
    await recorder.endDialog();
  };
  useEffect(() => {
    alive.current = true;
    if (res.wantsSave && !cur.open.length && rolli) void save();
    else if (recorder.micOpen) void talk();
    return () => {
      alive.current = false;
      void recorder.endDialog();
    };
  }, []);

  const verb = mode === 'full' ? (before ? 'Bestand ersetzen' : total ? 'Speichern' : 'Als leer speichern') : mode === 'add' ? 'Dazubuchen' : 'Korrektur speichern';
  return (
    <div className="grid gap-4 pb-28">
      <Card>
        <p className="text-2xl font-bold leading-tight">{rolli ? `Rolli ${rolli.number}` : 'Kein Rolli gewählt'}</p>
        <div className="mt-2 grid grid-cols-3 gap-2 text-center">
          {[[res.positions, 'Positionen'], [cur.lines.length, 'erkannt'], [cur.open.length, 'zu prüfen']].map(([n, t], i) => (
            <div key={t} className={`rounded-xl p-2 ${i === 2 && cur.open.length ? 'bg-warnbg text-warn' : 'bg-soft'}`}><div className="num text-2xl font-bold">{n}</div><div className="text-sm">{t}</div></div>
          ))}
        </div>
        {rolli && <p className="mt-3 text-base text-muted">{mode === 'full' ? `Ersetzt den bisherigen Bestand: ${nf(before)} → ${nf(after)} Stück. Die alte Aufnahme bleibt in der Historie.` : mode === 'add' ? `Wird addiert: ${nf(before)} → ${nf(after)} Stück.` : `Nur die genannten Artikel werden geändert: ${nf(before)} → ${nf(after)} Stück.`}</p>}
      </Card>
      {talking && <Note tone="info">Ich höre zu. Antworte einfach, zum Beispiel „{cur.open[0] ? 'das erste“ oder „überspringen' : 'speichern'}“.</Note>}
      {cur.open.length > 0 && (
        <section className="grid gap-3">
          <H>Bitte prüfen</H>
          {cur.open.map((o) => <OpenCard key={o.key + o.problem} o={o} onPick={(id, r) => pick(o, id, r)} onNumber={(n, r) => number(o, n, r)} onDrop={() => drop(o)} />)}
          <p className="text-base text-muted">Du kannst auch später prüfen. Offene Positionen zählen bis dahin nicht zum Bestand.</p>
        </section>
      )}
      <Card>
        <H right={<Btn tone="quiet" icon="plus" onClick={() => setAdd(true)}>Artikel</Btn>}>{nf(total)} Stück erkannt</H>
        {!cur.lines.length && <p className="text-muted">Noch keine Artikel.</p>}
        <ul className="divide-y divide-line">
          {cur.lines.map((l) => (
            <li key={l.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2.5">
              <span className="min-w-0 flex-1 basis-36 font-semibold leading-snug">{label(l.id)}</span>
              <div className="flex items-center">
                <Stepper label={label(l.id)} value={l.qty} onChange={(v) => { l.qty = v ?? 0; draw(); }} />
                <button type="button" aria-label={`${label(l.id)} entfernen`} className="grid size-11 place-items-center text-muted" onClick={() => { cur.lines = cur.lines.filter((x) => x !== l); draw(); }}><Icon n="trash" s={20} /></button>
              </div>
            </li>
          ))}
        </ul>
      </Card>
      <details className="rounded-2xl border border-line bg-card p-4"><summary className="min-h-8 cursor-pointer font-semibold">Gesprochener Text</summary><p className="mt-2 whitespace-pre-line text-base text-muted">{transcript || '–'}</p></details>
      <div className="sticky bottom-[calc(96px+env(safe-area-inset-bottom))] z-10 flex gap-2 rounded-2xl border border-line bg-card p-2 shadow-lg md:bottom-4">
        <Btn icon="back" onClick={onBack} aria-label="Zurück zur Aufnahme" />
        <Btn tone="ok" big icon="tick" className="flex-1" disabled={!rolli || busy || (mode !== 'full' && !cur.lines.length && !cur.open.length)} onClick={() => void save()}>{verb}</Btn>
      </div>
      {add && <ArticlePicker onClose={() => setAdd(false)} onPick={(id) => { setAdd(false); book(id, 1, false); draw(); }} />}
      {conflict && (
        <Modal title="Zwischenzeitlich geändert" onClose={() => setConflict(null)}>
          <p className="mb-4">{conflict} Prüfe am besten kurz, was sich geändert hat. Deine Aufnahme bleibt hier erhalten.</p>
          <div className="grid gap-2"><Btn tone="primary" onClick={() => { setConflict(null); void save(true); }}>Meine Aufnahme gilt</Btn><Btn onClick={() => setConflict(null)}>Zurück</Btn></div>
        </Modal>
      )}
    </div>
  );
}
