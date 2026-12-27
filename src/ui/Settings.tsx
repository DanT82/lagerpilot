import { useEffect, useState } from 'react';
import type { Settings } from '../core/types.ts';
import { MODE_LABEL } from '../core/types.ts';
import { exports } from '../core/exports.ts';
import { Btn, Card, Field, fmtDate, H, Modal, Seg } from './kit.tsx';
import { useApp, type CloudInfo } from './ctx.tsx';

export function SettingsPage() {
  const app = useApp();
  const { d, run, prefs, setPrefs, isAdmin, cloud, store, save, saveJson, exitDemo, toast } = app;
  const [s, setS] = useState<Settings>(d.settings);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [reset, setReset] = useState(false);
  useEffect(() => setS(d.settings), [d.settings]);
  const N = (label: string, k: 'freshDays' | 'staleDays' | 'startRollis' | 'targetRollis' | 'startUnits' | 'targetUnits', nullable = false) => (
    <Field label={label}>{(id) => <input id={id} inputMode="numeric" className="field" value={s[k] ?? ''} onChange={(e) => { const n = parseInt(e.target.value, 10); setS({ ...s, [k]: Number.isFinite(n) ? n : nullable ? null : 0 }); }} />}</Field>
  );
  const put = (v: Settings, t = 'Einstellungen gespeichert') => run({ kind: 'settings', settings: v }, t);
  const dirty = JSON.stringify(s) !== JSON.stringify(d.settings);
  const gone = Object.values(d.rollis).filter((r) => r.deletedAt);
  return (
    <div className="grid gap-4">
      <Card>
        <H>Darstellung und Sprache</H>
        <Seg label="Farbschema" value={prefs.theme} onChange={(theme) => setPrefs({ theme })} options={[['auto', 'Automatisch'], ['light', 'Hell'], ['dark', 'Dunkel']]} />
        <div className="mt-3 grid">
          {([['voiceReplies', 'Antworten der Suche vorlesen'], ['voiceDialog', 'Rückfragen nach der Aufnahme per Sprache stellen']] as const).map(([k, t]) => <label key={k} className="flex min-h-12 items-center gap-3"><input type="checkbox" className="size-6 shrink-0 accent-navy" checked={prefs[k]} onChange={(e) => setPrefs({ [k]: e.target.checked })} />{t}</label>)}
        </div>
        {<Field label="Spracherkennung" hint="Automatisch nutzt Deepgram, falls eingerichtet, sonst die Erkennung des Browsers.">{(id) => <select id={id} className="field" value={prefs.engine} onChange={(e) => setPrefs({ engine: e.target.value as 'auto' | 'browser' | 'keyboard' })}><option value="auto">Automatisch (empfohlen)</option><option value="browser">Nur Browser</option><option value="keyboard">Mikrofon der Handytastatur</option></select>}</Field>}
      </Card>
      <Card>
        <H>Ziele und Fristen</H>
        <fieldset disabled={!isAdmin} className="grid grid-cols-2 gap-3">
          {N('Grün bis (Tage)', 'freshDays')}{N('Orange bis (Tage)', 'staleDays')}{N('Rollis am Start', 'startRollis')}{N('Rollis als Ziel', 'targetRollis')}{N('Stück am Start', 'startUnits', true)}{N('Stück als Ziel', 'targetUnits', true)}
        </fieldset>
        {isAdmin ? <Btn tone="ok" className="mt-3 w-full" disabled={!dirty} onClick={() => { if (s.staleDays <= s.freshDays) return toast('„Orange bis“ muss größer sein als „Grün bis“.', 'bad'); void put(s); }}>Speichern</Btn> : <p className="mt-2 text-base text-muted">Nur die Leitung kann das ändern.</p>}
      </Card>
      <Card>
        <H>Hörfehler</H>
        <p className="mb-2 text-base text-muted">Wird links verstanden, meint die App rechts.</p>
        <ul className="divide-y divide-line">{s.corrections.map((c, i) => <li key={c.from + i} className="flex min-h-12 items-center justify-between gap-2"><span>{c.from} → <b>{c.to}</b></span>{isAdmin && <Btn tone="quiet" icon="trash" aria-label={`${c.from} entfernen`} onClick={() => void put({ ...d.settings, corrections: d.settings.corrections.filter((x) => x.from !== c.from) }, 'Entfernt')} />}</li>)}</ul>
        {isAdmin && <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (from.trim() && to.trim()) { void put({ ...d.settings, corrections: [...d.settings.corrections.filter((x) => x.from !== from.trim().toLowerCase()), { from: from.trim().toLowerCase(), to: to.trim().toLowerCase() }] }, 'Gemerkt'); setFrom(''); setTo(''); } }}><input id="cf" aria-label="verstanden" placeholder="verstanden" className="field" value={from} onChange={(e) => setFrom(e.target.value)} /><input id="ct" aria-label="gemeint" placeholder="gemeint" className="field" value={to} onChange={(e) => setTo(e.target.value)} /><Btn type="submit" icon="plus" aria-label="Hinzufügen" /></form>}
      </Card>
      {cloud && <Team cloud={cloud} />}
      <Card>
        <H>Daten sichern</H>
        <div className="grid gap-2 sm:grid-cols-2">
          <Btn icon="file" onClick={() => void save([...exports.articles(d), ...exports.stock(d), ...exports.summary(d), ...exports.checks(d), ...exports.checks(d, undefined, true), ...exports.history(d)], 'LagerPilot Gesamtexport')}>Alles als Excel</Btn>
          <Btn icon="file" onClick={() => void saveJson(d, 'LagerPilot Sicherung')}>Komplette Sicherung</Btn>
        </div>
      </Card>
      {gone.length > 0 && <Card><H>Gelöschte Rollis</H><ul className="divide-y divide-line">{gone.map((r) => <li key={r.id} className="flex min-h-13 items-center justify-between gap-2"><button type="button" className="min-h-11 text-left text-link" onClick={() => app.go('rollis', r.id)}>Rolli {r.number}{r.label && ` – ${r.label}`}</button>{app.canWrite && <Btn onClick={() => void run({ kind: 'rolli_delete', rolliId: r.id, deleted: false }, 'Rolli wiederhergestellt')}>Zurückholen</Btn>}</li>)}</ul></Card>}
      <Log cloud={cloud} />
      {store.demo && (
        <Card>
          <H>Demomodus</H>
          <p className="mb-3 text-base text-muted">Alle Daten sind Beispiele und liegen nur in diesem Browser.</p>
          <div className="grid gap-2"><Btn onClick={() => setReset(true)}>Beispieldaten neu laden oder leeren</Btn>{exitDemo && <Btn tone="primary" onClick={exitDemo}>Demo verlassen</Btn>}</div>
        </Card>
      )}
      {cloud && <Btn tone="danger" onClick={() => void cloud.signOut()}>Abmelden</Btn>}
      <p className="text-center text-sm text-muted">LagerPilot 1.0{BUILD}{cloud && ` · ${cloud.market}`}</p>
      {reset && <Modal title="Demo zurücksetzen" onClose={() => setReset(false)}><p className="mb-3">Deine Änderungen in der Demo gehen verloren.</p><div className="grid gap-2"><Btn tone="primary" onClick={() => void store.resetDemo().then(() => { setReset(false); toast('Beispieldaten geladen'); })}>Beispieldaten neu laden</Btn><Btn tone="danger" onClick={() => void store.emptyDemo().then(() => { setReset(false); toast('Demo ist leer'); app.go('dashboard'); })}>Ganz leer starten</Btn></div></Modal>}
    </div>
  );
}
declare const __BUILD__: string | undefined;
/** Zeitpunkt des Baus, damit man sieht, ob ein Update angekommen ist */
const BUILD = typeof __BUILD__ === 'string' ? `, Stand ${fmtDate(__BUILD__)}` : '';
const ROLE: Record<string, string> = { admin: 'Leitung (Administrator)', deputy: 'Stellvertretung', viewer: 'Nur lesen' };
function Team({ cloud }: { cloud: CloudInfo }) {
  const { toast } = useApp();
  const [m, setM] = useState<Awaited<ReturnType<CloudInfo['members']>>>([]);
  const [inv, setInv] = useState<Awaited<ReturnType<CloudInfo['invites']>>>([]);
  const [f, setF] = useState({ email: '', name: '', role: 'deputy' });
  const admin = cloud.role === 'admin';
  const load = () => { void cloud.members().then(setM).catch(() => {}); if (admin) void cloud.invites().then(setInv).catch(() => {}); };
  useEffect(load, []);
  const act = (p: Promise<void>, t: string) => p.then(() => { toast(t); load(); }).catch(() => toast('Das hat nicht geklappt. Bist du online?', 'bad'));
  return (
    <Card>
      <H>Team</H>
      <ul className="divide-y divide-line">
        {m.map((x) => <li key={x.id} className="flex flex-wrap items-center justify-between gap-2 py-2"><b>{x.name}{x.self && ' (du)'}</b>{admin && !x.self ? <span className="flex gap-2"><select aria-label={`Rolle von ${x.name}`} className="field w-auto!" value={x.role} onChange={(e) => void act(cloud.setRole(x.id, e.target.value), 'Rolle geändert')}>{Object.entries(ROLE).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select><Btn tone="danger" icon="trash" aria-label={`${x.name} entfernen`} onClick={() => void act(cloud.remove(x.id), `${x.name} entfernt`)} /></span> : <span className="text-muted">{ROLE[x.role]}</span>}</li>)}
        {inv.map((x) => <li key={x.email} className="flex items-center justify-between gap-2 py-2"><span>{x.name}<span className="block text-base text-muted">{x.email}, noch nicht angemeldet</span></span><Btn tone="quiet" icon="trash" aria-label={`Freigabe für ${x.name} löschen`} onClick={() => void act(cloud.uninvite(x.email), 'Freigabe gelöscht')} /></li>)}
      </ul>
      {admin && <form className="mt-3 grid gap-2" onSubmit={(e) => { e.preventDefault(); void act(cloud.invite(f.email.trim().toLowerCase(), f.name.trim(), f.role), 'Freigegeben').then(() => setF({ email: '', name: '', role: 'deputy' })); }}><p className="text-base text-muted">Person freigeben: Lege zuerst in Supabase einen Zugang mit derselben E-Mail an (siehe Anleitung).</p><input id="iv-n" required aria-label="Name" placeholder="Name" className="field" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /><input id="iv-e" required type="email" aria-label="E-Mail" placeholder="E-Mail" className="field" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /><select id="iv-r" aria-label="Rolle" className="field" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}>{Object.entries(ROLE).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select><Btn type="submit" tone="primary">Freigeben</Btn></form>}
    </Card>
  );
}
const KIND: Record<string, string> = { article: 'Artikel geändert', articles: 'Artikel angelegt', articles_delete: 'Artikel gelöscht', rolli: 'Rolli-Angaben geändert', rolli_delete: 'Rolli gelöscht oder zurückgeholt', book: 'Bestand gebucht', move: 'Artikel verschoben', open_resolve: 'Zuordnung geklärt', run_start: 'Zähldurchgang gestartet', run_finish: 'Zähldurchgang abgeschlossen', run_cancel: 'Zähldurchgang abgebrochen', check_start: 'Bestandskontrolle gestartet', check_line: 'Kontrollwert eingetragen', check_finish: 'Bestandskontrolle abgeschlossen', settings: 'Einstellungen geändert' };
function Log({ cloud }: { cloud: CloudInfo | null }) {
  const { d } = useApp();
  const [l, setL] = useState<{ at: string; by: string; t: string }[] | null>(null);
  const load = () => { if (cloud) void cloud.log().then((x) => setL(x.map((y) => ({ at: y.at, by: y.by, t: KIND[y.kind] ?? y.kind })))).catch(() => setL([])); else setL([...d.recordings].reverse().slice(0, 100).map((r) => ({ at: r.createdAt, by: r.by, t: `Rolli ${r.rolliNumber}: ${MODE_LABEL[r.mode]}` }))); };
  return <details className="rounded-2xl border border-line bg-card p-4" onToggle={(e) => e.currentTarget.open && load()}><summary className="min-h-9 cursor-pointer text-xl font-bold">Änderungsprotokoll</summary><ul className="mt-2 divide-y divide-line">{l?.map((x, i) => <li key={i} className="py-2">{x.t}<span className="block text-base text-muted">{fmtDate(x.at)}, {x.by}</span></li>)}{l && !l.length && <li className="py-2 text-muted">Keine Einträge.</li>}</ul></details>;
}
