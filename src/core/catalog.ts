/** Artikelstamm per Sprache: "Neuer Sortimentsblock Albi Säfte. Alle folgenden Artikel sind ..." */
import type { Article, Unit } from './types.ts';
import { norm, tokenize, type Tok } from './text.ts';

export interface Draft {
  key: string;
  brand: string;
  name: string;
  size: number | null;
  unit: Unit | null;
  packaging: string;
  packType: string;
  unitsPerPack: number | null;
  block: string;
  group: string;
}
export interface CatalogResult {
  drafts: Draft[];
  block: string;
  closed: boolean;
}

const MODIFIER = /^(naturtrüb|naturtrübe|naturtrüber|trüb|trübe|klar|klare|klarer|rot|rote|roter|weiß|weiss|weiße|mild|milde|milder|light|zero|zuckerfrei|zuckerreduziert|ohne|mit|zucker|fruchtfleisch|direktsaft|nektar|saft|schorle|sanft|still|medium|classic|classik|spritzig|natur|feinherb|alkoholfrei|bio|plus|extra|stark|dunkel|hell|gold|vitamin|vitamine|eisen|calcium|kalzium|magnesium|kohlensäure|koffein|koffeinfrei|sauer|süß|herb|fein|premium|original)$/;
const JOINER = /^(ohne|mit)$/;
const CATEGORY: [RegExp, string][] = [
  [/^(säfte|saft|fruchtsäfte|nektar|nektare|direktsäfte)$/, 'Saft'],
  [/^(limonaden|limonade|limos|limo|cola|softdrinks|erfrischungsgetränke)$/, 'Limonade'],
  [/^(biere|bier|pils|dosenbier)$/, 'Bier'],
  [/^(wasser|mineralwasser|wässer)$/, 'Wasser'],
  [/^(schorlen|schorle)$/, 'Schorle'],
  [/^(eistee|eistees|tee)$/, 'Eistee'],
  [/^(energy|energydrinks|energys)$/, 'Energy'],
];
const PACKAGING: Record<string, string> = {
  tetrapak: 'Tetrapak', tetrapack: 'Tetrapak', tetra: 'Tetrapak', pet: 'PET-Flasche', petflasche: 'PET-Flasche', glas: 'Glasflasche', glasflasche: 'Glasflasche',
  glasflaschen: 'Glasflasche', dose: 'Dose', dosen: 'Dose', flasche: 'Flasche', flaschen: 'Flasche', plastikflasche: 'PET-Flasche', mehrweg: 'Mehrweg', einweg: 'Einweg',
};
const PACK_TYPE: Record<string, string> = { karton: 'Karton', kartons: 'Karton', kiste: 'Kiste', kasten: 'Kasten', tray: 'Tray', träger: 'Träger', gebinde: 'Gebinde', packung: 'Packung' };
const GLUE = /^(im|in|mit|und|jeweils|je|der|die|das|den|dem|ein|eine|einem|einer|zu|à|a|sind|alle|stück|flaschen|packungen|dosen|pro|abgefüllt|verpackt|von|als)$/;

interface Attrs {
  size?: number;
  unit?: Unit;
  packaging?: string;
  packType?: string;
  unitsPerPack?: number;
}

const title = (s: string) =>
  s.split(' ').map((w, i) => (i > 0 && MODIFIER.test(w) && !/^(zero|light|gold|bio|saft|nektar|schorle|direktsaft|zucker|fruchtfleisch|vitamin|vitamine|eisen|calcium|kalzium|magnesium|kohlensäure|koffein|original|classic)$/.test(w) ? w : w.charAt(0).toUpperCase() + w.slice(1))).join(' ');

export function parseCatalog(text: string, knownBrands: string[] = [], start: { brand?: string; block?: string; group?: string } = {}): CatalogResult {
  const toks = tokenize(text.replace(/\bnächster artikel\b|\bneuer artikel\b/gi, '\n'), knownBrands.map(norm).filter((b) => /\d/.test(b) && b.includes(' ')));
  const drafts: Draft[] = [];
  let brand = start.brand ?? '';
  let block = start.block ?? '';
  let group = start.group ?? '';
  let shared: Attrs = {};
  let closed = false;
  let seq = 0;
  let i = 0;
  const w = (k: number) => {
    const t = toks[k];
    return t?.t === 'word' ? t.w : '';
  };
  const sep = (k: number) => k >= toks.length || toks[k].t === 'sep';
  const displayBrand = (raw: string) => knownBrands.find((b) => norm(b) === raw) ?? title(raw);

  /** Eigenschaften ab Position k lesen; liefert neue Position. */
  const attrs = (k: number, into: Attrs, glue: boolean): number => {
    let end = k;
    for (;;) {
      const t = toks[k];
      if (!t) break;
      if (t.t === 'size') {
        into.size = t.v;
        into.unit = t.unit;
        end = ++k;
        continue;
      }
      if (t.t === 'xpack') {
        into.unitsPerPack = t.v;
        end = ++k;
        continue;
      }
      if (t.t === 'num' && Number.isInteger(t.v)) {
        // "sechs Stück pro Karton", "sechs im Karton", "sechs mal eins komma fünf Liter"
        let j = k + 1;
        if (w(j) === 'mal' && toks[j + 1]?.t === 'size') {
          into.unitsPerPack = t.v;
          k = end = j + 1;
          continue;
        }
        while (/^(stück|flaschen|packungen|dosen|einheiten|stk|pro|je|im|in|einem|einer|ein|der|jedem|jeder|à)$/.test(w(j))) j++;
        if (PACK_TYPE[w(j)]) {
          into.unitsPerPack = t.v;
          into.packType = PACK_TYPE[w(j)];
          k = end = j + 1;
          continue;
        }
        if (/^(stück|flaschen|dosen)$/.test(w(k + 1)) && j > k + 1) {
          into.unitsPerPack = t.v;
          k = end = k + 2;
          continue;
        }
        break;
      }
      if (t.t === 'num') {
        into.size = t.v;
        into.unit = 'l';
        end = ++k;
        continue;
      }
      if (t.t === 'word') {
        if (/^(verpackungseinheit|ve)$/.test(t.w) && toks[k + 1]?.t === 'num') {
          into.unitsPerPack = (toks[k + 1] as Extract<Tok, { t: 'num' }>).v;
          k = end = k + 2;
          continue;
        }
        if (PACKAGING[t.w]) {
          into.packaging = PACKAGING[t.w] === 'Flasche' && into.packaging ? into.packaging : PACKAGING[t.w];
          end = ++k;
          continue;
        }
        if (GLUE.test(t.w) && (glue || end > 0)) {
          k++;
          continue;
        }
      }
      if (t.t === 'sep' && !t.hard && glue && Object.keys(into).length) {
        // Komma innerhalb der Eigenschaften nur überspringen, wenn direkt weitere folgen
        const probe: Attrs = {};
        const e = attrs(k + 1, probe, true);
        if (e > k + 1 && Object.keys(probe).length) {
          Object.assign(into, probe);
          k = end = e;
          continue;
        }
      }
      break;
    }
    return end;
  };

  const push = (name: string, own: Attrs) => {
    const a = { ...shared, ...own };
    drafts.push({
      key: `d${++seq}`, brand, name: title(name), size: a.size ?? null, unit: a.unit ?? (a.size ? 'l' : null), packaging: a.packaging ?? '',
      packType: a.packType ?? (a.unitsPerPack ? 'Karton' : ''), unitsPerPack: a.unitsPerPack ?? null, block, group,
    });
  };

  while (i < toks.length) {
    const t = toks[i];
    if (t.t === 'sep') {
      i++;
      continue;
    }
    if (/^(aufnahme|erfassung)$/.test(w(i)) && /^(beenden|beendet|fertig|abgeschlossen|ende)$/.test(w(i + 1))) {
      closed = true;
      break;
    }
    if (/^letzte[nrs]?$/.test(w(i)) && (/^(löschen|streichen)$/.test(w(i + 1)) || /^(löschen|streichen)$/.test(w(i + 2)))) {
      drafts.pop();
      i += /^(löschen|streichen)$/.test(w(i + 1)) ? 2 : 3;
      continue;
    }
    // Überschrift: neuer Block oder neue Marke
    let h = i;
    if (/^(neuer|neue|nächster|nächste)$/.test(w(h))) h++;
    const head = w(h);
    if (/^(sortimentsblock|block|regalblock)$/.test(head) || (head === 'sortiments' && w(h + 1) === 'block') || (/^(marke|hersteller)$/.test(head))) {
      const isBlock = !/^(marke|hersteller)$/.test(head);
      let k = h + (head === 'sortiments' ? 2 : 1);
      const words: string[] = [];
      while (!sep(k) && toks[k].t === 'word' && !/^(alle|ab|jeweils)$/.test(w(k))) words.push(w(k++));
      const rest = words.filter((x) => {
        const c = CATEGORY.find(([re]) => re.test(x));
        // "Coca Cola" ist eine Marke, keine Warengruppe
        if (c && words.length > 1 && !(x === 'cola' && words[0] === 'coca')) {
          group = c[1];
          return false;
        }
        return true;
      });
      brand = displayBrand(rest.join(' '));
      if (isBlock) block = [brand, ...words.filter((x) => !rest.includes(x)).map(title)].join(' ').trim();
      shared = {};
      i = k;
      continue;
    }
    // "Alle folgenden Artikel sind ...", "ab jetzt ..."
    if (/^(alle|ab)$/.test(w(i))) {
      let k = i;
      while (/^(alle|ab|jetzt|hier|folgenden|weiteren|artikel|sorten|sind|haben|kommen)$/.test(w(k))) k++;
      const a: Attrs = {};
      const e = attrs(k, a, true);
      if (Object.keys(a).length) {
        shared = { ...shared, ...a };
        i = e;
        continue;
      }
    }
    if (t.t !== 'word') {
      const a: Attrs = {};
      const e = attrs(i, a, true);
      if (e > i) {
        // Nachgestellte Eigenschaft direkt hinter einem Artikel gilt nur für diesen
        shared = { ...shared, ...a };
        i = e;
      } else i++;
      continue;
    }
    if (/^(und|dann|äh|ähm|also|noch|jetzt|komma|punkt|danach|nächster|weiter|im|in)$/.test(t.w)) {
      i++;
      continue;
    }
    // Artikelname: Hauptwort plus Zusätze ("Apfel naturtrüb")
    const words = [t.w];
    let k = i + 1;
    if (JOINER.test(t.w) && w(k)) words.push(w(k++));
    while (!sep(k) && toks[k].t === 'word') {
      const x = w(k);
      if (JOINER.test(x) && w(k + 1) && !PACKAGING[w(k + 1)]) {
        words.push(x, w(k + 1));
        k += 2;
        continue;
      }
      if (!MODIFIER.test(x) || PACKAGING[x] || x === 'mit') break;
      words.push(x);
      k++;
    }
    const bounded = i === 0 || toks[i - 1].t === 'sep' ? boundedEnd(toks, k) : -1;
    if (bounded > k) {
      // Klar durch Satzzeichen oder Pause begrenzt: als EIN Name lesen ("Tea Fruit Pfirsich")
      while (k < bounded) words.push(w(k++));
    }
    const own: Attrs = {};
    const e = attrs(k, own, false);
    let name = words.join(' ');
    const nb = norm(brand);
    if (nb && name.startsWith(nb + ' ')) name = name.slice(nb.length + 1);
    push(name, e > k ? own : {});
    i = Math.max(e, k);
  }
  return { drafts, block, closed };
}

const FLAVOR = /^(orange|orangen|multivitamin|multi|kirsche|sauerkirsche|banane|maracuja|apfel|traube|trauben|birne|mango|pfirsich|ananas|erdbeere|himbeere|zitrone|limette|grapefruit|cranberry|johannisbeere|aprikose|tomate|karotte|möhre|granatapfel|rhabarber|holunder|waldmeister|pflaume|guave|kiwi|melone|wassermelone|heidelbeere|blaubeere|brombeere|beere|beeren|waldbeere|waldfrucht|rotefrüchte|acerola|litschi|kokos|ingwer|minze|gurke|gemüse)$/;

/**
 * Ende eines höchstens vier Wörter langen, durch Satzzeichen oder Pausen begrenzten Namens, sonst -1.
 * "Orange, Mango Maracuja, ..." -> Mango Maracuja ist EIN Artikel.
 * In einem Atemzug ohne Satzzeichen ("orange multivitamin kirsche") wird dagegen je Sorte getrennt.
 */
function boundedEnd(toks: Tok[], k: number): number {
  let j = k;
  while (toks[j]?.t === 'word') {
    const x = (toks[j] as { w: string }).w;
    if (PACKAGING[x] || GLUE.test(x)) return -1;
    j++;
  }
  const end = toks[j];
  if (j - k > 3 || (end && end.t !== 'sep' && end.t !== 'size')) return -1;
  let from = k;
  while (from > 0 && toks[from - 1].t === 'word') from--;
  const before = toks[from - 1];
  const comma = (t?: Tok) => t?.t === 'sep' && !t.hard;
  if (comma(before) || comma(end)) return j;
  const flavors = toks.slice(from, j).filter((t) => t.t === 'word' && FLAVOR.test(t.w)).length;
  return before && flavors <= 1 ? j : -1;
}

export const articleKey = (a: { brand: string; name: string; size?: number | null; unit?: string | null; packaging?: string }): string =>
  [norm(a.brand), norm(a.name), a.size ? `${a.size}${a.unit ?? ''}` : '', norm(a.packaging ?? '')].join('|');

export type DupState = 'new' | 'exists' | 'similar' | 'repeated';
/** Doppelte erkennen: gegen den Bestand und innerhalb der Vorschau. */
export function duplicateState(d: Draft, existing: Iterable<Article>, before: Draft[]): DupState {
  if (before.some((b) => articleKey(b) === articleKey(d))) return 'repeated';
  let similar = false;
  for (const a of existing) {
    if (norm(a.brand + ' ' + a.name) !== norm(d.brand + ' ' + d.name)) continue;
    const sameSize = !a.size || !d.size || (a.size === d.size && a.unit === d.unit);
    const samePack = !a.packaging || !d.packaging || norm(a.packaging) === norm(d.packaging);
    if (sameSize && samePack) return 'exists';
    similar = true;
  }
  return similar ? 'similar' : 'new';
}
