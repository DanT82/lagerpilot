/**
 * Diktat-Auswertung. Reine Funktion: gleicher Text -> gleiches Ergebnis.
 * Die Live-Liste wird bei jedem neuen Textstück KOMPLETT neu berechnet,
 * deshalb können Zwischenergebnisse nie doppelt gebucht werden.
 */
import type { Tok } from './text.ts';
import { fmtNum, norm } from './text.ts';
import { articleLabel, brandAt, cleanWords, isBrandOnly, matchArticle, tokenizeFor, type Index, type Query } from './matcher.ts';

export type Problem = 'ambiguous' | 'uncertain' | 'unknown' | 'packsize' | 'quantity';

export interface DictLine {
  key: string;
  articleId: string;
  qty: number;
  raw: string[];
}
export interface DictOpen {
  key: string;
  problem: Problem;
  raw: string;
  /** nur der gesprochene Artikelname, ohne Menge */
  name: string;
  /** Stück, oder bei packs=true Anzahl Verpackungen */
  qty: number | null;
  packs: boolean;
  /** lose Stücke zusätzlich zu den Verpackungen */
  extra: number;
  candidates: string[];
  set: boolean;
}
export interface DictResult {
  rolli: number | null;
  lines: DictLine[];
  open: DictOpen[];
  /** Reihenfolge der Schlüssel, jüngster zuletzt */
  order: string[];
  closed: boolean;
  paused: boolean;
  wantsSave: boolean;
  wantsSummary: number;
  /** Text nach "Rolli zwei starten", gehört zur nächsten Aufnahme */
  rest: string;
  positions: number;
}

interface Amount {
  n: number;
  /** null = Stück, 'pack' = hinterlegte VE, Zahl = ausdrücklich genannte VE */
  per: null | 'pack' | number;
  extra: number;
  /** "minus drei": nie automatisch buchen */
  neg?: boolean;
}
type El =
  | { k: 'q'; a: Amount; explicit: boolean; raw: string }
  | { k: 'w'; q: Query; raw: string }
  | { k: 'sep'; hard: boolean }
  | { k: 'fix' }
  | { k: 'korr' }
  | { k: 'more' };
type Cmd = 'delete' | 'pause' | 'resume' | 'close' | 'save' | 'summary' | { rolli: number };

const PACK = /^(karton|kartons|kartonage|kartonagen|kiste|kisten|kasten|kästen|kästn|tray|trays|gebinde|träger|trägern|umkarton|umkartons|ve|ves|display|displays)$/;
const SINGLE = /^(stück|stücke|stücker|stk|flasche|flaschen|packung|packungen|pack|päckchen|dose|dosen|einzeln|einzelne|einzelstück|einzelstücke|tetrapak|tetrapaks|tetrapack|tetrapacks|tüte|tüten|beutel)$/;
const FILLER = new Set(
  'äh ähm öh hm hmm also und dann jetzt hier noch auch mal so ja okay ok gut genau kommen kommt haben hab habe ich wir sind ist da das die der den dem des vom von davon es gibt gibts stehen steht liegen liegt mit bitte weitere weiterer weiteren zusätzlich nochmal nochmals etwa plus sowie insgesamt komma punkt drauf darauf ne oder machen mach sagen wir x weiter minus abzüglich weniger'.split(' '),
);
const ROLLI = /^(rolli|rollis|rolly|rollie|rollo|roli|rollwagen)$/;
const FIX = /^(nein|nee|quatsch|falsch|moment|stopp|stop|sorry|entschuldigung|verkehrt|vielmehr|beziehungsweise)$/;

export interface DictOptions {
  /** vorhandene Rollinummern */
  known?: number[];
  /** in der App bereits ausgewählter Rolli */
  selected?: number | null;
}

/**
 * Manche Spracherkenner schreiben "Rolli eins, sieben Albi" als "Rolli 17 Albi".
 * Gibt es keinen Rolli 17 (oder ist Rolli 1 ausgewählt), wird sauber getrennt.
 */
function splitRolli(toks: Tok[], o: DictOptions): Tok[] {
  return toks.flatMap((t, i) => {
    const p1 = toks[i - 1];
    const p2 = toks[i - 2];
    const isR = (x?: Tok) => x?.t === 'word' && ROLLI.test(x.w);
    if (t.t !== 'num' || !/^\d{2,4}$/.test(t.raw) || !(isR(p1) || (p1?.t === 'word' && /^(nummer|nr)$/.test(p1.w) && isR(p2))) || toks[i + 1]?.t !== 'word') return [t];
    if (/^(starten|start|abgeschlossen|fertig|beenden|aufnehmen)$/.test((toks[i + 1] as { w: string }).w)) return [t];
    const ids = o.selected != null && t.v !== o.selected ? [o.selected] : (o.known ?? []).includes(t.v) ? [] : (o.known ?? []);
    const hit = ids.map(String).filter((n) => t.raw.startsWith(n) && t.raw.length > n.length && t.raw[n.length] !== '0').sort((a, b) => b.length - a.length)[0];
    if (!hit) return [t];
    const q = t.raw.slice(hit.length);
    return [{ t: 'num', v: +hit, raw: hit }, { t: 'sep', hard: true, raw: '' }, { t: 'num', v: +q, raw: q }];
  });
}

export function parseDictation(text: string, ix: Index, opts: DictOptions = {}): DictResult {
  const toks = splitRolli(tokenizeFor(text, ix), opts);
  const res: DictResult = { rolli: null, lines: [], open: [], order: [], closed: false, paused: false, wantsSave: false, wantsSummary: 0, rest: '', positions: 0 };
  const book = new Book(res, ix);
  let buf: El[] = [];
  const flush = () => {
    assemble(buf, ix, book);
    buf = [];
  };
  let i = 0;
  const word = (k: number) => {
    const t = toks[k];
    return t?.t === 'word' ? t.w : '';
  };
  while (i < toks.length) {
    const c = command(toks, i, word, res.paused);
    if (c) {
      if (res.paused && c.cmd !== 'resume' && c.cmd !== 'close') {
        i += c.len;
        continue;
      }
      if (typeof c.cmd === 'object') {
        if (res.rolli !== null && (res.closed || res.rolli !== c.cmd.rolli)) {
          // Neuer Rolli: Rest gehört zur nächsten Aufnahme
          flush();
          res.closed = true;
          res.rest = toks.slice(i).map((t) => (t.t === 'sep' ? ',' : t.raw)).join(' ');
          break;
        }
        flush();
        res.rolli = c.cmd.rolli;
      } else {
        flush();
        if (c.cmd === 'delete') book.undo();
        if (c.cmd === 'pause') res.paused = true;
        if (c.cmd === 'resume') res.paused = false;
        if (c.cmd === 'close') res.closed = true;
        if (c.cmd === 'save') res.wantsSave = true;
        if (c.cmd === 'summary') res.wantsSummary++;
      }
      i += c.len;
      continue;
    }
    if (res.paused || res.closed) {
      i++;
      continue;
    }
    i += element(toks, i, word, buf);
  }
  flush();
  book.finish();
  return res;
}

function command(toks: Tok[], i: number, word: (k: number) => string, paused: boolean): { cmd: Cmd; len: number } | null {
  const w = word(i);
  if (!w) return null;
  const edge = (k: number) => k < 0 || k >= toks.length || toks[k].t === 'sep';
  if (ROLLI.test(w)) {
    let k = i + 1;
    if (/^(ist|wird|jetzt)$/.test(word(k))) k++;
    if (/^(abgeschlossen|abschließen|abschliessen|fertig|beenden|beendet|ende|komplett|geschlossen)$/.test(word(k))) return { cmd: 'close', len: k + 1 - i };
    if (/^(nummer|nr|numero)$/.test(word(k))) k++;
    const n = toks[k];
    if (n?.t === 'num' && Number.isInteger(n.v)) {
      k++;
      if (/^(abgeschlossen|abschließen|fertig|beenden|ende)$/.test(word(k))) return { cmd: 'close', len: k + 1 - i };
      if (/^(starten|start|startet|beginnen|aufnehmen|anfangen)$/.test(word(k))) k++;
      return { cmd: { rolli: n.v }, len: k - i };
    }
    return null;
  }
  if (/^(aufnahme|zählung|erfassung)$/.test(w) && /^(beenden|beendet|abgeschlossen|abschließen|fertig|ende|stopp|stoppen)$/.test(word(i + 1))) return { cmd: 'close', len: 2 };
  if (/^(letzte|letzten|letzter|letztes)$/.test(w)) {
    for (let k = i + 1; k <= i + 3; k++) if (/^(löschen|streichen|entfernen|rückgängig|weg|zurück|zurücknehmen)$/.test(word(k))) return { cmd: 'delete', len: k + 1 - i };
  }
  if (FIX.test(w)) {
    const k = toks[i + 1]?.t === 'sep' ? i + 2 : i + 1;
    if (word(k) === 'doch' && word(k + 1) === 'nicht') return { cmd: 'delete', len: k + 2 - i };
  }
  if (w === 'rückgängig') return { cmd: 'delete', len: 1 };
  if (w === 'pause' && edge(i + 1)) return { cmd: 'pause', len: 1 };
  if (w === 'weiter' && (paused || (edge(i + 1) && edge(i - 1)))) return { cmd: 'resume', len: 1 };
  if (w === 'zusammenfassung') return { cmd: 'summary', len: 1 };
  if ((w === 'speichern' || w === 'abspeichern') && edge(i + 1)) return { cmd: 'save', len: 1 };
  return null;
}

/** Ein Element (Menge, Wortfolge, Markierung) lesen; liefert Anzahl verbrauchter Token. */
function element(toks: Tok[], i: number, word: (k: number) => string, buf: El[]): number {
  const t = toks[i];
  if (t.t === 'sep') {
    buf.push({ k: 'sep', hard: t.hard });
    return 1;
  }
  if (t.t === 'word') {
    const w = t.w;
    if (/^(korrektur|korrigiere|korrigieren|berichtigung)$/.test(w)) return buf.push({ k: 'korr' }), 1;
    if (FIX.test(w)) return buf.push({ k: 'fix' }), 1;
    if (w === 'ich' && word(i + 1) === 'meine') return buf.push({ k: 'fix' }), 2;
    if (w === 'dazu' || w === 'hinzu' || w === 'obendrauf') return buf.push({ k: 'more' }), 1;
    if (FILLER.has(w)) return 1;
    if (SINGLE.test(w) || PACK.test(w)) {
      // Einheit ohne Zahl ("Karton Albi Orange") ist keine Menge und kein Name
      return 1;
    }
    const last = buf[buf.length - 1];
    if (last?.k === 'w') {
      last.q.words.push(w);
      last.raw += ' ' + w;
    } else buf.push({ k: 'w', q: { words: [w], size: null }, raw: w });
    return 1;
  }
  if (t.t === 'size') {
    const last = buf[buf.length - 1];
    if (last?.k === 'w') {
      last.q.size = { v: t.v, unit: t.unit };
      last.raw += ' ' + t.raw;
    } else buf.push({ k: 'w', q: { words: [], size: { v: t.v, unit: t.unit } }, raw: t.raw });
    return 1;
  }
  if (t.t === 'xpack') {
    const prev = buf[buf.length - 1];
    if (prev?.k === 'q' && prev.a.per === null && !prev.explicit) {
      prev.a.per = t.v;
      prev.explicit = true;
      prev.raw += ' ' + t.raw;
    } else buf.push({ k: 'q', a: { n: 1, per: t.v, extra: 0 }, explicit: true, raw: t.raw });
    return 1;
  }
  // Zahl
  const next = word(i + 1);
  if (!Number.isInteger(t.v) && !PACK.test(next)) {
    // "0,33" ohne "Liter" ist eine Füllmenge
    const last = buf[buf.length - 1];
    if (last?.k === 'w') {
      last.q.size = { v: t.v, unit: 'l' };
      last.raw += ' ' + t.raw;
    } else buf.push({ k: 'w', q: { words: [], size: { v: t.v, unit: 'l' } }, raw: t.raw });
    return 1;
  }
  let len = 1;
  const a: Amount = { n: t.v, per: null, extra: 0 };
  if (/^(minus|abzüglich|weniger)$/.test(word(i - 1))) a.neg = true;
  let explicit = false;
  let raw = a.neg ? `minus ${t.raw}` : t.raw;
  if (PACK.test(next)) {
    a.per = 'pack';
    explicit = true;
    raw += ' ' + next;
    len = 2;
    // "zwei Kartons mit (jeweils) sechs Stück"
    let k = i + 2;
    if (/^(mit|à|a|zu|je)$/.test(word(k))) {
      while (/^(mit|à|a|zu|je|jeweils)$/.test(word(k))) k++;
      const n2 = toks[k];
      if (n2?.t === 'num' && Number.isInteger(n2.v)) {
        a.per = n2.v;
        k++;
        if (SINGLE.test(word(k))) k++;
        raw += ` mit ${n2.raw}`;
        len = k - i;
      }
    }
  } else if (SINGLE.test(next)) {
    explicit = true;
    raw += ' ' + next;
    len = 2;
  }
  // "zwei Kartons und drei Stück" / "sieben Kartons plus 13"
  const prev = buf[buf.length - 1];
  const joiner = word(i - 1);
  if (prev?.k === 'q' && prev.a.per !== null && a.per === null && prev.a.extra === 0 && (explicit || joiner === 'plus' || joiner === 'und')) {
    prev.a.extra = a.n;
    prev.raw += ' + ' + raw;
    return len;
  }
  buf.push({ k: 'q', a, explicit, raw });
  return len;
}

/** Mengen und Namen zu Positionen verbinden. */
function assemble(els: El[], ix: Index, book: Book) {
  if (!els.length) return;
  // 1. Namen aufbereiten: an Markennamen trennen, "Albi, Orange" zusammenführen
  let seq: El[] = [];
  for (const e of els) {
    if (e.k !== 'w') {
      seq.push(e);
      continue;
    }
    for (const part of splitWords(e, ix)) seq.push(part);
  }
  for (let i = 0; i < seq.length; i++) {
    const a = seq[i];
    if (a.k !== 'w') continue;
    const j = seq[i + 1]?.k === 'sep' ? i + 2 : i + 1;
    const b = seq[j];
    if (b?.k !== 'w') continue;
    const cleaned = cleanWords(a.q.words, ix);
    const joined: Query = { words: [...a.q.words, ...b.q.words], size: b.q.size ?? a.q.size };
    const brandOnly = isBrandOnly(cleaned, ix) && brandAt(cleanWords(b.q.words, ix), 0, ix) === 0;
    const onlySize = !a.q.words.length || !b.q.words.length;
    const better =
      j === i + 2 && matchArticle(b.q, ix).kind !== 'unique' && matchArticle(a.q, ix).kind !== 'unique' && matchArticle(joined, ix).kind === 'unique';
    if (brandOnly || onlySize || better) {
      seq.splice(i, j - i + 1, { k: 'w', q: joined, raw: `${a.raw} ${b.raw}` });
      i--;
    }
  }
  // 2. An Korrekturwörtern in Abschnitte teilen
  let part: El[] = [];
  let mode: 'add' | 'fix' | 'korr' = 'add';
  const emit = () => {
    pair(part, ix, book, mode);
    part = [];
  };
  for (const e of seq) {
    if (e.k === 'fix' || e.k === 'korr') {
      // "sieben, nein, acht Albi Orange": die hängende Zahl davor gilt nicht
      if (e.k === 'fix') {
        const dangling = lastReal(part);
        const names = part.filter((x) => x.k === 'w').length;
        const nums = part.filter((x) => x.k === 'q').length;
        if (dangling?.k === 'q' && nums > names) {
          part.splice(part.lastIndexOf(dangling), 1);
          emit();
          mode = 'add';
          continue;
        }
      }
      // "Albi Orange Korrektur zwölf" / "nein, Korrektur ..."
      const had = part.some((x) => x.k === 'w' || x.k === 'q');
      if (had) emit();
      mode = e.k === 'korr' ? 'korr' : mode === 'korr' && !had ? 'korr' : 'fix';
      continue;
    }
    part.push(e);
  }
  emit();
}
const lastReal = (p: El[]) => [...p].reverse().find((x) => x.k === 'q' || x.k === 'w');

function splitWords(e: Extract<El, { k: 'w' }>, ix: Index): El[] {
  const words = cleanWords(e.q.words, ix);
  if (matchArticle({ words, size: e.q.size }, ix).kind === 'unique') return [{ ...e, q: { words, size: e.q.size } }];
  const cuts: number[] = [];
  let first = brandAt(words, 0, ix);
  for (let i = Math.max(1, first); i < words.length; i++) {
    const n = brandAt(words, i, ix);
    if (!n) continue;
    const from = cuts[cuts.length - 1] ?? 0;
    // Nur trennen, wenn links schon ein Artikelname steht (nicht nur die Marke)
    if (i - from > first) {
      cuts.push(i);
      first = n;
      i += n - 1;
    }
  }
  if (!cuts.length) return [{ ...e, q: { words, size: e.q.size } }];
  const out: El[] = [];
  [0, ...cuts].forEach((from, k) => {
    const ws = words.slice(from, cuts[k] ?? words.length);
    const last = k === cuts.length;
    out.push({ k: 'w', q: { words: ws, size: last ? e.q.size : null }, raw: ws.join(' ') });
  });
  return out;
}

interface Pair {
  w: Extract<El, { k: 'w' }> | null;
  q: Extract<El, { k: 'q' }> | null;
  /** Menge wurde nach dem Namen gesprochen */
  after?: boolean;
}

/** Günstigste Zuordnung Menge<->Name; kennt "sieben Albi" und "Albi sieben". */
function pair(els: El[], ix: Index, book: Book, mode: 'add' | 'fix' | 'korr') {
  interface S {
    cost: number;
    dir: -1 | 0 | 1;
    pairs: Pair[];
  }
  const items: { e: Extract<El, { k: 'w' | 'q' }>; gap: number }[] = [];
  let gap = 0;
  for (const e of els) {
    if (e.k === 'sep') gap = Math.max(gap, e.hard ? 1.6 : 1);
    else if (e.k === 'more') {
      gap = Math.max(gap, 1.6);
      continue;
    } else if (e.k === 'w' || e.k === 'q') {
      items.push({ e, gap });
      gap = 0;
    }
  }
  if (!items.length) return;
  // Zustände je Position: Kosten für beide Sprechrichtungen getrennt halten
  let states: S[][] = [[{ cost: 0, dir: 0, pairs: [] }]];
  const best = (list: S[]): S[] => {
    const by = new Map<number, S>();
    for (const s of list) if (!by.has(s.dir) || by.get(s.dir)!.cost > s.cost) by.set(s.dir, s);
    return [...by.values()];
  };
  for (let i = 1; i <= items.length; i++) {
    const cur: S[] = [];
    const a = items[i - 1].e;
    for (const s of states[i - 1]) cur.push({ cost: s.cost + 3, dir: s.dir, pairs: [...s.pairs, a.k === 'w' ? { w: a, q: null } : { w: null, q: a }] });
    if (i >= 2) {
      const b = items[i - 2].e;
      if (a.k !== b.k) {
        const dir: -1 | 1 = b.k === 'q' ? -1 : 1;
        const p: Pair = a.k === 'w' ? { w: a, q: b as Extract<El, { k: 'q' }> } : { w: b as Extract<El, { k: 'w' }>, q: a as Extract<El, { k: 'q' }>, after: true };
        for (const s of states[i - 2])
          cur.push({ cost: s.cost + items[i - 1].gap + (dir === 1 ? 0.1 : 0) + (s.dir !== 0 && s.dir !== dir ? 0.5 : 0), dir, pairs: [...s.pairs, p] });
      }
    }
    states[i] = best(cur);
  }
  const win = states[items.length].reduce((x, y) => (y.cost < x.cost ? y : x));
  // "fünf Kartons Cola Zero und drei einzelne": lose Stücke zur Position davor
  const pairs: Pair[] = [];
  for (const p of win.pairs) {
    const prev = pairs[pairs.length - 1];
    if (!p.w && p.q?.explicit && p.q.a.per === null && prev?.w && prev.q && prev.q.a.per !== null && !prev.q.a.extra) {
      prev.q = { ...prev.q, a: { ...prev.q.a, extra: p.q.a.n }, raw: `${prev.q.raw} + ${p.q.raw}` };
    } else pairs.push({ ...p });
  }
  let first = true;
  for (const p of pairs) {
    if (first && mode === 'fix') book.fixLast(p, ix);
    else if (mode === 'korr') book.set(p, ix);
    else book.add(p, ix);
    first = false;
  }
}

interface Entry {
  key: string;
  kind: 'line' | 'open';
  articleId?: string;
  qty: number;
  open?: DictOpen;
  raw: string;
  set: boolean;
}

/** Führt Buch über die genannten Positionen, mit Rückgängig. */
class Book {
  private log: Entry[] = [];
  private lastBrand = '';
  private seq = 0;
  private res: DictResult;
  private ix: Index;
  constructor(res: DictResult, ix: Index) {
    this.res = res;
    this.ix = ix;
  }
  isEmpty() {
    return this.log.length === 0;
  }
  undo() {
    this.log.pop();
  }
  add(p: Pair, ix: Index, set = false) {
    this.log.push(this.entry(p, ix, set));
  }
  set(p: Pair, ix: Index) {
    const last = this.log[this.log.length - 1];
    if (!p.w && p.q && last) {
      // "Korrektur zwölf": letzte Position auf zwölf setzen
      this.amendQty(last, p.q, true);
      return;
    }
    this.add(p, ix, true);
  }
  /** "nein ..." ersetzt die letzte Position */
  fixLast(p: Pair, ix: Index) {
    const last = this.log[this.log.length - 1];
    if (!last) return this.add(p, ix);
    if (!p.w && p.q) return this.amendQty(last, p.q, last.set);
    this.log.pop();
    const e = this.entry(p, ix, last.set);
    if (!p.q) {
      // nur anderer Artikel, Menge bleibt
      if (e.open && last.open) Object.assign(e.open, { qty: last.open.qty, packs: last.open.packs, extra: last.open.extra });
      else if (e.open) e.open.qty = last.qty;
      if (e.open?.problem === 'quantity' && e.articleId && last.kind === 'line') {
        e.kind = 'line';
        e.qty = last.qty;
        delete e.open;
      }
    }
    this.log.push(e);
  }
  private amendQty(last: Entry, q: Extract<El, { k: 'q' }>, set: boolean) {
    last.raw += `, ${q.raw}`;
    last.set = set;
    const id = last.articleId;
    if (id) {
      const { qty, open } = this.pieces(q.a, id);
      last.kind = open ? 'open' : 'line';
      last.qty = qty;
      last.open = open ? this.mkOpen(last.key, 'packsize', last.raw, q.a, [id], set) : undefined;
    } else if (last.open) {
      last.open = this.mkOpen(last.key, last.open.problem, last.raw, q.a, last.open.candidates, set, last.open.name);
    }
  }
  private pieces(a: Amount, id: string): { qty: number; open: boolean } {
    if (a.per === null) return { qty: a.n + a.extra, open: false };
    const per = a.per === 'pack' ? this.ix.byId.get(id)?.unitsPerPack : a.per;
    const qty = per ? a.n * per + a.extra : 0;
    return !per || !Number.isInteger(qty) ? { qty: 0, open: true } : { qty, open: false };
  }
  private mkOpen(key: string, problem: Problem, raw: string, a: Amount | null, candidates: string[], set: boolean, name = ''): DictOpen {
    const fixed = a && typeof a.per === 'number';
    return {
      key,
      problem,
      raw,
      name,
      qty: a ? (fixed ? a.n * (a.per as number) + a.extra : a.per === 'pack' ? a.n : a.n + a.extra) : null,
      packs: a?.per === 'pack',
      extra: a?.per === 'pack' ? a.extra : 0,
      candidates,
      set,
    };
  }
  private entry(p: Pair, ix: Index, set: boolean): Entry {
    const key = `p${++this.seq}`;
    const raw = (p.after ? [p.w?.raw, p.q?.raw] : [p.q?.raw, p.w?.raw]).filter(Boolean).join(' ');
    const amount = p.q?.a ?? null;
    if (!p.w || !p.w.q.words.length) {
      return { key, kind: 'open', qty: 0, raw, set, open: this.mkOpen(key, 'unknown', raw, amount, [], set) };
    }
    const m = matchArticle(p.w.q, ix, this.lastBrand);
    if (m.kind !== 'unique') {
      const problem = m.kind === 'none' ? 'unknown' : m.kind;
      return { key, kind: 'open', qty: 0, raw, set, open: this.mkOpen(key, problem, raw, amount, m.ids, set, p.w.q.words.join(' ')) };
    }
    const id = m.ids[0];
    this.lastBrand = ix.byId.get(id)?.brand ?? '';
    if (!amount) return { key, kind: 'open', articleId: id, qty: 0, raw, set, open: this.mkOpen(key, 'quantity', raw, null, [id], set) };
    if (amount.neg) return { key, kind: 'open', qty: 0, raw, set, open: this.mkOpen(key, 'uncertain', raw, amount, [id], set) };
    const { qty, open } = this.pieces(amount, id);
    if (open) return { key, kind: 'open', articleId: id, qty: 0, raw, set, open: this.mkOpen(key, 'packsize', raw, amount, [id], set) };
    return { key, kind: 'line', articleId: id, qty, raw, set };
  }
  finish() {
    const lines = new Map<string, DictLine>();
    for (const e of this.log) {
      if (e.kind === 'open') {
        this.res.open.push(e.open!);
        this.res.order.push(e.key);
        continue;
      }
      const id = e.articleId!;
      const l = lines.get(id);
      if (l) {
        l.qty = e.set ? e.qty : l.qty + e.qty;
        l.raw.push(e.raw);
        this.res.order = this.res.order.filter((k) => k !== l.key);
        this.res.order.push(l.key);
      } else {
        lines.set(id, { key: id, articleId: id, qty: e.qty, raw: [e.raw] });
        this.res.order.push(id);
      }
    }
    this.res.lines = [...lines.values()];
    this.res.positions = this.log.length;
  }
}

/** Rückfrage im Klartext, für Anzeige und Sprachausgabe. */
export function question(o: DictOpen, ix: Index): string {
  const label = (id: string) => {
    const a = ix.byId.get(id);
    return a ? articleLabel(a, ix.byId.values()) : '?';
  };
  if (o.problem === 'packsize') return `Wie viele Stück sind in einem Karton ${label(o.candidates[0])}?`;
  if (o.problem === 'quantity') return `Wie viele ${label(o.candidates[0])}?`;
  if (o.problem === 'unknown' || !o.candidates.length) return `Diesen Artikel kenne ich nicht: „${o.raw}“. Welcher ist gemeint?`;
  const c = o.candidates.slice(0, 4).map(label);
  if (c.length === 1) return `Meinst du ${c[0]}?`;
  return `Meinst du ${c.slice(0, -1).join(', ')} oder ${c[c.length - 1]}?`;
}

export type Answer = { articleId: string } | { number: number } | { skip: true } | { drop: true } | null;

/** Gesprochene Antwort auf eine Rückfrage verstehen. */
export function parseAnswer(text: string, o: DictOpen, ix: Index): Answer {
  const n = norm(text);
  if (/^(überspringen|später|weiß nicht|weiß ich nicht|weiter)$/.test(n)) return { skip: true };
  if (/^(löschen|weglassen|verwerfen|streichen)$/.test(n)) return { drop: true };
  const toks = tokenizeFor(text, ix);
  if (o.problem === 'packsize' || o.problem === 'quantity') {
    const num = toks.find((t) => t.t === 'num');
    return num?.t === 'num' && Number.isInteger(num.v) && num.v > 0 ? { number: num.v } : null;
  }
  const ord = n.match(/^(?:das |die |den |der )?(erste[nrs]?|zweite[nrs]?|dritte[nrs]?|vierte[nrs]?)$/);
  if (ord) {
    const i = ['ers', 'zwe', 'dri', 'vie'].indexOf(ord[1].slice(0, 3));
    return o.candidates[i] ? { articleId: o.candidates[i] } : null;
  }
  if (o.candidates.length === 1 && /^(ja|jo|jap|genau|richtig|stimmt|korrekt)\b/.test(n)) return { articleId: o.candidates[0] };
  const words = toks.flatMap((t) => (t.t === 'word' && !FILLER.has(t.w) ? [t.w] : []));
  const s = toks.find((t) => t.t === 'size');
  const size = s?.t === 'size' ? { v: s.v, unit: s.unit } : null;
  if (size && !words.length) {
    const hit = o.candidates.filter((id) => ix.byId.get(id)?.size === size.v);
    return hit.length === 1 ? { articleId: hit[0] } : null;
  }
  const m = o.candidates.length ? matchArticle({ words, size }, ix, undefined, o.candidates) : { kind: 'none' as const, ids: [] };
  if (m.kind === 'unique') return { articleId: m.ids[0] };
  const all = matchArticle({ words, size }, ix);
  return all.kind === 'unique' ? { articleId: all.ids[0] } : null;
}

/** Offene Position mit gewähltem Artikel in Stück umrechnen; null = VE fehlt noch. */
export function openPieces(o: Pick<DictOpen, 'qty' | 'packs' | 'extra'>, unitsPerPack: number | null | undefined): number | null {
  if (o.qty === null) return null;
  if (!o.packs) return o.qty;
  if (!unitsPerPack) return null;
  const n = o.qty * unitsPerPack + o.extra;
  return Number.isInteger(n) ? n : null;
}

export function summaryText(r: DictResult, ix: Index): string {
  const total = r.lines.reduce((s, l) => s + l.qty, 0);
  const parts = r.lines.map((l) => `${fmtNum(l.qty)} ${articleLabel(ix.byId.get(l.articleId)!, ix.byId.values())}`);
  return `${r.lines.length} Artikel, ${fmtNum(total)} Stück. ${parts.join(', ')}.${r.open.length ? ` ${r.open.length} Positionen sind noch zu prüfen.` : ''}`;
}

