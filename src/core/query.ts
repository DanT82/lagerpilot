/** Fragen an den Lagerbestand verstehen und ehrlich beantworten. */
import type { AppData, Rolli } from './types.ts';
import { sum } from './types.ts';
import { articleLabel, brandAt, cleanWords, matchArticle, tokenizeFor, type Index } from './matcher.ts';
import { activeRollis, ageOf } from './ops.ts';
import { fmtNum } from './text.ts';

export interface Hit {
  articleId: string;
  total: number;
  places: { rolli: Rolli; qty: number }[];
}
export interface AnswerResult {
  text: string;
  hits: Hit[];
  rollis: Rolli[];
}

export function stockOf(d: AppData, articleId: string): Hit {
  const places = activeRollis(d).filter((r) => r.items[articleId]).map((r) => ({ rolli: r, qty: r.items[articleId] }));
  return { articleId, total: places.reduce((s, p) => s + p.qty, 0), places };
}

const WORDS = ['null', 'eine', 'zwei', 'drei', 'vier', 'fünf', 'sechs', 'sieben', 'acht', 'neun', 'zehn', 'elf', 'zwölf'];
const say = (n: number, start = false) => {
  const w = n <= 12 ? WORDS[n] : fmtNum(n);
  return start ? w.charAt(0).toUpperCase() + w.slice(1) : w;
};
const list = (p: string[]) => (p.length < 2 ? (p[0] ?? '') : `${p.slice(0, -1).join(', ')} und ${p[p.length - 1]}`);
const packs = (n: number) => `${fmtNum(n)} ${n === 1 ? 'Packung' : 'Packungen'}`;
const NOTHING = 'Auf den bisher erfassten Rollis ist kein Bestand dieses Artikels hinterlegt.';
const STOP = new Set('haben hat habe wir ich noch im in dem den der die das ein eine einen lager wo steht stehen ist sind liegt liegen finde gibt es von vom viele wie wieviel wieviele packungen packung flaschen flasche stück dosen karton kartons insgesamt auf welche welcher welchen welches rollis rolli enthalten enthält befinden befindet sich was mir zeige zeig such suche nach bitte bestand artikel da drauf und mehr als haltet hast du'.split(' '));

export function answer(q: string, d: AppData, ix: Index, now = Date.now()): AnswerResult {
  const toks = tokenizeFor(q, ix);
  const words = toks.flatMap((t) => (t.t === 'word' ? [t.w] : []));
  const has = (re: RegExp) => words.some((w) => re.test(w));
  const rollis = activeRollis(d);
  const nums = toks.flatMap((t) => (t.t === 'num' ? [t.v] : []));
  const rolliAt = toks.findIndex((t) => t.t === 'word' && /^(rolli|rolly|roli|rollie)$/.test(t.w));
  const none = (text: string): AnswerResult => ({ text, hits: [], rollis: [] });

  // "Welche Rollis wurden länger als sieben Tage nicht kontrolliert?"
  if (has(/^tagen?$/) || has(/^(veraltet|veraltete|überfällig)$/)) {
    const limit = nums[0] ?? d.settings.staleDays;
    const old = rollis.filter((r) => {
      const a = ageOf(r.countedAt, d.settings, now);
      return a.age === 'none' || a.days > limit;
    });
    return { hits: [], rollis: old, text: old.length ? `${old.length === 1 ? 'Ein Rolli wurde' : `${old.length} Rollis wurden`} länger als ${limit} Tage nicht aufgenommen: ${list(old.map((r) => `Rolli ${r.number}`))}.` : `Alle Rollis wurden in den letzten ${limit} Tagen aufgenommen.` };
  }
  // "Welche Artikel befinden sich auf mehreren Rollis?"
  if (has(/^(mehreren|mehrere|verschiedenen)$/) && has(/^rollis$/)) {
    const ids = new Set(rollis.flatMap((r) => Object.keys(r.items)));
    const hits = [...ids].map((id) => stockOf(d, id)).filter((h) => h.places.length > 1).sort((a, b) => b.places.length - a.places.length || b.total - a.total);
    return { hits, rollis: [], text: hits.length ? `${hits.length} Artikel ${hits.length === 1 ? 'steht' : 'stehen'} auf mehreren Rollis.` : 'Kein Artikel steht auf mehreren Rollis.' };
  }
  // "Was befindet sich auf Rolli vier?"
  const nr = rolliAt >= 0 ? toks.slice(rolliAt + 1, rolliAt + 3).find((t) => t.t === 'num') : undefined;
  if (nr?.t === 'num') {
    const r = rollis.find((x) => x.number === nr.v);
    if (!r) return none(`Rolli ${nr.v} gibt es nicht.`);
    const n = Object.keys(r.items).length;
    if (!r.countedAt && !n) return { hits: [], rollis: [r], text: `Rolli ${r.number} wurde noch nicht aufgenommen.` };
    const hits = Object.entries(r.items).map(([articleId, qty]) => ({ articleId, total: qty, places: [{ rolli: r, qty }] })).sort((a, b) => b.total - a.total);
    return { hits, rollis: [r], text: n ? `Bei der letzten Aufnahme ${n === 1 ? 'war ein Artikel' : `waren ${n} Artikel`} mit ${packs(sum(r.items))} auf Rolli ${r.number}.` : `Rolli ${r.number} war bei der letzten Aufnahme leer.` };
  }

  const name = cleanWords(words, ix).filter((w) => !STOP.has(w));
  if (!name.length) return none('Nenne einen Artikel oder einen Rolli, zum Beispiel „Wo steht Albi Orange?“');
  const size = toks.find((t) => t.t === 'size');
  const query = { words: name, size: size?.t === 'size' ? { v: size.v, unit: size.unit } : null };
  const label = (id: string) => articleLabel(d.articles[id], ix.byId.values());

  // Warengruppe: "Wie viele Packungen Saft?"
  const groups = [...new Set(Object.values(d.articles).map((a) => a.group).filter((g): g is string => !!g))];
  const g = groups.find((x) => name.length === 1 && [x.toLowerCase(), x.toLowerCase() + 'n', x.toLowerCase() + 'e'].includes(name[0].replace('säfte', 'saft')));
  const isBrand = brandAt(name, 0, ix) === name.length;
  if (g || isBrand) {
    const ids = [...ix.byId.values()].filter((a) => (g ? a.group === g : cleanWords(a.brand.toLowerCase().replace(/-/g, ' ').split(' '), ix).join(' ') === name.join(' '))).map((a) => a.id);
    const hits = ids.map((id) => stockOf(d, id)).filter((h) => h.total > 0).sort((a, b) => b.total - a.total);
    const on = rollis.filter((r) => hits.some((h) => r.items[h.articleId]));
    const what = g ?? d.articles[ids[0]]?.brand;
    const total = hits.reduce((s, h) => s + h.total, 0);
    if (!hits.length) return none(`Auf den bisher erfassten Rollis ist kein Bestand von ${what} hinterlegt.`);
    return { hits, rollis: on, text: `Bei der letzten Aufnahme wurden insgesamt ${packs(total)} ${what} erfasst, verteilt auf ${list(on.map((r) => `Rolli ${r.number}`))}.` };
  }

  const m = matchArticle(query, ix);
  if (m.kind === 'none') return none('Diesen Artikel finde ich im Artikelstamm nicht.');
  if (m.kind !== 'unique') {
    const hits = m.ids.map((id) => stockOf(d, id));
    return { hits, rollis: [], text: `Meinst du ${m.ids.slice(0, 4).map(label).join(' oder ')}?` };
  }
  const h = stockOf(d, m.ids[0]);
  if (!h.total) return { hits: [h], rollis: [], text: NOTHING };
  const where = h.places.map((p, i) => `${say(p.qty, i === 0)} auf Rolli ${p.rolli.number}`);
  const want = has(/^(haben|hat|gibt)$/) && nums.length ? nums[0] : null;
  const lead = want ? (h.total >= want ? 'Laut letzter Aufnahme ja. ' : `Laut letzter Aufnahme nicht genug: ${fmtNum(h.total)} statt ${fmtNum(want)}. `) : '';
  return { hits: [h], rollis: h.places.map((p) => p.rolli), text: `${lead}Bei der letzten Aufnahme wurden insgesamt ${packs(h.total)} ${label(h.articleId)} erfasst. ${list(where)}.` };
}
