import { useEffect, useMemo, useState } from 'react';
import { uid, type CheckLine, type StockCheck } from '../core/types.ts';
import { articleLabel } from '../core/matcher.ts';
import { checkDiff, checkTotal, snapshot } from '../core/ops.ts';
import { openPieces, parseDictation } from '../core/dictation.ts';
import { exports } from '../core/exports.ts';
import { recorder, textOf } from '../speech/recorder.ts';
import { Live, TypeIn } from './Record.tsx';
import { ArticlePicker } from './Articles.tsx';
import { Badge, Btn, Card, Empty, Field, fmtDate, H, Icon, Modal, nf, Note, Seg, Stepper } from './kit.tsx';
import { useApp, useRec } from './ctx.tsx';

export function CheckPage() {
  const { d, param, go, canWrite, save } = useApp();
  const [neu, setNeu] = useState(false);
  const c = param ? d.checks[param] : null;
  if (c) return <CheckView c={c} />;
  const list = Object.values(d.checks).sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  return (
    <div className="grid gap-4">
      <Note tone="info">Hier vergleichst du Lager und Regal mit dem System. Die Korrektur selbst buchst du wie gewohnt am MDE-Gerät.</Note>
      {canWrite && <Btn tone="primary" big icon="plus" onClick={() => setNeu(true)}>Neue Bestandskontrolle</Btn>}
      {!list.length && <Empty>Noch keine Kontrolle. Die App addiert zuerst alle Rollis, danach zählst du nur noch das Regal.</Empty>}
      {list.map((x) => {
        const l = Object.values(x.lines);
        const done = l.filter((y) => y.done).length;
        const diff = l.filter((y) => checkDiff(y)).length;
        return <button key={x.id} type="button" className="grid gap-1 rounded-2xl border border-line bg-card p-4 text-left" onClick={() => go('kontrolle', x.id)}><span className="flex items-start justify-between gap-2"><b className="text-lg">{x.title}</b><Badge className={x.completedAt ? 'bg-okbg text-ok' : 'bg-warnbg text-warn'}>{x.completedAt ? 'Abgeschlossen' : 'Offen'}</Badge></span><span className="text-base text-muted">{fmtDate(x.startedAt)}, {x.by}</span><span>{done} von {l.length} erledigt{diff > 0 && `, ${diff} Abweichungen`}</span></button>;
      })}
      {list.length > 0 && <div className="grid grid-cols-2 gap-2"><Btn icon="file" onClick={() => void save(exports.checks(d), 'LagerPilot Bestandskontrollen')}>Kontrollen</Btn><Btn icon="file" onClick={() => void save(exports.checks(d, undefined, true), 'LagerPilot Abweichungen')}>Abweichungen</Btn></div>}
      {neu && <NewCheck onClose={() => setNeu(false)} />}
    </div>
  );
}

function NewCheck({ onClose }: { onClose: () => void }) {
  const { d, run, go } = useApp();
  const stock = snapshot(d, '').byArticle;
  const groups = [...new Set(Object.values(d.articles).map((a) => a.group).filter(Boolean))].sort() as string[];
  const [g, setG] = useState(groups[0] ?? '');
  const [all, setAll] = useState(false);
  const ids = Object.values(d.articles).filter((a) => (!g || a.group === g) && ((a.active && all) || stock[a.id])).map((a) => a.id);
  const start = async () => {
    const checkId = uid();
    const lines: CheckLine[] = ids.map((articleId) => ({ articleId, stock: stock[articleId] ?? 0, shelf: null, extra: null, system: null, done: false }));
    if (await run({ kind: 'check_start', checkId, title: `Kontrolle ${g || 'Gesamt'}`, lines })) go('kontrolle', checkId);
  };
  return (
    <Modal title="Neue Bestandskontrolle" onClose={onClose}>
      <div className="grid gap-3">
        <Field label="Warengruppe">{(id) => <select id={id} className="field" value={g} onChange={(e) => setG(e.target.value)}><option value="">Alle</option>{groups.map((x) => <option key={x}>{x}</option>)}</select>}</Field>
        <label className="flex min-h-11 items-center gap-3"><input type="checkbox" className="size-6 shrink-0 accent-navy" checked={all} onChange={(e) => setAll(e.target.checked)} />Auch Artikel ohne Lagerbestand kontrollieren</label>
        <p>{ids.length} Artikel in der Liste. Der Lagerbestand wird jetzt aus allen Rollis zusammengerechnet.</p>
        <Btn tone="ok" big disabled={!ids.length} onClick={() => void start()}>Kontrolle starten</Btn>
      </div>
    </Modal>
  );
}

function CheckView({ c }: { c: StockCheck }) {
  const { d, ix, go, run, canWrite, record, save, toast } = useApp();
  const r = useRec();
  const [show, setShow] = useState<'open' | 'all' | 'diff'>('open');
  const [end, setEnd] = useState(false);
  const [pick, setPick] = useState(false);
  const [exp, setExp] = useState<string | null>(null);
  const label = (id: string) => (d.articles[id] ? articleLabel(d.articles[id], ix.byId.values()) : id);
  const edit = canWrite && !c.completedAt;
  const lines = Object.values(c.lines).sort((a, b) => (d.articles[a.articleId]?.shelfOrder ?? 1e9) - (d.articles[b.articleId]?.shelfOrder ?? 1e9) || label(a.articleId).localeCompare(label(b.articleId), 'de'));
  const upd = (l: CheckLine, p: Partial<CheckLine>) => run({ kind: 'check_line', checkId: c.id, line: { ...l, ...p } });
  const vis = lines.filter((l) => (show === 'open' ? !l.done : show === 'diff' ? !!checkDiff(l) : true));
  const live = r.purpose === 'shelf' && r.phase !== 'idle';
  const text = live ? textOf(r) : '';
  const res = useMemo(() => parseDictation(text, ix), [text, ix]);
  useEffect(() => {
    if (live && res.closed && r.phase === 'recording') void recorder.finish(false);
  }, [res.closed]);
  const apply = async () => {
    for (const x of res.lines) await upd(c.lines[x.articleId] ?? { articleId: x.articleId, stock: 0, shelf: null, extra: null, system: null, done: false }, { shelf: x.qty });
    toast(`${res.lines.length} Regalbestände übernommen`);
    await recorder.clear();
  };
  if (live)
    return (
      <div className="grid gap-4">
        <Live title="Regalbestand zählen" />
        <Card>
          <H>{res.lines.length} gezählt</H>
          <p className="mb-2 text-base text-muted">Zum Beispiel: „Albi Orange sechzehn, Albi Multivitamin zehn“.</p>
          <ul className="divide-y divide-line">{[...res.lines].reverse().map((l) => <li key={l.key} className="flex justify-between gap-3 py-2 text-lg"><b>{label(l.articleId)}</b><b className="num">{l.qty}</b></li>)}{res.open.map((o) => <li key={o.key} className="py-2 text-warn">„{o.raw}“ nicht eindeutig{openPieces(o, null) === null ? '' : `, Menge ${o.qty}`}. Bitte in der Liste von Hand eintragen.</li>)}</ul>
        </Card>
        <Btn icon="undo" onClick={() => recorder.inject('Letzten Artikel löschen')}>Letzten löschen</Btn>
        <Btn tone="ok" big icon="tick" onClick={async () => { await recorder.finish(false); await apply(); }}>Übernehmen</Btn>
        <TypeIn placeholder="z. B. Albi Orange sechzehn" />
        <Btn tone="quiet" onClick={() => void recorder.clear()}>Abbrechen</Btn>
      </div>
    );
  return (
    <div className="grid gap-4">
      <Btn tone="quiet" icon="back" className="justify-self-start px-0!" onClick={() => go('kontrolle')}>Alle Kontrollen</Btn>
      <Card>
        <H right={<Btn tone="quiet" icon="file" onClick={() => void save(exports.checks(d, c), `LagerPilot ${c.title}`)}>Excel</Btn>}>{c.title}</H>
        <p className="text-base text-muted">Lagerbestand vom {fmtDate(c.startedAt)}, berechnet aus den letzten Aufnahmen.</p>
        <p className="mt-1">{lines.filter((l) => l.done).length} von {lines.length} erledigt, {lines.filter((l) => l.shelf === null).length} Regale noch nicht gezählt.</p>
        {edit && <div className="mt-3 grid gap-2"><Btn tone="primary" big icon="mic" onClick={() => record('shelf')}>Regal einsprechen</Btn><div className="grid grid-cols-2 gap-2"><Btn icon="plus" onClick={() => setPick(true)}>Artikel</Btn><Btn icon="tick" onClick={() => setEnd(true)}>Abschließen</Btn></div></div>}
      </Card>
      <Seg label="Anzeige" value={show} onChange={setShow} options={[['open', 'Offen'], ['diff', 'Abweichung'], ['all', 'Alle']]} />
      {!vis.length && <Empty>{show === 'open' ? 'Alles erledigt.' : 'Keine Einträge.'}</Empty>}
      <ul className="grid gap-3 lg:grid-cols-2">
        {vis.map((l) => {
          const t = checkTotal(l);
          const df = checkDiff(l);
          const n = label(l.articleId);
          return (
            <li key={l.articleId} className="grid gap-3 rounded-2xl border border-line bg-card p-4">
              <div className="flex items-start justify-between gap-2"><b className="text-lg leading-snug">{n}</b>{edit ? <button type="button" aria-pressed={l.done} aria-label={`${n} erledigt`} onClick={() => void upd(l, { done: !l.done })} className={`-mt-1 grid size-12 place-items-center rounded-xl border-2 ${l.done ? 'border-transparent bg-[#1a7a43] text-white' : 'border-line text-muted'}`}><Icon n="tick" /></button> : l.done && <Badge className="bg-okbg text-ok">Erledigt</Badge>}</div>
              <div className="grid grid-cols-3 gap-2 text-center">
                {([['Lager', nf(l.stock)], ['Regal', l.shelf === null ? 'offen' : nf(l.shelf)], ['Gesamt', t === null ? '–' : nf(t)]] as const).map(([k, v]) => <div key={k} className="rounded-xl bg-soft p-2"><div className="text-sm text-muted">{k}</div><div className={`num text-xl font-bold ${v === 'offen' ? 'text-warn' : ''}`}>{v}</div></div>)}
              </div>
              {df !== null && df !== 0 && <Badge className="justify-self-start bg-badbg text-bad" icon="warn">{df > 0 ? `${df} mehr als im System` : `${-df} weniger als im System`}</Badge>}
              {df === 0 && <Badge className="justify-self-start bg-okbg text-ok" icon="tick">Stimmt mit System überein</Badge>}
              {edit && <div className="flex flex-wrap items-center justify-between gap-2"><span className="font-semibold">Regal</span><Stepper nullable label={`Regal ${n}`} value={l.shelf} onChange={(v) => void upd(l, { shelf: v })} /></div>}
              {edit && (exp === l.articleId || l.extra !== null || l.system !== null ? (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2"><span className="font-semibold">Zweitplatzierung</span><Stepper nullable label={`Zweitplatzierung ${n}`} value={l.extra} onChange={(v) => void upd(l, { extra: v })} /></div>
                  <div className="flex flex-wrap items-center justify-between gap-2"><span className="font-semibold">Systembestand</span><Stepper nullable label={`Systembestand ${n}`} value={l.system} onChange={(v) => void upd(l, { system: v })} /></div>
                </>
              ) : <Btn tone="quiet" className="justify-self-start px-0!" onClick={() => setExp(l.articleId)}>Zweitplatzierung oder Systembestand</Btn>)}
            </li>
          );
        })}
      </ul>
      {pick && <ArticlePicker onClose={() => setPick(false)} onPick={(id) => { setPick(false); if (!c.lines[id]) void upd({ articleId: id, stock: snapshot(d, '').byArticle[id] ?? 0, shelf: null, extra: null, system: null, done: false }, {}); }} />}
      {end && <Modal title="Kontrolle abschließen?" onClose={() => setEnd(false)}><p className="mb-4">{lines.filter((l) => l.shelf === null).length ? `${lines.filter((l) => l.shelf === null).length} Regale sind noch nicht gezählt. Sie bleiben als offen gespeichert, nicht als null.` : 'Alle Regale sind gezählt.'}</p><Btn tone="ok" big className="w-full" onClick={async () => { if (await run({ kind: 'check_finish', checkId: c.id }, 'Kontrolle gespeichert')) go('kontrolle'); }}>Abschließen</Btn></Modal>}
    </div>
  );
}
