/** Artikelstamm per Sprache: "Neuer Sortimentsblock Albi Säfte. Alle folgenden Artikel sind ..." */
import type { Article, Unit } from './types.ts';
import { fixHohesC, norm, similarity, tokenize, type Tok } from './text.ts';
import { BRAND_GROUP, KNOWN_BRANDS } from './brands.ts';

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

const MODIFIER = /^(naturtrüb|naturtrübe|naturtrüber|trüb|trübe|klar|klare|klarer|rot|rote|roter|weiß|weiss|weiße|mild|milde|milder|light|zero|zuckerfrei|zuckerreduziert|ohne|mit|zucker|fruchtfleisch|direktsaft|nektar|saft|schorle|sanft|still|medium|classic|classik|spritzig|natur|feinherb|alkoholfrei|bio|plus|extra|stark|dunkel|hell|gold|vitamin|vitamin[a-e]|vitamine|eisen|calcium|kalzium|magnesium|kohlensäure|koffein|koffeinfrei|sauer|süß|herb|fein|premium|original)$/;
/** Sorten, die für sich allein stehen und keine Frucht sind */
const HEAD = /^(pils|pilsener|radler|weizen|hefeweizen|weißbier|helles|export|kellerbier|landbier|malz|malzbier|vanille|cherry|original|cola|spezi|lemon|mix|classic|medium|naturell|zitronenlimonade|orangenlimonade|zero|light)$/;
const NUTRIENT = /^(eisen|calcium|kalzium|magnesium|vitamin|vitamin[a-e]|vitamine|zink)$/;
/** Teile, an denen zusammengeklebte Wörter der Handytastatur getrennt werden */
const FIRST = 'fruchtfleisch|direktsaft|naturtrüb|multivitamin|mild|klar|(?:orangen|apfel|kirsch|trauben|birnen|ananas|tomaten|mango|bananen|maracuja|karotten|zitronen|johannisbeer|pfirsich)(?:saft|nektar|schorle)';
const FRUIT = 'orange|multivitamin|kirsche|sauerkirsche|banane|maracuja|apfel|traube|birne|mango|pfirsich|ananas|erdbeere|himbeere|zitrone|limette|grapefruit|cranberry|johannisbeere|aprikose|tomate|karotte|granatapfel|rhabarber|holunder|eisen|kiba';
const GLUED_A = new RegExp(`(^|[^a-zäöüß])(${FIRST})(${FRUIT})(?=(?:${FRUIT})|n?(?![a-zäöüß]))`, 'gi');
const GLUED_B = new RegExp(`(^|[^a-zäöüß])(${FRUIT})(multivitamin)(?![a-zäöüß])`, 'gi');
/** "Fruchtfleischmultivitamin" -> zwei Wörter; echte Mischsorten wie "Apfelkirsche" bleiben zusammen */
const splitCompounds = (s: string): string =>
  s.replace(GLUED_A, '$1$2 $3').replace(GLUED_B, '$1$2 $3').replace(/\bkiva\b/gi, 'Kiba').replace(/\bvitamin[\s-]+([a-e])\b/gi, 'vitamin$1')
    .replace(/(^|[^a-zäöüß])(orange|traube|kirsche|banane|birne|zitrone|erdbeere|himbeere|tomate|karotte)n(?![a-zäöüß])/gi, '$1$2');
const SOLO = /^(original|classic|zero|light)$/;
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
  s.split(' ').map((w, i) => (i > 0 && /^(und|mit|ohne)$/.test(w) ? w : i > 0 && MODIFIER.test(w) && !/^(zero|light|gold|bio|saft|nektar|schorle|direktsaft|zucker|fruchtfleisch|vitamin|vitamine|eisen|calcium|kalzium|magnesium|kohlensäure|koffein|original|classic)$/.test(w) ? w : w.charAt(0).toUpperCase() + w.slice(1))).join(' ').replace(/\bVitamin([a-e])\b/i, (_, c: string) => `Vitamin ${c.toUpperCase()}`);

export function parseCatalog(text: string, ownBrands: string[] = [], start: { brand?: string; block?: string; group?: string } = {}): CatalogResult {
  // Eigene Marken zuerst: deren Schreibweise gilt
  const knownBrands = [...new Map([...KNOWN_BRANDS, ...ownBrands].map((b) => [norm(b), b])).values()];
  const brandWords = knownBrands.map((b) => ({ b, w: norm(b).split(' ') })).filter((x) => x.w[0]).sort((x, y) => y.w.length - x.w.length);
  text = splitCompounds(fixHohesC(text))
    // "PET Flasche, Sechser, milde Orange": alleinstehendes "Sechser" ist die Verpackungseinheit
    .replace(/(^|[^a-zäöüß0-9])((?:vier|sechs|acht|zehn|zwölf|achtzehn|zwanzig|vierundzwanzig|\d{1,2})er)(?![a-zäöüß]|[\s-]+(?:einheit|verpackung|pack|träger|karton|kiste|kasten|tray|gebinde|ve(?![a-zäöüß])|set|bund))/gi, '$1$2 Pack')
    .replace(/\bmilde(?=\s+[a-zäöü]*saft(?![a-zäöüß]))/gi, 'milder');
  const toks = tokenize(text.replace(/\bnächster artikel\b|\bneuer artikel\b/gi, '\n'), knownBrands.map(norm).filter((b) => /\d/.test(b) && b.includes(' ')));
  const drafts: Draft[] = [];
  let brand = start.brand ?? '';
  let block = start.block ?? '';
  let group = start.group ?? '';
  let shared: Attrs = {};
  let closed = false;
  let brandEnd = -1;
  let seq = 0;
  let i = 0;
  const w = (k: number) => {
    const t = toks[k];
    return t?.t === 'word' ? t.w : '';
  };
  const sep = (k: number) => k >= toks.length || toks[k].t === 'sep';
  /** Beginnt hier ein bekannter Markenname? Auch leicht verhört ("Valencina"). */
  const brandHere = (k: number): { b: string; n: number } | null => {
    for (const x of brandWords) if (x.w.every((q, j) => w(k + j) === q)) return { b: x.b, n: x.w.length };
    const x = w(k);
    if (x.length < 6 || FLAVOR.test(x) || HEAD.test(x) || MODIFIER.test(x)) return null;
    const near = brandWords.find((y) => y.w.length === 1 && y.w[0].length >= 6 && similarity(x, y.w[0]) >= 0.8);
    return near ? { b: near.b, n: 1 } : null;
  };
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
        if (/^(verpackungseinheit|einheit|ve)$/.test(t.w) && toks[k + 1]?.t === 'num') {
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
      packType: a.packType ?? (a.unitsPerPack ? 'Karton' : ''), unitsPerPack: a.unitsPerPack ?? null, block, group: group || BRAND_GROUP[brand] || '',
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
      const hb = brandHere(k);
      if (hb) {
        // Bekannte Marke: danach folgen höchstens noch Warengruppen ("Säfte"), alles weitere sind Artikel
        words.push(...norm(hb.b).split(' '));
        k += hb.n;
        while (CATEGORY.some(([re]) => re.test(w(k))) && !(w(k) === 'cola' && /^coca/.test(norm(hb.b)))) words.push(w(k++));
      } else while (!sep(k) && toks[k].t === 'word' && !/^(alle|ab|jeweils)$/.test(w(k))) words.push(w(k++));
      const rest = words.filter((x) => {
        const c = CATEGORY.find(([re]) => re.test(x));
        if (hb && norm(hb.b).split(' ').includes(x)) return true;
        // "Coca Cola" ist eine Marke, keine Warengruppe
        if (c && words.length > 1 && !(x === 'cola' && words[0] === 'coca')) {
          group = c[1];
          return false;
        }
        return true;
      });
      brand = hb ? hb.b : displayBrand(rest.join(' '));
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
    // "Hohes C Säfte, ein Liter ...": Warengruppe hinter der Marke
    if (brandEnd === i && i > 0) {
      const c = CATEGORY.find(([re]) => re.test(w(i)));
      if (c && /^(saft|(frucht|direkt)?säfte|nektare|limonaden|limos|softdrinks|biere|schorlen|eistees|energydrinks|energys)$/.test(w(i))) {
        group = c[1];
        if (block === brand) block = `${brand} ${title(w(i))}`;
        i++;
        brandEnd = i;
        continue;
      }
    }
    if (t.t !== 'word' || PACKAGING[t.w]) {
      const a: Attrs = {};
      const e = attrs(i, a, true);
      if (e > i) {
        // Nachgestellte Eigenschaft direkt hinter einem Artikel gilt nur für diesen
        shared = { ...shared, ...a };
        i = e;
      } else i++;
      continue;
    }
    if (/^(und|dann|äh|ähm|also|noch|jetzt|komma|punkt|danach|nächster|weiter|im|in|größe|sorte|sorten|folgende|folgenden|gibt|es|als|den)$/.test(t.w)) {
      i++;
      continue;
    }
    // "Hohes C Orange": Marke steht direkt vor der Sorte und gilt auch für die folgenden Sorten
    const bh = brandHere(i);
    if (bh) {
      if (brand !== bh.b) {
        // Neue Marke mit eigener Größe: Angaben der vorigen Marke gelten nicht mehr
        if (brand && attrs(i + bh.n, {}, true) > i + bh.n) shared = {};
        if (brand) group = '';
        brand = bh.b;
        if (!norm(block).startsWith(norm(brand))) block = brand;
      }
      i += bh.n;
      brandEnd = i;
      continue;
    }
    // Nach einer Sprechpause: "Orange ... mit Fruchtfleisch" gehört zur Sorte davor
    const before = drafts[drafts.length - 1];
    if (JOINER.test(t.w) && w(i + 1) && !PACKAGING[w(i + 1)] && before && before.brand === brand && brandEnd !== i) {
      before.name += ` ${t.w} ${title(w(i + 1))}`;
      i += 2;
      continue;
    }
    // Unbekannte Wörter direkt vor einer Sorte gehören dazu ("Rabenhof Orange", "milde Orange")
    let pre = 0;
    while (pre < 4 && w(i + pre) && !FLAVOR.test(w(i + pre)) && !HEAD.test(w(i + pre)) && !NUTRIENT.test(w(i + pre)) && !JOINER.test(w(i + pre)) && !(pre && brandHere(i + pre))) pre++;
    if (pre && pre < 4 && FLAVOR.test(w(i + pre))) {
      const lead = Array.from({ length: pre }, (_, j) => w(i + j));
      if (!brand && !lead.every((x) => MODIFIER.test(x))) {
        const cut = lead.findIndex((x) => MODIFIER.test(x));
        const own = cut > 0 ? lead.slice(0, cut) : lead;
        brand = displayBrand(own.join(' '));
        block ||= brand;
        i += own.length;
        continue;
      }
    } else pre = 0;
    // Artikelname: Hauptwort plus Zusätze ("Apfel naturtrüb")
    const words = Array.from({ length: pre + 1 }, (_, j) => w(i + j));
    let k = i + pre + 1;
    if (!pre && JOINER.test(t.w) && w(k)) words.push(w(k++));
    while (!sep(k) && toks[k].t === 'word') {
      const x = w(k);
      if (JOINER.test(x) && w(k + 1) && !PACKAGING[w(k + 1)]) {
        words.push(x, w(k + 1));
        k += 2;
        continue;
      }
      if (!MODIFIER.test(x) || PACKAGING[x] || x === 'mit') break;
      // "Orange Eisen" sind zwei Sorten, "Orange plus Eisen" ist eine
      if (NUTRIENT.test(x) && !/^(plus|extra|und)$/.test(words[words.length - 1]) && !NUTRIENT.test(words[words.length - 1])) break;
      // "plus Eisen plus Calcium" sind zwei Sorten, "Orange plus Eisen" eine
      if (x === 'plus' && words[0] === 'plus' && words.length > 1) break;
      // "Original Zero Light" sind drei Sorten, "Cherry Zero" ist eine
      if (SOLO.test(x) && words.length === 1 && SOLO.test(words[0])) break;
      // "Apfel klar rote Traube": gebeugtes Wort gehört zur nächsten Sorte
      if (/^(rote|roter|weiße|weißer|milde|milder|klare|klarer|trübe|trüber|naturtrübe|naturtrüber)$/.test(x) && FLAVOR.test(w(k + 1))) break;
      words.push(x);
      k++;
    }
    const bounded = i === 0 || toks[i - 1].t === 'sep' || brandEnd === i ? boundedEnd(toks, k, brandWords.map((x) => x.w)) : -1;
    if (bounded > k) {
      // Klar durch Satzzeichen oder Pause begrenzt: als EIN Name lesen ("Tea Fruit Pfirsich")
      while (k < bounded) words.push(w(k++));
    }
    const own: Attrs = {};
    const e = attrs(k, own, false);
    let name = words.join(' ');
    const nb = norm(brand);
    if (nb && name.startsWith(nb + ' ')) name = name.slice(nb.length + 1);
    // "Musterhof 1 Liter Orange": unbekannter Name vor der Größe ist die Marke
    if (!brand && e > k && !words.some((x) => FLAVOR.test(x) || HEAD.test(x) || MODIFIER.test(x)) && w(e)) {
      brand = displayBrand(name);
      block ||= brand;
      shared = { ...shared, ...own };
      i = e;
      continue;
    }
    // "1 Liter Orange Apfel 0,5 Liter Orange Apfel": Größe gilt für die folgenden Sorten, wenn sie von vorn beginnen
    if (own.size && shared.size && own.size !== shared.size && w(e) && drafts.some((x) => x.brand === brand && norm(x.name).split(' ')[0] === w(e))) {
      push(name, {});
      shared = { ...shared, ...own };
      i = e;
      continue;
    }
    push(name, e > k ? own : {});
    i = Math.max(e, k);
  }
  return { drafts, block, closed };
}

const FLAVOR = /^((?:orangen|apfel|kirsch|trauben|birnen|ananas|tomaten|multivitamin|mango|bananen|maracuja|karotten|zitronen|johannisbeer|sauerkirsch|pfirsich)(?:saft|nektar|schorle)|kiba|früchte|orange|orangen|multivitamin|multi|kirsche|sauerkirsche|banane|maracuja|apfel|traube|trauben|birne|mango|pfirsich|ananas|erdbeere|himbeere|zitrone|limette|grapefruit|cranberry|johannisbeere|aprikose|tomate|karotte|möhre|granatapfel|rhabarber|holunder|waldmeister|pflaume|guave|kiwi|melone|wassermelone|heidelbeere|blaubeere|brombeere|beere|beeren|waldbeere|waldfrucht|rotefrüchte|acerola|litschi|kokos|ingwer|minze|gurke|gemüse)$/;

/**
 * Ende eines höchstens vier Wörter langen, durch Satzzeichen oder Pausen begrenzten Namens, sonst -1.
 * "Orange, Mango Maracuja, ..." -> Mango Maracuja ist EIN Artikel.
 * In einem Atemzug ohne Satzzeichen ("orange multivitamin kirsche") wird dagegen je Sorte getrennt.
 */
function boundedEnd(toks: Tok[], k: number, brands: string[][]): number {
  let j = k;
  while (toks[j]?.t === 'word') {
    const x = (toks[j] as { w: string }).w;
    if (PACKAGING[x] || GLUE.test(x)) return -1;
    // Beginnt eine weitere Marke, ist es kein einzelner Name
    if (brands.some((b) => b.every((q, n) => (toks[j + n] as { w?: string })?.w === q))) return -1;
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
