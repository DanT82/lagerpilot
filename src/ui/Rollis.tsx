import { useState } from 'react';
import { MODE_LABEL, ROLLI_KINDS, sum, uid, type Rolli, type RolliKind } from '../core/types.ts';
import { articleLabel } from '../core/matcher.ts';
import { activeRollis } from '../core/ops.ts';
import { exports } from '../core/exports.ts';
import { ArticlePicker } from './Articles.tsx';
import { blankRolli } from './Record.tsx';
import { AgeBadge, Badge, Btn, Card, clock, Empty, Field, fmtDate, H, Icon, Modal, nf, Stepper } from './kit.tsx';
import { useApp } from './ctx.tsx';

const two = (n: number) => String(n).padStart(2, '0');
const STATUS = { open: 'Offen', progress: 'In Arbeit', done: 'Erledigt' };

export function RollisPage() {
  const { d, param, go, canWrite, save } = useApp();
  const [edit, setEdit] = useState<Rolli | null>(null);
  const [grp, setGrp] = useState('');
  const list = activeRollis(d);
  if (param && d.rollis[param]) return <RolliDetail r={d.rollis[param]} />;
  const groups = [...new Set(list.map((r) => r.group).filter(Boolean))].sort();
  return (
    <div className="grid gap-4">
      <div className="flex gap-2">
        <select id="grp" aria-label="Warengruppe filtern" className="field" value={grp} onChange={(e) => setGrp(e.target.value)}><option value="">Alle Warengruppen</option>{groups.map((g) => <option key={g}>{g}</option>)}</select>
        {canWrite && <Btn tone="primary" icon="plus" onClick={() => setEdit({ ...blankRolli(uid(), Math.max(0, ...list.map((r) => r.number)) + 1), items: {}, countedAt: null, countedBy: null })}>Rolli</Btn>}
        <Btn icon="file" aria-label="Lagerbestand als Excel-Datei" onClick={() => void save([...exports.stock(d), ...exports.summary(d)], 'LagerPilot Lagerbestand')} />
      </div>
      {!list.length && <Empty>Noch keine Rollis. Lege den ersten an oder starte einfach eine Aufnahme.</Empty>}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {list.filter((r) => !grp || r.group === grp).map((r) => {
          const n = Object.keys(r.items).length;
          const open = Object.values(d.open).filter((o) => o.rolliId === r.id).length;
          return (
            <button key={r.id} type="button" onClick={() => go('rollis', r.id)} className="grid content-start gap-2 rounded-2xl border border-line bg-card p-4 text-left">
              <span className="flex items-start justify-between gap-2"><span className="text-xl font-bold leading-tight">Rolli {two(r.number)}{r.label && ` – ${r.label}`}</span><AgeBadge at={r.countedAt} settings={d.settings} /></span>
              <span className="text-lg"><b className="num">{nf(sum(r.items))}</b> Einzelpackungen, <b className="num">{n}</b> Artikel</span>
              <span className="text-base text-muted">{r.countedAt ? `${fmtDate(r.countedAt)} durch ${r.countedBy}` : 'Noch nicht aufgenommen'}</span>
              {(r.kind !== 'regular' || open > 0) && <span className="flex flex-wrap gap-2">{r.kind !== 'regular' && <Badge>{ROLLI_KINDS[r.kind]}</Badge>}{open > 0 && <Badge icon="warn" className="bg-warnbg text-warn">{open} zu prüfen</Badge>}</span>}
            </button>
          );
        })}
      </div>
      {edit && <RolliForm r={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

function RolliForm({ r, onClose }: { r: Rolli; onClose: () => void }) {
  const { d, run } = useApp();
  const [v, setV] = useState(r);
  const [num, setNum] = useState(String(r.number));
  const groups = [...new Set(Object.values(d.articles).map((a) => a.group).filter(Boolean))] as string[];
  const save = async () => {
    const { items: _i, countedAt: _a, countedBy: _b, ...row } = v;
    if (await run({ kind: 'rolli', expected: r.version, row: { ...row, number: Math.max(1, parseInt(num, 10) || r.number) } }, `Rolli ${num} gespeichert`)) onClose();
  };
  return (
    <Modal title={r.version ? `Rolli ${r.number} bearbeiten` : 'Neuer Rolli'} onClose={onClose}>
      <div className="grid gap-3">
        <div className="grid grid-cols-[96px_minmax(0,1fr)] gap-3">
          <Field label="Nummer">{(id) => <input id={id} inputMode="numeric" className="field" value={num} onChange={(e) => setNum(e.target.value)} />}</Field>
          <Field label="Bezeichnung">{(id) => <input id={id} className="field" value={v.label} onChange={(e) => setV({ ...v, label: e.target.value })} />}</Field>
        </div>
        <Field label="Warengruppe" hint="Danach werden Zähldurchgänge und Vergleiche gebildet.">{(id) => <><input id={id} list="groups" className="field" value={v.group} onChange={(e) => setV({ ...v, group: e.target.value })} /><datalist id="groups">{groups.map((g) => <option key={g} value={g} />)}</datalist></>}</Field>
        <Field label="Restantenart">{(id) => <select id={id} className="field" value={v.kind} onChange={(e) => setV({ ...v, kind: e.target.value as RolliKind })}>{Object.entries(ROLLI_KINDS).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>}</Field>
        <Field label="Standort">{(id) => <input id={id} className="field" value={v.location} onChange={(e) => setV({ ...v, location: e.target.value })} />}</Field>
        <Field label="Bearbeitungsstatus">{(id) => <select id={id} className="field" value={v.status} onChange={(e) => setV({ ...v, status: e.target.value as Rolli['status'] })}>{Object.entries(STATUS).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>}</Field>
        <Field label="Notizen">{(id) => <textarea id={id} rows={2} className="field" value={v.notes} onChange={(e) => setV({ ...v, notes: e.target.value })} />}</Field>
        <Btn tone="ok" big icon="tick" onClick={() => void save()}>Speichern</Btn>
      </div>
    </Modal>
  );
}

function RolliDetail({ r }: { r: Rolli }) {
  const { d, ix, go, run, record, canWrite, save } = useApp();
  const [dlg, setDlg] = useState<null | 'edit' | 'clear' | 'delete' | 'correct'>(null);
  const [move, setMove] = useState<string | null>(null);
  const label = (id: string) => (d.articles[id] ? articleLabel(d.articles[id], ix.byId.values()) : id);
  const items = Object.entries(r.items).sort((a, b) => label(a[0]).localeCompare(label(b[0]), 'de'));
  const hist = d.recordings.filter((x) => x.rolliId === r.id).reverse();
  const rec = (mode: string) => record('stock', { mode, rolliId: r.id, version: r.version });
  const book = (mode: 'clear' | 'restore', lines: Record<string, number>, t: string, note: string) => run({ kind: 'book', rolliId: r.id, mode, lines, transcript: note, durationSec: 0, open: [], expected: r.version }, t);
  return (
    <div className="grid gap-4">
      <Btn tone="quiet" icon="back" className="justify-self-start px-0!" onClick={() => go('rollis')}>Alle Rollis</Btn>
      <Card>
        <div className="flex items-start justify-between gap-2"><h2 className="text-2xl font-bold leading-tight">Rolli {two(r.number)}{r.label && ` – ${r.label}`}</h2>{canWrite && !r.deletedAt && <button type="button" aria-label="Angaben bearbeiten" className="-m-2 grid size-12 place-items-center" onClick={() => setDlg('edit')}><Icon n="edit" /></button>}</div>
        <p className="mt-1 text-lg"><b className="num">{nf(sum(r.items))}</b> Einzelpackungen, <b className="num">{items.length}</b> Artikel</p>
        <div className="mt-2 flex flex-wrap items-center gap-2"><AgeBadge at={r.countedAt} settings={d.settings} /><Badge>{ROLLI_KINDS[r.kind]}</Badge><Badge>{STATUS[r.status]}</Badge></div>
        <p className="mt-2 text-base text-muted">{r.countedAt ? `Zuletzt aufgenommen am ${fmtDate(r.countedAt)} durch ${r.countedBy}. Spätere Entnahmen sind nicht enthalten.` : 'Noch nicht vollständig aufgenommen.'}{r.location && ` Standort: ${r.location}.`}</p>
        {r.notes && <p className="mt-2 whitespace-pre-line">{r.notes}</p>}
        {r.deletedAt && <div className="mt-3 grid gap-2"><p className="font-semibold text-bad">Dieser Rolli ist gelöscht.</p>{canWrite && <Btn onClick={() => void run({ kind: 'rolli_delete', rolliId: r.id, deleted: false }, 'Rolli wiederhergestellt')}>Wiederherstellen</Btn>}</div>}
        {canWrite && !r.deletedAt && (
          <div className="mt-4 grid gap-2">
            <Btn tone="primary" big icon="mic" onClick={() => rec('full')}>Neu aufnehmen (ersetzt)</Btn>
            <div className="grid grid-cols-2 gap-2"><Btn icon="plus" onClick={() => rec('add')}>Ergänzen</Btn><Btn icon="edit" onClick={() => setDlg('correct')}>Korrigieren</Btn></div>
          </div>
        )}
      </Card>
      <Card>
        <H right={items.length ? <Btn tone="quiet" icon="file" onClick={() => void save(exports.rolli(d, r), `LagerPilot Rolli ${two(r.number)}`)}>Excel</Btn> : null}>Inhalt</H>
        {!items.length && <p className="text-muted">Leer.</p>}
        <ul className="divide-y divide-line">
          {items.map(([id, q]) => (
            <li key={id} className="flex min-h-13 items-center gap-2 py-1"><span className="min-w-0 flex-1 text-lg font-semibold leading-snug">{label(id)}</span><span className="num text-xl font-bold">{nf(q)}</span>{canWrite && !r.deletedAt && <button type="button" aria-label={`${label(id)} verschieben`} className="grid size-12 place-items-center text-link" onClick={() => setMove(id)}><Icon n="move" s={22} /></button>}</li>
          ))}
        </ul>
        {canWrite && !r.deletedAt && <div className="mt-3 flex flex-wrap gap-2">{items.length > 0 && <Btn tone="danger" onClick={() => setDlg('clear')}>Rolli leeren</Btn>}<Btn tone="danger" icon="trash" onClick={() => setDlg('delete')}>Rolli löschen</Btn></div>}
      </Card>
      <Card>
        <H>Historie</H>
        {!hist.length && <p className="text-muted">Noch keine Einträge.</p>}
        <ul className="grid gap-2">
          {hist.slice(0, 40).map((h) => (
            <li key={h.id}>
              <details className="rounded-xl bg-soft px-3 py-2">
                <summary className="min-h-10 cursor-pointer py-1"><b>{MODE_LABEL[h.mode]}</b> · {nf(sum(h.after))} Stück<span className="block text-base text-muted">{fmtDate(h.createdAt)}, {h.by}{h.durationSec ? `, ${clock(Math.round(h.durationSec))} Min.` : ''}</span></summary>
                {h.transcript && <p className="mt-1 text-base italic text-muted">„{h.transcript.replace(/\n/g, ' ')}“</p>}
                <ul className="mt-2 text-base">{Object.entries(h.after).map(([id, q]) => <li key={id} className="flex justify-between gap-3"><span>{label(id)}</span><b className="num">{q}</b></li>)}</ul>
                {canWrite && !r.deletedAt && h !== hist[0] && <Btn className="mt-2" icon="undo" onClick={() => void book('restore', h.after, 'Stand wiederhergestellt', `Stand vom ${fmtDate(h.createdAt)} wiederhergestellt`)}>Diesen Stand wiederherstellen</Btn>}
              </details>
            </li>
          ))}
        </ul>
      </Card>
      {dlg === 'edit' && <RolliForm r={r} onClose={() => setDlg(null)} />}
      {dlg === 'correct' && <Correct r={r} onVoice={() => rec('correct')} onClose={() => setDlg(null)} />}
      {dlg === 'clear' && <Modal title={`Rolli ${r.number} leeren?`} onClose={() => setDlg(null)}><p className="mb-4">Der Bestand von {nf(sum(r.items))} Stück wird auf null gesetzt. Über die Historie kannst du ihn zurückholen.</p><Btn tone="primary" big className="w-full" onClick={async () => { if (await book('clear', {}, 'Rolli geleert', '')) setDlg(null); }}>Ja, Rolli ist leer</Btn></Modal>}
      {dlg === 'delete' && <Modal title={`Rolli ${r.number} löschen?`} onClose={() => setDlg(null)}><p className="mb-4">Er verschwindet aus Übersicht und Suche. Die Historie bleibt, und unter Einstellungen kannst du ihn wiederherstellen.</p><Btn tone="danger" big icon="trash" className="w-full" onClick={async () => { if (await run({ kind: 'rolli_delete', rolliId: r.id, deleted: true }, 'Rolli gelöscht')) go('rollis'); }}>Rolli löschen</Btn></Modal>}
      {move && <Move r={r} articleId={move} name={label(move)} onClose={() => setMove(null)} />}
    </div>
  );
}

function Correct({ r, onClose, onVoice }: { r: Rolli; onClose: () => void; onVoice: () => void }) {
  const { d, ix, run } = useApp();
  const [v, setV] = useState<Record<string, number>>({});
  const [ver] = useState(r.version);
  const [pick, setPick] = useState(false);
  const label = (id: string) => (d.articles[id] ? articleLabel(d.articles[id], ix.byId.values()) : id);
  const all = { ...r.items, ...v };
  const ch = Object.fromEntries(Object.entries(v).filter(([id, q]) => q !== (r.items[id] ?? 0)));
  return (
    <Modal title={`Rolli ${r.number} korrigieren`} onClose={onClose}>
      <Btn icon="mic" className="w-full" onClick={onVoice}>Per Sprache korrigieren</Btn>
      <ul className="my-3 divide-y divide-line">{Object.keys(all).sort((a, b) => label(a).localeCompare(label(b), 'de')).map((id) => <li key={id} className="flex flex-wrap items-center justify-between gap-2 py-2"><span className="min-w-0 flex-1 basis-36 font-semibold">{label(id)}</span><Stepper label={label(id)} value={all[id]} onChange={(q) => setV({ ...v, [id]: q ?? 0 })} /></li>)}</ul>
      <div className="grid gap-2"><Btn icon="plus" onClick={() => setPick(true)}>Artikel hinzufügen</Btn><Btn tone="ok" big icon="tick" disabled={!Object.keys(ch).length} onClick={async () => { if (await run({ kind: 'book', rolliId: r.id, mode: 'correct', lines: ch, transcript: 'Von Hand korrigiert', durationSec: 0, open: [], expected: ver }, 'Korrektur gespeichert')) onClose(); }}>Korrektur speichern</Btn></div>
      {pick && <ArticlePicker onClose={() => setPick(false)} onPick={(id) => { setPick(false); setV({ ...v, [id]: all[id] ?? 1 }); }} />}
    </Modal>
  );
}
function Move({ r, articleId, name, onClose }: { r: Rolli; articleId: string; name: string; onClose: () => void }) {
  const { d, run } = useApp();
  const [q, setQ] = useState<number | null>(r.items[articleId] ?? 0);
  const [to, setTo] = useState<string | null>(null);
  const max = r.items[articleId] ?? 0;
  return (
    <Modal title={`${name} verschieben`} onClose={onClose}>
      <div className="mb-3 flex items-center justify-between gap-2"><span>Menge (von {max})</span><Stepper label="Menge" value={q} onChange={(v) => setQ(Math.min(max, Math.max(1, v ?? 1)))} /></div>
      <p className="mb-2 font-semibold">Auf welchen Rolli?</p>
      <div className="mb-4 flex flex-wrap gap-2">{activeRollis(d).filter((x) => x.id !== r.id).map((x) => <button key={x.id} type="button" aria-pressed={to === x.id} aria-label={`Rolli ${x.number}`} onClick={() => setTo(x.id)} className={`num grid min-h-12 min-w-12 place-items-center rounded-xl border px-3 text-lg font-bold ${to === x.id ? 'border-transparent bg-navy text-onnavy' : 'border-line'}`}>{x.number}</button>)}</div>
      <Btn tone="ok" big icon="move" className="w-full" disabled={!to || !q} onClick={async () => { if (to && q && (await run({ kind: 'move', fromId: r.id, toId: to, articleId, qty: q }, `${q} Stück verschoben`))) onClose(); }}>Verschieben</Btn>
    </Modal>
  );
}
