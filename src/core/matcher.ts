/** Gesprochene Artikelnamen dem Artikelstamm zuordnen. Erfindet nie etwas. */
import type { Article, Settings } from './types.ts';
import { fixHohesC, norm, similarity, tokenize, wordToNumber, type Tok } from './text.ts';

interface Entry {
  a: Article;
  tokens: string[];
  brandLen: number;
}
export interface Index {
  entries: Entry[];
  byId: Map<string, Article>;
  brands: string[][];
  vocab: Set<string>;
  aliases: Map<string, string[]>;
  protectedPhrases: string[];
  fixes: { from: string[]; to: string[] }[];
}

const nameTokens = (s: string) => norm(s).split(' ').filter(Boolean);

export function articleLabel(a: Article, all?: Iterable<Article>): string {
  const base = `${a.brand} ${a.name}`.trim();
  if (!all) return base;
  for (const o of all)
    if (o.id !== a.id && o.active && norm(o.brand + ' ' + o.name) === norm(base)) return [base, sizeLabel(a), a.packaging].filter(Boolean).join(' ');
  return base;
}
export const sizeLabel = (a: Article): string =>
  a.size ? `${a.size.toLocaleString('de-DE')} ${a.unit === 'l' ? 'Liter' : (a.unit ?? '')}`.trim() : '';

export function buildIndex(articles: Iterable<Article>, settings: Pick<Settings, 'corrections'>): Index {
  const entries: Entry[] = [];
  const byId = new Map<string, Article>();
  const vocab = new Set<string>();
  const brandSet = new Map<string, string[]>();
  const aliases = new Map<string, string[]>();
  const prot = new Set<string>();
  for (const a of articles) {
    if (!a.active) continue;
    byId.set(a.id, a);
    const b = nameTokens(a.brand);
    const tokens = [...b, ...nameTokens(a.name)];
    tokens.forEach((t) => vocab.add(t));
    if (b.length) brandSet.set(b.join(' '), b);
    entries.push({ a, tokens, brandLen: b.length });
    for (const al of a.aliases) {
      const k = norm(al);
      if (!k) continue;
      aliases.set(k, [...(aliases.get(k) ?? []), a.id]);
      nameTokens(al).forEach((t) => vocab.add(t));
      if (hasNumber(k)) prot.add(k);
    }
    for (const part of [norm(a.brand), norm(a.name)]) if (part.includes(' ') && hasNumber(part)) prot.add(part);
  }
  return {
    entries,
    byId,
    vocab,
    aliases,
    brands: [...brandSet.values()].sort((x, y) => y.length - x.length),
    protectedPhrases: [...prot],
    fixes: settings.corrections.map((c) => ({ from: nameTokens(c.from), to: nameTokens(c.to) })).filter((c) => c.from.length && c.to.length),
  };
}
const hasNumber = (s: string) => s.split(' ').some((t) => wordToNumber(t) !== null);

export const tokenizeFor = (text: string, ix: Index): Tok[] => tokenize(fixHohesC(text), ix.protectedPhrases);

/** Bekannte Hörfehler ersetzen, zusammen-/auseinandergeschriebene Wörter angleichen. */
export function cleanWords(words: string[], ix: Index): string[] {
  let w = [...words];
  for (const f of ix.fixes)
    for (let i = 0; i + f.from.length <= w.length; i++)
      if (f.from.every((x, k) => w[i + k] === x)) w.splice(i, f.from.length, ...f.to);
  const out: string[] = [];
  for (let i = 0; i < w.length; i++) {
    const j = w[i] + (w[i + 1] ?? '');
    if (i + 1 < w.length && ix.vocab.has(j) && !(ix.vocab.has(w[i]) && ix.vocab.has(w[i + 1]))) {
      out.push(j);
      i++;
      continue;
    }
    if (!ix.vocab.has(w[i]) && w[i].length >= 7) {
      let split = 0;
      for (let k = 3; k <= w[i].length - 3; k++) if (ix.vocab.has(w[i].slice(0, k)) && ix.vocab.has(w[i].slice(k))) split = k;
      if (split) {
        out.push(w[i].slice(0, split), w[i].slice(split));
        continue;
      }
    }
    out.push(w[i]);
  }
  return out;
}

export interface Query {
  words: string[];
  size?: { v: number; unit: string } | null;
}
export type MatchKind = 'unique' | 'ambiguous' | 'uncertain' | 'none';
export interface Match {
  kind: MatchKind;
  /** bei 'unique' genau einer, sonst Vorschläge in sinnvoller Reihenfolge */
  ids: string[];
}

const toMl = (v: number, u: string) => (u === 'l' || u === 'kg' ? v * 1000 : u === 'cl' ? v * 10 : v);
const SURE = 0.86;

export function matchArticle(q: Query, ix: Index, lastBrand?: string, only?: string[]): Match {
  const words = cleanWords(q.words, ix);
  if (!words.length) return { kind: 'none', ids: [] };
  const allow = only ? new Set(only) : null;
  const sizeOk = (a: Article) => !q.size || !a.size || !a.unit || Math.abs(toMl(a.size, a.unit) - toMl(q.size.v, q.size.unit)) < 1;
  // Genannte Füllmenge schlägt alles: "Cola 0,5" darf nie auf 1,5 landen.
  const entries = ix.entries.filter((e) => (!allow || allow.has(e.a.id)) && sizeOk(e.a));

  const al = (ix.aliases.get(words.join(' ')) ?? ix.aliases.get(q.words.join(' ')) ?? []).filter((id) => entries.some((e) => e.a.id === id));
  if (al.length === 1) return { kind: 'unique', ids: al };

  const scored = entries
    .map((e) => {
      const used = new Set<number>();
      let total = 0;
      let missed = 0;
      for (const w of words) {
        let best = 0;
        let at = -1;
        e.tokens.forEach((t, i) => {
          if (used.has(i)) return;
          const s = similarity(w, t);
          if (s > best) {
            best = s;
            at = i;
          }
        });
        if (at >= 0) used.add(at);
        else missed++;
        total += best;
      }
      const full = used.size === e.tokens.length;
      const nameHit = [...used].some((i) => i >= e.brandLen);
      return { id: e.a.id, brand: e.a.brand, score: total / words.length, missed, full, nameHit };
    })
    .filter((s) => s.score > 0)
    .sort((x, y) => y.score - x.score || Number(y.full) - Number(x.full));

  const complete = scored.filter((s) => s.missed === 0);
  if (!complete.length) {
    // Mindestens ein Wort passt nirgends: nie automatisch buchen, nur vorschlagen.
    const near = scored.filter((s) => s.nameHit && s.score >= 0.45).slice(0, 4);
    return near.length ? { kind: 'uncertain', ids: near.map((s) => s.id) } : { kind: 'none', ids: [] };
  }
  const top = complete[0].score;
  let close = complete.filter((s) => s.score >= top - 0.08);
  const order = () => {
    const inBrand = (s: { brand: string }) => (lastBrand && s.brand === lastBrand ? 0 : 1);
    return [...close].sort((a, b) => inBrand(a) - inBrand(b) || b.score - a.score).map((s) => s.id);
  };
  if (close.length > 1) {
    // "Coca-Cola" = genau dieser Name, auch wenn es zusätzlich "Coca-Cola Zero" gibt
    const exact = close.filter((s) => s.full && s.score >= 0.9);
    if (exact.length === 1) return { kind: 'unique', ids: [exact[0].id] };
    if (exact.length > 1) close = exact;
    return { kind: 'ambiguous', ids: order().slice(0, 8) };
  }
  return top >= SURE ? { kind: 'unique', ids: [close[0].id] } : { kind: 'uncertain', ids: [close[0].id] };
}

/** Beginnt an Position i ein bekannter Markenname? Liefert dessen Länge. */
export function brandAt(words: string[], i: number, ix: Index): number {
  for (const b of ix.brands) if (b.every((t, k) => words[i + k] === t)) return b.length;
  return 0;
}
export const isBrandOnly = (words: string[], ix: Index): boolean => {
  const n = brandAt(words, 0, ix);
  return n > 0 && n === words.length;
};
