/** Zerlegt den Mikrofonstrom an Sprechpausen in WAV-Stücke (16 kHz, mono). Kein Ton geht verloren. */
const RATE = 16000;
const FRAME = 320; // 20 ms

export class Segmenter {
  private step: number;
  private pos = 0;
  private acc = 0;
  private cnt = 0;
  private frame = new Float32Array(FRAME);
  private fill = 0;
  private frames: Float32Array[] = [];
  private rms: number[] = [];
  private pre: Float32Array[] = [];
  private speaking = false;
  private silent = 0;
  private voiced = 0;
  private floor = 0.004;
  level = 0;
  private emit: (wav: Blob, seconds: number) => void;

  constructor(inputRate: number, emit: (wav: Blob, seconds: number) => void) {
    this.step = inputRate / RATE;
    this.emit = emit;
  }
  push(input: Float32Array) {
    // Mittelwertbildung beim Herunterrechnen dämpft Störgeräusche
    for (const x of input) {
      this.acc += x;
      this.cnt++;
      this.pos++;
      if (this.pos >= this.step) {
        this.pos -= this.step;
        this.frame[this.fill++] = this.acc / this.cnt;
        this.acc = 0;
        this.cnt = 0;
        if (this.fill === FRAME) {
          this.onFrame(this.frame);
          this.frame = new Float32Array(FRAME);
          this.fill = 0;
        }
      }
    }
  }
  private onFrame(f: Float32Array) {
    let s = 0;
    for (const x of f) s += x * x;
    const e = Math.sqrt(s / FRAME);
    this.level = this.level * 0.7 + e * 0.3;
    // Grundrauschen (Kühlung, Musik) lernen: schnell runter, langsam hoch
    this.floor = e < this.floor ? this.floor * 0.9 + e * 0.1 : Math.min(this.floor * 1.004, 0.05);
    const loud = e > Math.max(0.006, this.floor * 2.2);
    if (!this.speaking) {
      this.pre.push(f);
      if (this.pre.length > 25) this.pre.shift();
      if (!loud) return;
      this.speaking = true;
      this.frames = this.pre;
      this.rms = this.pre.map(() => 0);
      this.pre = [];
      this.silent = 0;
      this.voiced = 1;
      return;
    }
    this.frames.push(f);
    this.rms.push(e);
    this.silent = loud ? 0 : this.silent + 1;
    if (loud) this.voiced++;
    const n = this.frames.length;
    if (this.silent >= 40 || (n > 750 && this.silent >= 12)) this.cut(n);
    else if (n >= 1300) {
      // Dauerlärm: an der leisesten Stelle der letzten vier Sekunden trennen
      let at = n - 1;
      for (let i = n - 200; i < n; i++) if (this.rms[i] < this.rms[at]) at = i;
      this.cut(at);
    }
  }
  private cut(at: number) {
    const part = this.frames.slice(0, at);
    const rest = this.frames.slice(at);
    // Klicks und kurzes Klappern (unter 0,1 s) nicht verschicken
    if (this.voiced >= 5) this.emit(wav(part), (part.length * FRAME) / RATE);
    this.speaking = rest.length > 0;
    this.frames = rest;
    this.rms = this.rms.slice(at);
    this.voiced = rest.length;
    this.silent = 0;
  }
  flush() {
    if (this.speaking && this.frames.length) this.cut(this.frames.length);
    this.speaking = false;
  }
}

export function wav(frames: Float32Array[]): Blob {
  const n = frames.length * FRAME;
  const v = new DataView(new ArrayBuffer(44 + n * 2));
  const str = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF');
  v.setUint32(4, 36 + n * 2, true);
  str(8, 'WAVEfmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, RATE, true);
  v.setUint32(28, RATE * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  str(36, 'data');
  v.setUint32(40, n * 2, true);
  let o = 44;
  for (const f of frames)
    for (const x of f) {
      v.setInt16(o, Math.max(-1, Math.min(1, x)) * 32767, true);
      o += 2;
    }
  return new Blob([v.buffer], { type: 'audio/wav' });
}
