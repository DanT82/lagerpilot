/** Steuert eine Aufnahme: Mikrofon, Text in fester Reihenfolge, Zeitmessung, Sicherung auf dem Gerät. */
import { kv } from '../data/kv.ts';
import { uid } from '../core/types.ts';
import { BrowserEngine, browserSpeechAvailable, hush, ServerEngine, speak, type Engine, type EngineEvents, type Transcriber } from './engines.ts';

export type Purpose = 'stock' | 'catalog' | 'shelf' | 'search';
export interface RecState {
  id: string;
  purpose: Purpose;
  meta: Record<string, unknown>;
  phase: 'idle' | 'recording' | 'paused' | 'finishing' | 'done';
  pieces: Record<number, string>;
  interim: string;
  seconds: number;
  waiting: number;
  error: string | null;
  engine: 'server' | 'browser' | 'text';
  /** zählt hoch, wenn das Textfeld geleert werden soll */
  typed: number;
}
const IDLE: RecState = { id: '', purpose: 'stock', meta: {}, phase: 'idle', pieces: {}, interim: '', seconds: 0, waiting: 0, error: null, engine: 'text', typed: 0 };
export const textOf = (s: RecState): string =>
  Object.keys(s.pieces).map(Number).sort((a, b) => a - b).map((k) => s.pieces[k]).filter(Boolean).join('\n');

const MESSAGES: Record<string, string> = {
  denied: 'Das Mikrofon ist nicht freigegeben. Du kannst unten tippen oder das Mikrofon deiner Tastatur benutzen.',
  unsupported: 'Dieser Browser hat keine Spracherkennung. Du kannst unten tippen oder das Mikrofon deiner Tastatur benutzen.',
  network: 'Verbindung schwach. Deine Aufnahme bleibt auf dem Gerät und wird automatisch nachgereicht.',
  nokey: 'Die Server-Spracherkennung ist noch nicht eingerichtet.',
};

class Recorder {
  state: RecState = IDLE;
  /** wenn gesetzt, geht fertiger Text hierhin (Rückfragen-Dialog) statt in die Aufnahme */
  dialog: ((text: string) => void) | null = null;
  transcriber: Transcriber | null = null;
  prefer: 'auto' | 'browser' | 'keyboard' = 'auto';
  /** Position des Textes, der gerade im Textfeld steht */
  private typing: number | null = null;
  ns = 'demo';
  private eng: Engine | null = null;
  private seq = 0;
  private tick: ReturnType<typeof setInterval> | undefined;
  private subs = new Set<() => void>();
  private lock: { release(): Promise<void> } | null = null;
  subscribe = (f: () => void) => {
    this.subs.add(f);
    return () => this.subs.delete(f);
  };
  get = () => this.state;
  private set(p: Partial<RecState>) {
    this.state = { ...this.state, ...p };
    this.subs.forEach((f) => f());
  }
  private save() {
    const { id, purpose, meta, pieces, seconds, phase } = this.state;
    if (id && phase !== 'idle' && purpose !== 'search') void kv.set(`draft:${this.ns}`, { id, purpose, meta, pieces, seconds }).catch(() => {});
  }

  private events(id: string): EngineEvents {
    const mine = () => this.state.id === id;
    return {
      final: (seq, text) => {
        if (!mine()) return;
        if (this.dialog) {
          if (text) this.dialog(text);
          return;
        }
        if (this.state.phase === 'done' && !(seq in this.state.pieces) && !text) return;
        this.set({ pieces: { ...this.state.pieces, [seq]: text }, interim: '', error: this.state.error === MESSAGES.network ? null : this.state.error });
        this.save();
      },
      interim: (t) => mine() && this.set({ interim: t }),
      waiting: (n) => mine() && this.set({ waiting: n }),
      error: (kind) => {
        if (!mine()) return;
        if (kind === 'nokey' && this.eng?.name === 'server' && browserSpeechAvailable()) {
          void this.eng.stop();
          this.transcriber = null;
          this.eng = this.make(id);
          void this.eng?.start();
          return;
        }
        this.set({ error: MESSAGES[kind], ...(kind === 'denied' || kind === 'unsupported' ? { engine: 'text' as const } : {}) });
      },
    };
  }
  private make(id: string): Engine | null {
    if (this.prefer === 'keyboard') return null;
    const next = () => this.seq++;
    if (this.transcriber && this.prefer === 'auto')
      return new ServerEngine(this.events(id), next, this.transcriber, {
        put: (n, wav) => kv.set(`audio:${id}:${String(n).padStart(6, '0')}`, { seq: n, wav }),
        del: (n) => kv.del(`audio:${id}:${String(n).padStart(6, '0')}`),
      });
    return browserSpeechAvailable() ? new BrowserEngine(this.events(id), next) : null;
  }

  /** Muss direkt aus einem Tippen heraus aufgerufen werden (Vorgabe der Browser). */
  start(purpose: Purpose, meta: Record<string, unknown> = {}, first = '') {
    if (this.state.phase === 'recording') return;
    hush();
    this.dialog = null;
    const id = uid();
    this.seq = first ? 1 : 0;
    this.typing = null;
    this.state = { ...IDLE, id, purpose, meta, phase: 'recording', pieces: first ? { 0: first } : {} };
    this.listen(id);
    this.save();
  }
  private listen(id: string) {
    this.eng = this.make(id);
    this.set({ engine: this.eng?.name ?? 'text', error: this.eng || this.prefer === 'keyboard' ? null : MESSAGES.unsupported });
    void this.eng?.start().catch(() => this.set({ error: MESSAGES.denied, engine: 'text' }));
    clearInterval(this.tick);
    this.tick = setInterval(() => {
      if (this.state.phase === 'recording') this.set({ seconds: this.state.seconds + 1 });
      if (this.state.seconds % 10 === 0) this.save();
    }, 1000);
    // Bildschirm während der Aufnahme anlassen
    const wl = (navigator as unknown as { wakeLock?: { request(t: string): Promise<{ release(): Promise<void> }> } }).wakeLock;
    void wl?.request('screen').then((l) => (this.lock = l)).catch(() => {});
  }
  /**
   * Text aus dem Textfeld laufend auswerten. Das ganze Feld belegt EINE Position
   * und wird bei jeder Änderung überschrieben, daher zählt nichts doppelt.
   */
  type(text: string) {
    this.typing ??= this.seq++;
    this.set({ pieces: { ...this.state.pieces, [this.typing]: text } });
    this.save();
  }
  /** Textfeld abschließen und leeren */
  seal() {
    if (this.typing === null) return;
    this.typing = null;
    this.set({ typed: this.state.typed + 1 });
  }
  /** Tastatur-Mikrofon und App-Mikrofon stören sich gegenseitig: App-Mikrofon freigeben */
  useKeyboard() {
    if (this.state.engine === 'text' || this.state.phase !== 'recording') return;
    void this.close();
    this.set({ engine: 'text', interim: '', error: null });
  }
  inject(text: string) {
    if (this.dialog) return this.dialog(text);
    this.seal();
    this.set({ pieces: { ...this.state.pieces, [this.seq++]: text } });
    this.save();
  }
  setMeta(meta: Record<string, unknown>) {
    this.set({ meta: { ...this.state.meta, ...meta } });
    this.save();
  }
  pause() {
    this.eng?.mute(true);
    this.set({ phase: 'paused' });
  }
  resume() {
    this.eng?.mute(false);
    this.set({ phase: 'recording' });
  }
  /** Aufnahme beenden. keepMic: Mikrofon für den Rückfragen-Dialog offen lassen */
  async finish(keepMic = false): Promise<void> {
    if (this.state.phase === 'finishing' || this.state.phase === 'done' || this.state.phase === 'idle') return;
    this.set({ phase: 'finishing', interim: '' });
    clearInterval(this.tick);
    const e = this.eng;
    if (keepMic && this.state.engine !== 'text') {
      e?.mute(true);
      if (e instanceof ServerEngine) await e.drained();
    } else await this.close();
    this.set({ phase: 'done', interim: '' });
    this.save();
  }
  private async close() {
    const e = this.eng;
    this.eng = null;
    void this.lock?.release().catch(() => {});
    this.lock = null;
    await e?.stop();
  }
  /** Frage vorlesen, danach zuhören */
  async ask(text: string, onAnswer: (t: string) => void) {
    this.dialog = null;
    this.eng?.mute(true);
    const id = this.state.id;
    await speak(text);
    if (this.state.id !== id || !this.eng) return;
    this.dialog = onAnswer;
    this.eng.mute(false);
  }
  async say(text: string) {
    const e = this.eng;
    const live = this.state.phase === 'recording';
    e?.mute(true);
    await speak(text);
    if (live && this.eng === e && this.state.phase === 'recording') e?.mute(false);
  }
  async endDialog() {
    this.dialog = null;
    hush();
    await this.close();
  }
  get micOpen() {
    return !!this.eng;
  }
  level() {
    return this.eng?.level() ?? 0;
  }
  /** Aufnahme verwerfen oder nach dem Speichern aufräumen */
  async clear() {
    const id = this.state.id;
    clearInterval(this.tick);
    hush();
    this.dialog = null;
    const e = this.eng;
    this.eng = null;
    this.set({ ...IDLE });
    void this.lock?.release().catch(() => {});
    this.lock = null;
    void e?.stop();
    await kv.del(`draft:${this.ns}`);
    if (id) await kv.clear(`audio:${id}:`);
  }
  /** Unterbrochene Aufnahme nach Absturz oder Neuladen zurückholen */
  async restore(): Promise<boolean> {
    if (this.state.phase !== 'idle') return false;
    const d = await kv.get<Pick<RecState, 'id' | 'purpose' | 'meta' | 'pieces' | 'seconds'>>(`draft:${this.ns}`);
    if (!d) return false;
    const audio = await kv.list<{ seq: number; wav: Blob }>(`audio:${d.id}:`);
    // Ohne Server-Erkennung lassen sich Tonstücke nicht nachträglich umwandeln
    if (!Object.values(d.pieces).some(Boolean) && (!audio.length || !this.transcriber)) {
      await kv.clear(`audio:${d.id}:`);
      await kv.del(`draft:${this.ns}`);
      return false;
    }
    this.seq = Math.max(-1, ...Object.keys(d.pieces).map(Number), ...audio.map((a) => a.seq)) + 1;
    this.typing = null;
    this.set({ ...IDLE, ...d, phase: 'paused' });
    if (audio.length && this.transcriber) {
      const e = this.make(d.id);
      if (e instanceof ServerEngine) audio.forEach((a) => e.enqueue(a.seq, a.wav, true));
    }
    return true;
  }
  /** nach restore(): mit offenem Mikrofon weitermachen */
  continue() {
    if (this.eng) return this.resume();
    this.set({ phase: 'recording' });
    this.listen(this.state.id);
  }
}
export const recorder = new Recorder();
