/** Anmeldung und Auswahl zwischen Demo und echtem Markt. */
import { useEffect, useMemo, useState } from 'react';
import { kv } from '../data/kv.ts';
import { Store } from '../data/store.ts';
import { memberships, remoteFor, sb, serverSpeechReady, transcribe, type Membership } from '../data/supabase.ts';
import { App } from './App.tsx';
import type { CloudInfo } from './ctx.tsx';
import { Btn, Card, Field, Note } from './kit.tsx';

const Shell = ({ children }: { children: React.ReactNode }) => <div className="mx-auto grid min-h-dvh max-w-md content-center gap-4 p-4"><div className="text-center"><img src="./icon-192.png" alt="" width="84" height="84" className="mx-auto rounded-2xl" /><h1 className="mt-3 text-3xl font-bold">LagerPilot</h1></div>{children}</div>;

export function Root() {
  const [demo, setDemo] = useState(!sb || sessionStorage.getItem('lp-demo') === '1');
  const [uid, setUid] = useState<string | null | undefined>(undefined);
  const [recover, setRecover] = useState(false);
  const [mem, setMem] = useState<Membership[] | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    if (!sb) return;
    const known = (id: string) => { localStorage.setItem('lp-uid', id); setUid(id); };
    // Ohne Netz kann die Anmeldung nicht aufgefrischt werden: dann mit dem letzten Benutzer weiterarbeiten
    void sb.auth.getSession().then(({ data, error }) => (data.session ? known(data.session.user.id) : setUid(error ? localStorage.getItem('lp-uid') : null)));
    const { data } = sb.auth.onAuthStateChange((e, s) => {
      if (s) known(s.user.id);
      else if (e === 'SIGNED_OUT') { localStorage.removeItem('lp-uid'); setUid(null); }
      if (e === 'PASSWORD_RECOVERY') setRecover(true);
    });
    return () => data.subscription.unsubscribe();
  }, []);
  const load = async () => {
    const key = `members:${uid}`;
    // Offline startet die App mit der zuletzt bekannten Mitgliedschaft
    const old = await kv.get<Membership[]>(key);
    if (old?.length) setMem(old);
    try { const m = await memberships(); setMem(m); setErr(''); await kv.set(key, m); } catch { if (!old?.length) setErr('Keine Verbindung zum Server. Bitte später noch einmal versuchen.'); }
  };
  useEffect(() => { setMem(null); if (uid) void load(); }, [uid]);
  const toggle = (on: boolean) => { sessionStorage.setItem('lp-demo', on ? '1' : ''); setDemo(on); };
  if (demo) return <Demo exit={sb ? () => toggle(false) : null} />;
  if (recover) return <NewPassword done={() => setRecover(false)} />;
  if (uid === undefined) return null;
  if (!uid) return <Login onDemo={() => toggle(true)} />;
  if (err) return <Shell><Note>{err}</Note><Btn onClick={() => void load()}>Erneut versuchen</Btn></Shell>;
  if (!mem) return <Shell><p className="text-center text-muted">Wird geladen …</p></Shell>;
  if (!mem.length) return <NewMarket done={() => void load()} />;
  return <Cloud key={mem[0].marketId} m={mem[0]} uid={uid} />;
}
function useStore(make: () => Store) {
  const store = useMemo(make, []);
  useEffect(() => { void store.init(); return () => store.dispose(); }, [store]);
  return store;
}
const Demo = ({ exit }: { exit: (() => void) | null }) => <App store={useStore(() => new Store('demo', 'Daniel', kv, null))} exitDemo={exit} />;
const ok = (r: { error: unknown }) => { if (r.error) throw r.error; };
function Cloud({ m, uid }: { m: Membership; uid: string }) {
  const store = useStore(() => new Store(`${m.marketId}:${uid}`, m.name, kv, remoteFor(m.marketId)));
  // Server-Erkennung nur benutzen, wenn sie nachweislich eingerichtet ist
  const [server, setServer] = useState(localStorage.getItem('lp-server') === '1');
  useEffect(() => { void serverSpeechReady().then((r) => { if (r !== null) { localStorage.setItem('lp-server', r ? '1' : '0'); setServer(r); } }); }, []);
  const tr = useMemo(() => (server ? (wav: Blob, terms: string[]) => transcribe(wav, m.marketId, terms) : null), [server]);
  const info: CloudInfo = useMemo(() => ({
    market: m.market, role: m.role,
    members: async () => { const r = await sb!.from('members').select('user_id, name, role').eq('market_id', m.marketId).order('name'); ok(r); return (r.data ?? []).map((x) => ({ id: x.user_id, name: x.name, role: x.role, self: x.user_id === uid })); },
    setRole: async (id, role) => ok(await sb!.from('members').update({ role }).eq('market_id', m.marketId).eq('user_id', id)),
    remove: async (id) => ok(await sb!.from('members').delete().eq('market_id', m.marketId).eq('user_id', id)),
    invites: async () => { const r = await sb!.from('invites').select('email, name, role').eq('market_id', m.marketId); ok(r); return r.data ?? []; },
    invite: async (email, name, role) => ok(await sb!.from('invites').upsert({ market_id: m.marketId, email, name, role })),
    uninvite: async (email) => ok(await sb!.from('invites').delete().eq('market_id', m.marketId).eq('email', email)),
    log: async () => { const r = await sb!.from('applied_ops').select('at, by_name, kind').eq('market_id', m.marketId).order('at', { ascending: false }).limit(200); ok(r); return (r.data ?? []).map((x) => ({ at: x.at, by: x.by_name, kind: x.kind })); },
    signOut: async () => { await sb!.auth.signOut(); },
  }), []);
  return <App store={store} cloud={info} transcriber={tr} />;
}
function Login({ onDemo }: { onDemo: () => void }) {
  const [mail, setMail] = useState('');
  const [pw, setPw] = useState('');
  const [msg, setMsg] = useState<{ t: string; ok?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Shell>
      <Card>
        <form className="grid gap-3" onSubmit={async (e) => { e.preventDefault(); setBusy(true); const { error } = await sb!.auth.signInWithPassword({ email: mail.trim(), password: pw }); setBusy(false); if (error) setMsg({ t: /fetch|network/i.test(error.message) ? 'Keine Verbindung zum Server.' : 'E-Mail oder Passwort stimmt nicht.' }); }}>
          <Field label="E-Mail">{(id) => <input id={id} type="email" autoComplete="username" required className="field" value={mail} onChange={(e) => setMail(e.target.value)} />}</Field>
          <Field label="Passwort">{(id) => <input id={id} type="password" autoComplete="current-password" required className="field" value={pw} onChange={(e) => setPw(e.target.value)} />}</Field>
          {msg && <Note tone={msg.ok ? 'ok' : 'bad'}>{msg.t}</Note>}
          <Btn type="submit" tone="primary" big disabled={busy}>Anmelden</Btn>
          <Btn tone="quiet" onClick={async () => { if (!mail.trim()) return setMsg({ t: 'Trage zuerst deine E-Mail ein.' }); await sb!.auth.resetPasswordForEmail(mail.trim(), { redirectTo: location.origin + location.pathname }); setMsg({ t: 'Falls es den Zugang gibt, ist eine E-Mail unterwegs.', ok: true }); }}>Passwort vergessen</Btn>
        </form>
      </Card>
      <Btn onClick={onDemo}>Demo mit Beispieldaten ansehen</Btn>
    </Shell>
  );
}
function NewPassword({ done }: { done: () => void }) {
  const [pw, setPw] = useState('');
  const [e1, setE] = useState('');
  return <Shell><Card><form className="grid gap-3" onSubmit={async (e) => { e.preventDefault(); const { error } = await sb!.auth.updateUser({ password: pw }); if (error) setE('Das Passwort wurde nicht angenommen. Nimm mindestens 10 Zeichen.'); else done(); }}><Field label="Neues Passwort">{(id) => <input id={id} type="password" minLength={10} autoComplete="new-password" required className="field" value={pw} onChange={(e) => setPw(e.target.value)} />}</Field>{e1 && <Note tone="bad">{e1}</Note>}<Btn type="submit" tone="primary" big>Passwort speichern</Btn></form></Card></Shell>;
}
function NewMarket({ done }: { done: () => void }) {
  const [f, setF] = useState({ market: '', name: '' });
  const [e1, setE] = useState('');
  return (
    <Shell>
      <Card>
        <form className="grid gap-3" onSubmit={async (e) => { e.preventDefault(); const { error } = await sb!.rpc('create_market', { market_name: f.market.trim(), user_name: f.name.trim() }); if (error) setE('Der Markt konnte nicht angelegt werden.'); else done(); }}>
          <h2 className="text-xl font-bold">Markt anlegen</h2>
          <p className="text-base text-muted">Nur für die Leitung. Bist du Stellvertretung oder Mitarbeiter, lass dich zuerst von der Leitung freigeben und tippe dann auf „Neu prüfen“.</p>
          <Field label="Name des Marktes">{(id) => <input id={id} required className="field" value={f.market} onChange={(e) => setF({ ...f, market: e.target.value })} />}</Field>
          <Field label="Dein Vorname">{(id) => <input id={id} required className="field" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />}</Field>
          {e1 && <Note tone="bad">{e1}</Note>}
          <Btn type="submit" tone="primary" big>Markt anlegen</Btn>
          <Btn onClick={done}>Neu prüfen</Btn>
          <Btn tone="quiet" onClick={() => void sb!.auth.signOut()}>Abmelden</Btn>
        </form>
      </Card>
    </Shell>
  );
}
