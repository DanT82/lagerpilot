/** Rahmen der App: Navigation, Meldungen, Konflikte. */
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { KNOWN_BRANDS } from '../core/brands.ts';
import { buildIndex } from '../core/matcher.ts';
import type { NewOp } from '../core/ops.ts';
import { buildXlsx, type Sheet } from '../core/xlsx.ts';
import { recorder, type Purpose } from '../speech/recorder.ts';
import type { Transcriber } from '../speech/engines.ts';
import type { Store } from '../data/store.ts';
import { ArticlesPage } from './Articles.tsx';
import { CheckPage } from './Check.tsx';
import { Dashboard } from './Dashboard.tsx';
import { RecordPage } from './Record.tsx';
import { ReportsPage } from './Reports.tsx';
import { RollisPage } from './Rollis.tsx';
import { SearchPage } from './Search.tsx';
import { SettingsPage } from './Settings.tsx';
import { Btn, clock, Icon, Modal, type IconName } from './kit.tsx';
import { C, useRec, type CloudInfo, type Ctx, type Page, type Prefs } from './ctx.tsx';

const NAV: [Page, string, IconName][] = [['dashboard', 'Dashboard', 'home'], ['rollis', 'Meine Rollis', 'cart'], ['aufnahme', 'Sprachaufnahme', 'mic'], ['suche', 'Artikelsuche', 'search'], ['artikel', 'Artikelstamm', 'bottle'], ['kontrolle', 'Bestandskontrolle', 'check'], ['auswertungen', 'Auswertungen', 'chart'], ['einstellungen', 'Einstellungen', 'gear']];
const TITLE = Object.fromEntries(NAV.map(([p, t]) => [p, t])) as Record<Page, string>;
TITLE.mehr = 'Mehr';
const PREFS: Prefs = { theme: 'auto', voiceReplies: true, voiceDialog: true, engine: 'auto' };
const readPrefs = (): Prefs => { try { return { ...PREFS, ...JSON.parse(localStorage.getItem('lp-prefs') ?? '{}') }; } catch { return PREFS; } };

/** Dateien speichern; die Vorschau ersetzt diese Funktion. */
export const platform = {
  saveFile: async (name: string, data: Uint8Array | string, type: string): Promise<void> => {
    const u = URL.createObjectURL(new Blob([data as BlobPart], { type }));
    const a = document.createElement('a');
    a.href = u;
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(u), 30000);
  },
};
const pageFromHash = (): Page => { const h = location.hash.slice(1) as Page; return h in TITLE ? h : 'dashboard'; };

export function App({ store, cloud = null, transcriber = null, exitDemo = null }: { store: Store; cloud?: CloudInfo | null; transcriber?: ((wav: Blob, terms: string[]) => Promise<string>) | null; exitDemo?: (() => void) | null }) {
  const st = useSyncExternalStore(store.subscribe, store.getState);
  const d = st.data;
  const ix = useMemo(() => buildIndex(Object.values(d.articles), d.settings), [d.articles, d.settings]);
  const [nav, setNav] = useState<{ page: Page; param: string | null }>(() => ({ page: pageFromHash(), param: null }));
  const [msg, setMsg] = useState<{ t: string; tone: 'ok' | 'bad'; k: number; undo?: () => void } | null>(null);
  const [prefs, setP] = useState(readPrefs);
  const [draft, setDraft] = useState(false);
  const canWrite = !cloud || cloud.role !== 'viewer';
  const isAdmin = !cloud || cloud.role === 'admin';

  const setPrefs = (p: Partial<Prefs>) => setP((v) => { const n = { ...v, ...p }; try { localStorage.setItem('lp-prefs', JSON.stringify(n)); } catch { /* nur Komfort */ } return n; });
  useEffect(() => {
    const m = matchMedia('(prefers-color-scheme: dark)');
    const f = () => { document.documentElement.dataset.theme = prefs.theme === 'auto' ? (m.matches ? 'dark' : 'light') : prefs.theme; };
    f();
    m.addEventListener('change', f);
    return () => m.removeEventListener('change', f);
  }, [prefs.theme]);

  // Marken zuerst, dann Sortennamen: hilft der Server-Erkennung bei Eigennamen
  const terms = useMemo(() => {
    const own = [...Object.values(d.articles).map((a) => a.brand), ...Object.values(d.articles).map((a) => a.name)].filter((t) => t.length > 2);
    // Solange der eigene Stamm klein ist, mit üblichen Marken und Sorten auffüllen
    return [...new Set([...['Rolli', 'Karton', 'Tetrapak', 'Hohes C', 'Fruchtfleisch', 'naturtrüb', 'Multivitamin', 'Maracuja', 'Kiba', 'Apfelsaft', 'Apfelschorle'], ...own, ...KNOWN_BRANDS])].slice(0, 88);
  }, [d.articles]);
  const termsRef = useRef(terms);
  termsRef.current = terms;
  useEffect(() => {
    recorder.ns = store.ns;
    recorder.prefer = prefs.engine;
    recorder.transcriber = transcriber ? (((wav) => transcriber(wav, termsRef.current)) as Transcriber) : null;
  }, [store, transcriber, prefs.engine]);
  useEffect(() => {
    if (st.ready && canWrite) void recorder.restore().then((ok) => ok && setDraft(true));
  }, [st.ready]);

  const go = useCallback((page: Page, param: string | null = null) => {
    setNav({ page, param });
    if (location.hash !== '#' + page) location.hash = page;
    scrollTo(0, 0);
  }, []);
  useEffect(() => {
    const f = () => setNav((n) => { const p = pageFromHash(); return n.page === p ? n : { page: p, param: null }; });
    addEventListener('hashchange', f);
    return () => removeEventListener('hashchange', f);
  }, []);
  const toast = useCallback((t: string, tone: 'ok' | 'bad' = 'ok', undo?: () => void) => setMsg({ t, tone, k: Date.now(), undo }), []);
  useEffect(() => {
    if (!msg) return;
    const t = setTimeout(() => setMsg(null), msg.undo ? 8000 : msg.tone === 'bad' ? 7000 : 3000);
    return () => clearTimeout(t);
  }, [msg]);
  const run = async (op: NewOp, done?: string) => {
    try {
      await store.dispatch(op);
      if (done) toast(done);
      return true;
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Das hat nicht geklappt.', 'bad');
      return false;
    }
  };
  const file = async (name: string, data: Uint8Array | string, type: string) => {
    try { await platform.saveFile(name, data, type); } catch { toast('Die Datei wurde nicht gespeichert.', 'bad'); }
  };
  const stamp = () => new Date().toLocaleDateString('sv-SE');
  const record = (p: Purpose, meta: Record<string, unknown> = {}, first = '') => {
    if (p === 'stock' || p === 'catalog') {
      if (recorder.state.phase !== 'idle' && recorder.state.purpose !== 'search') return go('aufnahme');
      if (p === 'stock' && !Object.keys(d.articles).length) { toast('Sprich zuerst deine Artikel ein.', 'bad'); return go('aufnahme'); }
      go('aufnahme');
    } else if (recorder.state.phase !== 'idle' && recorder.state.purpose !== 'search') return toast('Es läuft noch eine andere Aufnahme.', 'bad');
    recorder.start(p, p === 'stock' ? { mode: 'full', ...meta } : meta, first);
  };
  const ctx: Ctx = {
    store, st, d, ix, canWrite, isAdmin, cloud, prefs, setPrefs, page: nav.page, param: nav.param, go, toast, run, record, exitDemo,
    save: (s: Sheet[], n) => file(`${n} ${stamp()}.xlsx`, buildXlsx(s), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'),
    saveJson: (x, n) => file(`${n} ${stamp()}.json`, JSON.stringify(x, null, 1), 'application/json'),
  };
  if (!st.ready) return <div className="grid min-h-dvh place-items-center"><p className="text-lg text-muted">Daten werden geladen …</p></div>;
  const P = { dashboard: Dashboard, artikel: ArticlesPage, aufnahme: RecordPage, rollis: RollisPage, suche: SearchPage, kontrolle: CheckPage, auswertungen: ReportsPage, einstellungen: SettingsPage, mehr: More }[nav.page];
  const mic = () => {
    // Auf der Aufnahmeseite beendet der große Knopf die laufende Aufnahme
    if (nav.page === 'aufnahme' && recorder.state.phase === 'recording') return recorder.state.purpose === 'catalog' ? void recorder.finish(false) : recorder.inject('Rolli abgeschlossen');
    return (nav.page === 'aufnahme' && recorder.state.phase === 'idle' ? record('stock') : recorder.state.phase !== 'idle' && recorder.state.purpose !== 'search' ? go(recorder.state.purpose === 'shelf' ? 'kontrolle' : 'aufnahme') : canWrite ? record('stock') : go('aufnahme'));
  };
  return (
    <C.Provider value={ctx}>
      <div className="md:grid md:grid-cols-[232px_minmax(0,1fr)]">
        <nav aria-label="Hauptnavigation" className="sticky top-0 hidden h-dvh content-start gap-1 bg-[#12305a] p-3 text-white md:grid">
          <p className="px-3 py-3 text-2xl font-bold">LagerPilot</p>
          {NAV.map(([p, t, i]) => <button key={p} type="button" aria-current={nav.page === p ? 'page' : undefined} onClick={() => go(p)} className={`flex min-h-12 items-center gap-3 rounded-xl px-3 text-left font-semibold ${nav.page === p ? 'bg-white text-[#12305a]' : ''}`}><Icon n={i} />{t}</button>)}
          <Btn tone="ok" big icon="mic" className="mt-4" onClick={mic}>Aufnehmen</Btn>
        </nav>
        <div className="min-w-0">
          <header className="sticky top-0 z-20 flex min-h-14 items-center justify-between gap-3 bg-[#12305a] px-4 pt-[env(safe-area-inset-top)] text-white md:bg-bg md:text-ink">
            <h1 className="truncate text-xl font-bold md:text-2xl">{TITLE[nav.page]}</h1>
            <Sync />
          </header>
          <RecBar />
          <main className="mx-auto max-w-3xl px-4 pb-[calc(120px+env(safe-area-inset-bottom))] pt-4 md:pb-10 xl:max-w-5xl"><P key={nav.page + (nav.param ?? '')} /></main>
        </div>
      </div>
      <nav aria-label="Hauptnavigation" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 items-end border-t border-line bg-card pb-[env(safe-area-inset-bottom)] md:hidden">
        {([['dashboard', 'Übersicht', 'home'], ['rollis', 'Rollis', 'cart'], null, ['suche', 'Suche', 'search'], ['mehr', 'Mehr', 'more']] as ([Page, string, IconName] | null)[]).map((x) => x ? (
          <button key={x[0]} type="button" aria-current={nav.page === x[0] ? 'page' : undefined} onClick={() => go(x[0])} className={`grid min-h-16 content-center justify-items-center gap-0.5 text-sm font-semibold ${nav.page === x[0] || (x[0] === 'mehr' && ['artikel', 'kontrolle', 'auswertungen', 'einstellungen'].includes(nav.page)) ? 'text-link' : 'text-muted'}`}><Icon n={x[2]} />{x[1]}</button>
        ) : <MicBtn key="mic" onClick={mic} here={nav.page === 'aufnahme'} />)}
      </nav>
      {msg && <div role="status" className={`fixed inset-x-4 bottom-[calc(112px+env(safe-area-inset-bottom))] z-40 mx-auto max-w-md rounded-xl px-4 py-3 text-center font-semibold text-white shadow-lg md:bottom-6 ${msg.tone === 'ok' ? 'bg-[#1a7a43]' : 'bg-[#b42318]'}`}>{msg.t}{msg.undo && <button type="button" className="ml-3 min-h-11 rounded-lg bg-white/20 px-3 font-bold" onClick={() => { msg.undo!(); setMsg(null); }}>Rückgängig</button>}</div>}
      {draft && <Modal title="Unterbrochene Aufnahme gefunden" onClose={() => setDraft(false)}><p className="mb-4">Eine Aufnahme wurde nicht gespeichert. Alles Gesagte ist noch da.</p><div className="grid gap-2"><Btn tone="primary" big onClick={() => { setDraft(false); go(recorder.state.purpose === 'shelf' ? 'kontrolle' : 'aufnahme'); }}>Weitermachen</Btn><Btn tone="danger" onClick={() => { setDraft(false); void recorder.clear(); }}>Verwerfen</Btn></div></Modal>}
      {st.blocked && <Modal title={st.blocked.code === 'conflict' ? 'Gleichzeitig bearbeitet' : 'Änderung abgelehnt'} onClose={() => {}}><p className="mb-4">{st.blocked.message}{st.blocked.code === 'conflict' && ' Welche Fassung soll gelten?'}</p><div className="grid gap-2">{st.blocked.code === 'conflict' && st.blocked.op.kind !== 'move' && <Btn tone="primary" big onClick={() => void store.resolveBlocked(true)}>Meine Fassung</Btn>}<Btn big onClick={() => void store.resolveBlocked(false)}>{st.blocked.code === 'conflict' ? 'Die andere Fassung' : 'Verstanden'}</Btn></div></Modal>}
    </C.Provider>
  );
  function Sync() {
    if (store.demo) return <span className="rounded-full bg-white/15 px-3 py-1 text-sm font-semibold md:bg-greybg">Demo</span>;
    const t = st.pending ? (st.offline ? `Offline, ${st.pending} gesichert` : `${st.pending} werden gesendet`) : st.offline ? 'Offline' : 'Aktuell';
    return <span className="flex items-center gap-1.5 whitespace-nowrap text-sm font-semibold"><Icon n={st.offline ? 'warn' : 'cloud'} s={18} />{t}</span>;
  }
  function RecBar() {
    const r = useRec();
    if (r.phase === 'idle' || r.purpose === 'search' || nav.page === 'aufnahme' || (nav.page === 'kontrolle' && r.purpose === 'shelf')) return null;
    return <button type="button" onClick={() => go(r.purpose === 'shelf' ? 'kontrolle' : 'aufnahme')} className="flex min-h-12 w-full items-center justify-center gap-2 bg-[#b42318] font-semibold text-white"><Icon n="mic" s={20} />{r.phase === 'recording' ? 'Aufnahme läuft' : 'Aufnahme noch nicht gespeichert'} <span className="num">{clock(r.seconds)}</span></button>;
  }
}
function MicBtn({ onClick, here }: { onClick: () => void; here: boolean }) {
  const on = useRec().phase === 'recording';
  return <button type="button" aria-label={on ? (here ? 'Aufnahme beenden' : 'Zur laufenden Aufnahme') : 'Aufnahme starten'} onClick={onClick} className={`-mt-7 mb-2 grid size-[76px] place-items-center self-center justify-self-center rounded-full border-4 border-card text-white shadow-lg ${on ? 'rec-pulse bg-[#b42318]' : 'bg-navy'}`}><Icon n={on && here ? 'stop' : 'mic'} s={34} /></button>;
}
function More() {
  return <C.Consumer>{({ go }) => <ul className="grid gap-3">{NAV.slice(4).map(([p, t, i]) => <li key={p}><button type="button" onClick={() => go(p)} className="flex min-h-16 w-full items-center gap-4 rounded-2xl border border-line bg-card px-4 text-left text-lg font-semibold"><Icon n={i} className="text-link" /><span className="flex-1">{t}</span><Icon n="next" s={20} className="text-muted" /></button></li>)}</ul>}</C.Consumer>;
}
