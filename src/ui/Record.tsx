/** Sprachaufnahme: Bestand diktieren und Artikelstamm einsprechen. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { uid, type Article, type Rolli } from '../core/types.ts';
import { parseDictation, summaryText } from '../core/dictation.ts';
import { duplicateState, parseCatalog, type Draft } from '../core/catalog.ts';
import { articleLabel } from '../core/matcher.ts';
import { activeRollis } from '../core/ops.ts';
import { recorder, textOf } from '../speech/recorder.ts';
import { Review, type StockMode } from './Review.tsx';
import { Badge, Btn, Card, clock, Field, H, Icon, nf, Note, Seg } from './kit.tsx';
import { useApp, useRec } from './ctx.tsx';

const MODES: [StockMode, string][] = [['full', 'Neu aufnehmen'], ['add', 'Ergänzen'], ['correct', 'Korrigieren']];
const MODE_TEXT: Record<StockMode, string> = {
  full: 'Zählt den ganzen Rolli neu. Der alte Bestand wird ersetzt.',
  add: 'Genannte Mengen kommen zum Bestand dazu.',
  correct: 'Genannte Mengen gelten als neuer Stand, der Rest bleibt.',
};

export function RecordPage() {
  const r = useRec();
  const app = useApp();
  if (r.phase === 'idle' || r.purpose === 'search' || r.purpose === 'shelf') return <Start />;
  return r.purpose === 'catalog' ? <Catalog key={r.id} /> : <Stock key={r.id} app={app} />;
}

function Start() {
  const { d, record, param, canWrite, go } = useApp();
  const [mode, setMode] = useState<StockMode>('full');
  const [sel, setSel] = useState<string | null>(param);
  if (!canWrite) return <Note tone="info">Du hast Leserechte. Aufnahmen können nur Leitung und Stellvertretung machen.</Note>;
  return (
    <div className="grid gap-4">
      <Card>
        <H>Bestand aufnehmen</H>
        <Seg label="Art der Aufnahme" value={mode} options={MODES} onChange={setMode} />
        <p className="mt-2 text-base text-muted">{MODE_TEXT[mode]}</p>
        <p className="mb-2 mt-4 font-semibold">Welcher Rolli? Antippen oder einfach ansagen.</p>
        <RolliChips value={sel} onChange={setSel} />
        <Btn tone="primary" big icon="mic" className="mt-4 w-full" onClick={() => record('stock', { mode, rolliId: sel })}>Aufnahme starten</Btn>
        <div className="mt-4 rounded-xl bg-soft p-3 text-base text-muted">So klingt es: „Rolli eins. Sieben Albi Orange, zwei Kartons Albi Multi. Albi Orange noch drei dazu. Rolli abgeschlossen.“</div>
      </Card>
      <Card>
        <H>Neue Artikel einsprechen</H>
        <p className="mb-3 text-base text-muted">Am Regal entlanggehen und alle Sorten nennen. Vor dem Speichern siehst du eine Vorschau.</p>
        <Btn big icon="bottle" className="w-full" onClick={() => record('catalog')}>Artikelstamm aufnehmen</Btn>
        {!Object.keys(d.articles).length && <p className="mt-2 text-base text-muted">Ohne Artikelstamm kann die App nichts zuordnen. Fang hier an.</p>}
      </Card>
      <Btn tone="quiet" onClick={() => go('rollis')}>Alle Rollis ansehen</Btn>
    </div>
  );
}

function RolliChips({ value, onChange }: { value: string | null; onChange: (id: string) => void }) {
  const { d } = useApp();
  return (
    <div className="flex flex-wrap gap-2">
      {activeRollis(d).map((x) => (
        <button key={x.id} type="button" aria-pressed={x.id === value} aria-label={`Rolli ${x.number}`} onClick={() => onChange(x.id)} className={`num grid min-h-12 min-w-12 place-items-center rounded-xl border px-3 text-lg font-bold ${x.id === value ? 'border-transparent bg-navy text-onnavy' : 'border-line bg-card'}`}>{x.number}</button>
      ))}
      <NewRolli onCreated={onChange} />
    </div>
  );
}
function NewRolli({ onCreated, number }: { onCreated: (id: string) => void; number?: number }) {
  const { d, run } = useApp();
  const n = number ?? Math.max(0, ...activeRollis(d).map((x) => x.number)) + 1;
  return (
    <Btn icon="plus" onClick={async () => {
      const id = uid();
      if (await run({ kind: 'rolli', expected: 0, row: blankRolli(id, n) })) onCreated(id);
    }}>Rolli {n} anlegen</Btn>
  );
}
export const blankRolli = (id: string, number: number): Omit<Rolli, 'items' | 'countedAt' | 'countedBy'> => ({ id, number, label: '', group: '', location: '', kind: 'regular', notes: '', status: 'open', updatedAt: '', version: 0, deletedAt: null });

function Stock({ app }: { app: ReturnType<typeof useApp> }) {
  const { d, ix, prefs } = app;
  const r = useRec();
  const mode = (r.meta.mode as StockMode) ?? 'full';
  const rolliId = (r.meta.rolliId as string | null) ?? null;
  const rolli = rolliId ? (d.rollis[rolliId] ?? null) : null;
  const text = textOf(r);
  const known = useMemo(() => activeRollis(d).map((x) => x.number), [d]);
  const res = useMemo(() => parseDictation(text, ix, { known, selected: rolli?.number }), [text, ix, known, rolli?.number]);
  const spoken = res.rolli === null ? null : (activeRollis(d).find((x) => x.number === res.rolli) ?? null);

  // Angesagter Rolli gilt; Stand bei Aufnahmebeginn merken, um fremde Änderungen zu erkennen
  useEffect(() => {
    if (spoken && spoken.id !== rolliId) recorder.setMeta({ rolliId: spoken.id, version: spoken.version });
  }, [spoken?.id]);
  useEffect(() => {
    if (rolli && r.meta.version === undefined) recorder.setMeta({ version: rolli.version });
  }, [rolli?.id]);
  useEffect(() => {
    if (res.closed && r.phase === 'recording') void recorder.finish(prefs.voiceDialog);
  }, [res.closed, r.phase]);
  const said = useRef(0);
  useEffect(() => {
    if (res.wantsSummary > said.current) void recorder.say(summaryText(res, ix));
    said.current = res.wantsSummary;
  }, [res.wantsSummary]);

  if (r.phase === 'done')
    return (
      <div className="grid gap-4">
        {!rolli && (
          <Card>
            <H>Welcher Rolli war das?</H>
            {res.rolli !== null && !spoken ? <div className="grid gap-2"><p>Rolli {res.rolli} gibt es noch nicht.</p><NewRolli number={res.rolli} onCreated={(id) => recorder.setMeta({ rolliId: id, version: undefined })} /></div> : null}
            <div className="mt-3"><RolliChips value={rolliId} onChange={(id) => recorder.setMeta({ rolliId: id, version: d.rollis[id]?.version })} /></div>
          </Card>
        )}
        <Review
          res={res} rolli={rolli} mode={mode} seconds={r.seconds} transcript={text} version={(r.meta.version as number | undefined) ?? null}
          onBack={() => { reopen(); }}
          onSaved={() => {
            const rest = res.rest;
            const id = rolliId;
            void recorder.clear().then(() => (rest ? app.record('stock', { mode }, rest) : app.go('rollis', id)));
          }}
        />
        <Discard />
      </div>
    );

  const total = res.lines.reduce((s, l) => s + l.qty, 0);
  const byKey = new Map(res.lines.map((l) => [l.key, l]));
  const openKey = new Map(res.open.map((o) => [o.key, o]));
  return (
    <div className="grid gap-4">
      <Live paused={res.paused} title={rolli ? `Rolli ${rolli.number}${rolli.label ? ` – ${rolli.label}` : ''}` : 'Rolli ansagen oder antippen'} />
      {!rolli && (res.rolli !== null && !spoken ? <Note>Rolli {res.rolli} gibt es noch nicht. <NewRolli number={res.rolli} onCreated={(id) => recorder.setMeta({ rolliId: id })} /></Note> : <RolliChips value={rolliId} onChange={(id) => recorder.setMeta({ rolliId: id, version: d.rollis[id]?.version })} />)}
      <Seg label="Art der Aufnahme" value={mode} options={MODES} onChange={(m) => recorder.setMeta({ mode: m })} />
      <Controls
        paused={res.paused || r.phase === 'paused'}
        onPause={() => {
          if (r.phase === 'paused') recorder.continue();
          else if (!res.paused) recorder.pause();
          if (res.paused) recorder.inject('Weiter');
        }}
        onUndo={() => recorder.inject('Letzten Artikel löschen')}
        onSummary={() => void recorder.say(summaryText(res, ix))}
        onDone={() => { if (res.paused) recorder.inject('Weiter'); recorder.inject('Rolli abgeschlossen'); if (r.phase === 'paused') void recorder.finish(false); }}
        doneLabel="Rolli abgeschlossen"
      />
      <TypeIn placeholder="z. B. sieben Albi Orange" />
      <Card>
        <H right={<span className="num font-bold">{nf(total)} Stück</span>}>{res.lines.length} Artikel</H>
        {!res.order.length && <p className="text-muted">Sprich einfach los. Die Liste füllt sich von selbst.</p>}
        <ul aria-live="polite" className="divide-y divide-line">
          {[...res.order].reverse().map((k) => {
            const l = byKey.get(k);
            const o = openKey.get(k);
            return l ? (
              <li key={k} className="flex items-baseline justify-between gap-3 py-2 text-lg"><span className="font-semibold">{articleLabel(d.articles[l.articleId], ix.byId.values())}</span><span className="num text-xl font-bold">{l.qty}</span></li>
            ) : o ? (
              <li key={k} className="flex items-center justify-between gap-3 py-2 text-warn"><span className="min-w-0">„{o.raw}“</span><Badge className="bg-warnbg text-warn" icon="warn">später klären</Badge></li>
            ) : null;
          })}
        </ul>
      </Card>
      <Heard text={text} />
      <Discard />
    </div>
  );
}

/** Nach dem Prüfen weiterdiktieren: das letzte "Rolli abgeschlossen" zurücknehmen */
function reopen() {
  const s = recorder.state;
  const pieces = { ...s.pieces };
  for (const k of Object.keys(pieces).map(Number)) pieces[k] = pieces[k].replace(/\b(rolli\s+(ist\s+)?(abgeschlossen|fertig|beenden|ende)|aufnahme\s+(beenden|beendet|fertig))\b[.!]?/gi, '');
  recorder.state = { ...s, pieces, phase: 'paused' };
  void recorder.endDialog().then(() => recorder.setMeta({}));
}

export function Live({ title, paused }: { title: string; paused?: boolean }) {
  const r = useRec();
  const off = r.phase === 'paused' || paused;
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let id = 0;
    const f = () => {
      if (bar.current) bar.current.style.width = `${Math.min(100, recorder.level() * 900)}%`;
      id = requestAnimationFrame(f);
    };
    f();
    return () => cancelAnimationFrame(id);
  }, []);
  return (
    <div className={`rounded-2xl p-4 text-white ${off ? 'bg-[#526079]' : 'bg-[#b42318]'}`}>
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className={`grid size-12 place-items-center rounded-full bg-white/20 ${off ? '' : 'rec-pulse'}`}><Icon n={off ? 'pause' : 'mic'} /></span>
          <div>
            <p className="text-lg font-bold leading-tight">{r.phase === 'finishing' ? 'Wird ausgewertet …' : off ? 'Pausiert' : r.engine === 'text' ? 'Aufnahme per Text' : 'Aufnahme läuft'}</p>
            <p className="leading-tight">{title}</p>
          </div>
        </div>
        <span className="num text-3xl font-bold" aria-label="Aufnahmedauer">{clock(r.seconds)}</span>
      </div>
      {r.engine === 'server' && <div className="mt-3 h-1.5 rounded-full bg-white/25"><div ref={bar} className="h-full rounded-full bg-white" /></div>}
      {(r.interim || r.waiting > 0) && <p className="mt-2 text-base italic">{r.interim || `${r.waiting} ${r.waiting === 1 ? 'Sprachstück wird' : 'Sprachstücke werden'} ausgewertet …`}</p>}
      {r.error && <p className="mt-2 rounded-lg bg-black/25 px-3 py-2 text-base">{r.error}</p>}
    </div>
  );
}
function Controls({ paused, onPause, onUndo, onSummary, onDone, doneLabel }: { paused: boolean; onPause: () => void; onUndo: () => void; onSummary?: () => void; onDone: () => void; doneLabel: string }) {
  const r = useRec();
  const b = 'flex-1 flex-col! gap-1! px-1! py-2 text-base!';
  return (
    <div className="grid gap-2">
      <div className="flex gap-2">
        <Btn icon={paused ? 'play' : 'pause'} className={b} onClick={onPause}>{paused ? 'Weiter' : 'Pause'}</Btn>
        <Btn icon="undo" className={b} onClick={onUndo}>Letzten löschen</Btn>
        {onSummary && <Btn icon="speaker" className={b} onClick={onSummary}>Vorlesen</Btn>}
      </div>
      <Btn tone="ok" big icon="tick" disabled={r.phase === 'finishing'} onClick={onDone}>{doneLabel}</Btn>
    </div>
  );
}
/** Großes Diktierfeld: Die Liste füllt sich schon beim Diktieren über die Handytastatur. */
export function TypeIn({ placeholder }: { placeholder: string }) {
  const r = useRec();
  const [t, setT] = useState('');
  const seen = useRef(r.typed);
  useEffect(() => {
    if (seen.current !== r.typed) setT('');
    seen.current = r.typed;
  }, [r.typed]);
  return (
    <form className="grid gap-2" onSubmit={(e) => { e.preventDefault(); recorder.seal(); }}>
      <label htmlFor="typein" className="text-base text-muted">Hier antippen und mit dem Mikrofon der Handytastatur diktieren</label>
      <div className="flex gap-2">
        <textarea id="typein" rows={r.engine === 'text' ? 5 : 2} className="field flex-1 resize-none" placeholder={placeholder} value={t} onFocus={() => recorder.useKeyboard()} onChange={(e) => { setT(e.target.value); recorder.type(e.target.value); }} />
        <Btn type="submit" tone="primary" aria-label="Textfeld leeren und weiter" icon="next" />
      </div>
    </form>
  );
}
/** Zeigt, was wirklich verstanden wurde; hilft beim Aufspüren von Hörfehlern. */
const Heard = ({ text }: { text: string }) => (text ? <details className="rounded-2xl border border-line bg-card p-4"><summary className="min-h-8 cursor-pointer font-semibold">Verstandener Text</summary><p className="mt-2 whitespace-pre-line text-base text-muted">{text}</p></details> : null);
function Discard() {
  const [ask, setAsk] = useState(false);
  return ask ? (
    <div className="flex items-center justify-center gap-2"><span>Aufnahme wirklich verwerfen?</span><Btn tone="danger" onClick={() => void recorder.clear()}>Verwerfen</Btn><Btn onClick={() => setAsk(false)}>Nein</Btn></div>
  ) : (
    <Btn tone="quiet" className="text-muted!" onClick={() => setAsk(true)}>Aufnahme verwerfen</Btn>
  );
}

// ───────── Artikelstamm einsprechen ─────────
const spec = (x: Draft) => [x.size ? `${nf(x.size)} ${x.unit}` : '', x.packaging, x.unitsPerPack ? `VE ${x.unitsPerPack}` : ''].filter(Boolean).join(' · ');
function Catalog() {
  const { d } = useApp();
  const r = useRec();
  const text = textOf(r);
  const brands = useMemo(() => [...new Set(Object.values(d.articles).map((a) => a.brand))], [d.articles]);
  // Bekannte Hörfehler auch beim Anlegen berichtigen ("Alwi" -> "Albi")
  const fixed = useMemo(() => d.settings.corrections.reduce((s, c) => s.replace(new RegExp(`(^|[^a-zäöüß])${c.from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![a-zäöüß])`, 'gi'), `$1${c.to}`), text), [text, d.settings.corrections]);
  const res = useMemo(() => parseCatalog(fixed, brands), [fixed, brands]);
  useEffect(() => {
    if (res.closed && r.phase === 'recording') void recorder.finish(false);
  }, [res.closed, r.phase]);
  if (r.phase === 'done') return <CatalogReview drafts={res.drafts} />;
  return (
    <div className="grid gap-4">
      <Live title={res.block ? `Block ${res.block}` : 'Artikelstamm'} />
      <Controls paused={r.phase === 'paused'} onPause={() => (r.phase === 'paused' ? recorder.continue() : recorder.pause())} onUndo={() => recorder.inject('Letzten löschen')} onDone={() => void recorder.finish(false)} doneLabel="Aufnahme beenden" />
      <TypeIn placeholder="z. B. Orange, Multivitamin, Kirsche" />
      <Card>
        <H>{res.drafts.length} Artikel erkannt</H>
        {!res.drafts.length && <p className="text-muted">Zum Beispiel: „Neuer Sortimentsblock Albi Säfte. Alle folgenden Artikel sind ein Liter im Tetrapak mit sechs Stück pro Karton. Orange, Multivitamin, Kirsche.“ Mach zwischen den Sorten kurze Pausen.</p>}
        <ul className="divide-y divide-line">{[...res.drafts].reverse().map((x) => <li key={x.key} className="py-2"><span className="text-lg font-semibold">{x.brand} {x.name}</span><span className="block text-base text-muted">{spec(x)}</span></li>)}</ul>
      </Card>
      <Heard text={text} />
      <Discard />
    </div>
  );
}

function CatalogReview({ drafts }: { drafts: Draft[] }) {
  const app = useApp();
  const { d } = app;
  const [rows, setRows] = useState(drafts);
  const [order, setOrder] = useState(true);
  const [edit, setEdit] = useState<string | null>(null);
  const existing = Object.values(d.articles);
  const state = rows.map((x, i) => duplicateState(x, existing, rows.slice(0, i)));
  const fresh = rows.filter((x, i) => (state[i] === 'new' || state[i] === 'similar') && x.brand.trim() && x.name.trim());
  const bad = rows.filter((x) => !x.brand.trim() || !x.name.trim()).length;
  const upd = (k: string, p: Partial<Draft>) => setRows((v) => v.map((x) => (x.key === k ? { ...x, ...p } : x)));
  const save = async () => {
    const now = new Date().toISOString();
    const base = Math.max(0, ...existing.map((a) => a.shelfOrder ?? 0));
    const out: Article[] = fresh.map((x, i) => ({ id: uid(), brand: x.brand.trim(), name: x.name.trim(), size: x.size, unit: x.unit, packaging: x.packaging, packType: x.packType, unitsPerPack: x.unitsPerPack, group: x.group, block: x.block, shelfOrder: order ? base + i + 1 : null, aliases: [], active: true, createdAt: now, updatedAt: now, version: 0 }));
    if (await app.run({ kind: 'articles', rows: out }, `${out.length} Artikel gespeichert`)) {
      await recorder.clear();
      app.go('artikel');
    }
  };
  const LABEL = { new: null, exists: ['schon vorhanden', 'bg-greybg text-grey'], similar: ['andere Größe vorhanden', 'bg-warnbg text-warn'], repeated: ['doppelt genannt', 'bg-greybg text-grey'] } as const;
  return (
    <div className="grid gap-4 pb-24">
      <Card>
        <H>Vorschau: {fresh.length} neue Artikel</H>
        <p className="text-base text-muted">Vorhandene Artikel werden nicht verändert. Zum Bearbeiten antippen.</p>
        <label className="mt-2 flex min-h-11 items-center gap-3"><input type="checkbox" className="size-6 accent-navy" checked={order} onChange={(e) => setOrder(e.target.checked)} />Reihenfolge als Regalreihenfolge speichern</label>
      </Card>
      {bad > 0 && <Note>{bad} {bad === 1 ? 'Artikel hat' : 'Artikel haben'} keine Marke. Bitte antippen und ergänzen.</Note>}
      {rows.length > 1 && !rows.every((x) => x.brand === rows[0].brand) ? null : <AllEdit rows={rows} setRows={setRows} />}
      <ul className="grid gap-2">
        {rows.map((x, i) => {
          const tag = LABEL[state[i]];
          return (
            <li key={x.key} className={`rounded-2xl border border-line bg-card p-3 ${tag && state[i] !== 'similar' ? 'opacity-70' : ''}`}>
              <div className="flex items-start gap-2">
                <button type="button" className="min-h-11 min-w-0 flex-1 text-left" aria-expanded={edit === x.key} onClick={() => setEdit(edit === x.key ? null : x.key)}>
                  <span className="text-lg font-semibold">{x.brand || <span className="text-bad">Marke fehlt</span>} {x.name}</span>
                  <span className="block text-base text-muted">{spec(x) || 'Keine weiteren Angaben'}</span>
                  {tag && <Badge className={tag[1]}>{tag[0]}</Badge>}
                </button>
                {i > 0 && <button type="button" title="Mit vorherigem Artikel verbinden" aria-label={`${x.name} mit ${rows[i - 1].name} verbinden`} className="grid size-11 place-items-center text-muted" onClick={() => setRows((v) => v.flatMap((y, k) => (k === i ? [] : k === i - 1 ? [{ ...y, name: `${y.name} ${x.name}` }] : [y])))}><Icon n="merge" s={20} /></button>}
                <button type="button" aria-label={`${x.name} entfernen`} className="grid size-11 place-items-center text-muted" onClick={() => setRows((v) => v.filter((y) => y.key !== x.key))}><Icon n="trash" s={20} /></button>
              </div>
              {edit === x.key && <DraftFields x={x} onChange={(p) => upd(x.key, p)} />}
            </li>
          );
        })}
      </ul>
      <Btn icon="plus" onClick={() => { const k = uid(); const l = rows[rows.length - 1]; setRows([...rows, { ...(l ?? { brand: '', size: null, unit: null, packaging: '', packType: '', unitsPerPack: null, block: '', group: '' }), key: k, name: '' } as Draft]); setEdit(k); }}>Artikel hinzufügen</Btn>
      <div className="sticky bottom-[calc(96px+env(safe-area-inset-bottom))] rounded-2xl border border-line bg-card p-2 shadow-lg md:bottom-4"><Btn tone="ok" big icon="tick" className="w-full" disabled={!fresh.length} onClick={() => void save()}>{fresh.length} Artikel speichern</Btn></div>
      <Discard />
    </div>
  );
}
function AllEdit({ rows, setRows }: { rows: Draft[]; setRows: (f: (v: Draft[]) => Draft[]) => void }) {
  const x = rows[0];
  if (!x) return null;
  return (
    <details className="rounded-2xl border border-line bg-card p-4">
      <summary className="min-h-8 cursor-pointer font-semibold">Gemeinsame Angaben für alle ändern</summary>
      <DraftFields shared x={x} onChange={(p) => setRows((v) => v.map((y) => ({ ...y, ...p })))} />
    </details>
  );
}
function DraftFields({ x, onChange, shared }: { x: Draft; onChange: (p: Partial<Draft>) => void; shared?: boolean }) {
  const n = (s: string) => { const v = parseFloat(s.replace(',', '.')); return Number.isFinite(v) && v > 0 ? v : null; };
  return (
    <div className="mt-3 grid grid-cols-2 gap-3">
      <Field label="Marke">{(id) => <input id={id} className="field" value={x.brand} onChange={(e) => onChange({ brand: e.target.value })} />}</Field>
      {!shared && <Field label="Artikel">{(id) => <input id={id} className="field" value={x.name} onChange={(e) => onChange({ name: e.target.value })} />}</Field>}
      <Field label="Füllmenge (Liter)">{(id) => <input id={id} className="field" inputMode="decimal" defaultValue={x.size ? nf(x.size) : ''} onBlur={(e) => onChange({ size: n(e.target.value), unit: n(e.target.value) ? (x.unit ?? 'l') : null })} />}</Field>
      <Field label="Stück pro Karton">{(id) => <input id={id} className="field" inputMode="numeric" defaultValue={x.unitsPerPack ?? ''} onBlur={(e) => { const v = n(e.target.value); onChange({ unitsPerPack: v ? Math.round(v) : null, packType: v ? x.packType || 'Karton' : x.packType }); }} />}</Field>
      <Field label="Verpackung">{(id) => <input id={id} className="field" value={x.packaging} onChange={(e) => onChange({ packaging: e.target.value })} />}</Field>
      <Field label="Warengruppe">{(id) => <input id={id} className="field" value={x.group} onChange={(e) => onChange({ group: e.target.value })} />}</Field>
    </div>
  );
}
