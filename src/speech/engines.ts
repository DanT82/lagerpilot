/** Zwei austauschbare Spracherkenner mit gleicher Schnittstelle. */
import { Segmenter } from './segmenter.ts';

export interface EngineEvents {
  /** seq: feste Position im Text. Erneute Lieferung überschreibt statt anzuhängen. */
  final(seq: number, text: string): void;
  interim(text: string): void;
  error(kind: 'denied' | 'unsupported' | 'network' | 'nokey', detail?: string): void;
  waiting(n: number): void;
}
export interface Engine {
  readonly name: 'server' | 'browser';
  start(): Promise<void>;
  /** beendet das Zuhören und wartet auf ausstehende Texte */
  stop(): Promise<void>;
  mute(on: boolean): void;
  level(): number;
}
export type NextSeq = () => number;

// ───────── Eingebaute Erkennung des Browsers ─────────
interface SR {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
const SRClass = (): (new () => SR) | undefined => {
  const w = globalThis as unknown as Record<string, new () => SR>;
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
};
export const browserSpeechAvailable = (): boolean => !!SRClass();

export class BrowserEngine implements Engine {
  readonly name = 'browser';
  private on = false;
  private muted = false;
  private rec: SR | null = null;
  private last = 0;
  private dog: ReturnType<typeof setInterval> | undefined;
  private fails = 0;
  private ended: (() => void) | null = null;
  private ev: EngineEvents;
  private next: NextSeq;
  constructor(ev: EngineEvents, next: NextSeq) {
    this.ev = ev;
    this.next = next;
  }
  async start() {
    if (!SRClass()) return this.ev.error('unsupported');
    this.on = true;
    this.open();
    // iPhones verstummen gelegentlich ohne Fehlermeldung: dann neu verbinden
    this.dog = setInterval(() => {
      if (this.on && !this.muted && Date.now() - this.last > 12000) this.renew();
    }, 3000);
  }
  private renew() {
    const r = this.rec;
    this.rec = null;
    try {
      r?.abort();
    } catch {
      /* schon beendet */
    }
    if (r) r.onend?.();
    else this.open();
  }
  private open() {
    if (!this.on || this.muted || this.rec) return;
    const r = new (SRClass()!)();
    this.rec = r;
    this.last = Date.now();
    r.lang = 'de-DE';
    r.interimResults = true;
    // Auf Handys liefert der Dauermodus Texte doppelt; kurze Sitzungen sind verlässlich.
    r.continuous = !/Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
    const seqs = new Map<number, number>();
    let open = '';
    let openIdx = -1;
    let done = false;
    const commit = (i: number, t: string) => {
      if (!seqs.has(i)) seqs.set(i, this.next());
      this.ev.final(seqs.get(i)!, t.trim());
    };
    r.onresult = (e) => {
      if (done) return;
      this.last = Date.now();
      this.fails = 0;
      open = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const x = e.results[i];
        if (x.isFinal) commit(i, x[0].transcript);
        else {
          open += x[0].transcript;
          openIdx = i;
        }
      }
      this.ev.interim(open);
    };
    r.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed' || e.error === 'audio-capture') {
        this.on = false;
        this.ev.error('denied', e.error);
      } else if (e.error === 'network') {
        this.fails++;
        this.ev.error('network');
      }
    };
    r.onend = () => {
      if (done) return;
      done = true;
      // Unvollendetes Stück nicht verlieren
      if (open.trim()) commit(openIdx, open);
      this.ev.interim('');
      if (this.rec === r) this.rec = null;
      this.ended?.();
      if (this.on && !this.muted) setTimeout(() => this.open(), Math.min(50 * 2 ** this.fails, 4000));
    };
    try {
      r.start();
    } catch {
      this.rec = null;
      this.fails++;
      setTimeout(() => this.open(), 400);
    }
  }
  private halt(): Promise<void> {
    const r = this.rec;
    if (!r) return Promise.resolve();
    return new Promise((res) => {
      const t = setTimeout(() => {
        r.onend?.();
        res();
      }, 1500);
      this.ended = () => {
        clearTimeout(t);
        this.ended = null;
        res();
      };
      try {
        r.stop();
      } catch {
        r.onend?.();
      }
    });
  }
  async stop() {
    this.on = false;
    clearInterval(this.dog);
    await this.halt();
  }
  mute(m: boolean) {
    this.muted = m;
    if (m) void this.halt();
    else setTimeout(() => this.open(), 150);
  }
  level() {
    return 0;
  }
}

// ───────── Erkennung über die Serverfunktion ─────────
export type Transcriber = (wav: Blob) => Promise<string>;
/** Noch nicht umgewandelte Sprachstücke; werden nach der Umwandlung sofort gelöscht. */
export interface AudioBuffer {
  put(seq: number, wav: Blob): Promise<void>;
  del(seq: number): Promise<void>;
}

export class ServerEngine implements Engine {
  readonly name = 'server';
  private ctx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private seg: Segmenter | null = null;
  private muted = false;
  private queue: { seq: number; wav: Blob }[] = [];
  private busy = 0;
  private idle: (() => void)[] = [];
  private retry: ReturnType<typeof setTimeout> | undefined;
  private ev: EngineEvents;
  private next: NextSeq;
  private send: Transcriber;
  private buf: AudioBuffer;
  constructor(ev: EngineEvents, next: NextSeq, send: Transcriber, buf: AudioBuffer) {
    this.ev = ev;
    this.next = next;
    this.send = send;
    this.buf = buf;
  }
  async start() {
    if (!navigator.mediaDevices?.getUserMedia) return this.ev.error('unsupported');
    // Sofort im Klick erzeugen, sonst bleibt der Ton auf dem iPhone stumm
    const ctx = new AudioContext();
    this.ctx = ctx;
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
    } catch (e) {
      void ctx.close();
      return this.ev.error('denied', String(e));
    }
    await ctx.resume();
    this.seg = new Segmenter(ctx.sampleRate, (wav) => this.enqueue(this.next(), wav));
    const src = ctx.createMediaStreamSource(this.stream);
    const code = `registerProcessor('lp', class extends AudioWorkletProcessor { process(i) { const c = i[0][0]; if (c) this.port.postMessage(c.slice(0)); return true; } })`;
    const u = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
    await ctx.audioWorklet.addModule(u);
    URL.revokeObjectURL(u);
    const node = new AudioWorkletNode(ctx, 'lp', { numberOfOutputs: 1 });
    node.port.onmessage = (e: MessageEvent<Float32Array>) => {
      if (!this.muted) this.seg?.push(e.data);
    };
    src.connect(node);
    node.connect(ctx.destination); // gibt nur Stille aus, hält aber den Ton am Laufen
    // Anruf oder Bildschirmsperre unterbricht den Ton: danach weitermachen
    ctx.onstatechange = () => {
      if (this.ctx === ctx && ctx.state !== 'running' && ctx.state !== 'closed') void ctx.resume();
    };
  }
  /** Stücke aus einer unterbrochenen Aufnahme nachreichen */
  enqueue(seq: number, wav: Blob, stored = false) {
    this.queue.push({ seq, wav });
    if (!stored) void this.buf.put(seq, wav).catch(() => {});
    this.pump();
  }
  private pump() {
    this.ev.waiting(this.queue.length + this.busy);
    while (this.busy < 3 && this.queue.length) {
      const job = this.queue.shift()!;
      this.busy++;
      this.send(job.wav)
        .then((t) => {
          this.ev.final(job.seq, t.trim());
          void this.buf.del(job.seq).catch(() => {});
          this.busy--;
          this.pump();
        })
        .catch((e: Error) => {
          this.busy--;
          this.queue.unshift(job);
          this.ev.waiting(this.queue.length + this.busy);
          if (e.message === 'not_configured') return this.ev.error('nokey');
          this.ev.error('network', e.message);
          clearTimeout(this.retry);
          this.retry = setTimeout(() => this.pump(), 3000);
        });
      if (this.retry && this.queue.length > 6) break;
    }
    if (!this.busy && !this.queue.length) this.idle.splice(0).forEach((f) => f());
  }
  async stop() {
    this.seg?.flush();
    this.seg = null;
    this.stream?.getTracks().forEach((t) => t.stop());
    const c = this.ctx;
    this.ctx = null;
    void c?.close().catch(() => {});
    await this.drained();
  }
  drained(): Promise<void> {
    if (!this.busy && !this.queue.length) return Promise.resolve();
    return new Promise((r) => this.idle.push(r));
  }
  mute(m: boolean) {
    if (m) this.seg?.flush();
    this.muted = m;
  }
  level() {
    return this.muted ? 0 : (this.seg?.level ?? 0);
  }
}

// ───────── Sprachausgabe ─────────
export function speak(text: string): Promise<void> {
  return new Promise((res) => {
    const s = globalThis.speechSynthesis;
    if (!s) return res();
    s.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'de-DE';
    u.rate = 1.08;
    const v = s.getVoices().find((x) => x.lang.startsWith('de'));
    if (v) u.voice = v;
    const t = setTimeout(done, 2500 + text.length * 110);
    function done() {
      clearTimeout(t);
      res();
    }
    u.onend = done;
    u.onerror = done;
    s.speak(u);
  });
}
export const hush = () => globalThis.speechSynthesis?.cancel();
