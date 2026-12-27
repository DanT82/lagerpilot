/** Deutsche Texte zerlegen: Normalisieren, Zahlwörter, Token. */

const ONES: Record<string, number> = {
  null: 0, ein: 1, eins: 1, eine: 1, einen: 1, einem: 1, einer: 1, zwei: 2, zwo: 2, drei: 3, vier: 4,
  fünf: 5, sechs: 6, sex: 6, sieben: 7, acht: 8, neun: 9, zehn: 10, elf: 11, zwölf: 12,
  sechzehn: 16, siebzehn: 17,
};
const TENS: Record<string, number> = {
  zwanzig: 20, dreißig: 30, dreissig: 30, vierzig: 40, fünfzig: 50, sechzig: 60, siebzig: 70, achtzig: 80, neunzig: 90,
};

/** "siebenundzwanzig" -> 27, "zweihundertfünf" -> 205, unbekannt -> null */
export function wordToNumber(input: string): number | null {
  const w = input.toLowerCase().replace(/fuenf/g, 'fünf').replace(/zwoelf/g, 'zwölf');
  if (/^\d+$/.test(w)) return parseInt(w, 10);
  if (/^\d{1,3}(\.\d{3})+$/.test(w)) return parseInt(w.replace(/\./g, ''), 10);
  if (w in ONES) return ONES[w];
  if (w in TENS) return TENS[w];
  const teen = w.match(/^(.+)zehn$/);
  if (teen && ONES[teen[1]] >= 3 && ONES[teen[1]] <= 9) return ONES[teen[1]] + 10;
  const mt = w.match(/^(.*?)tausend(?:und)?(.*)$/);
  if (mt) return combine(mt, 1000);
  const mh = w.match(/^(.*?)hundert(?:und)?(.*)$/);
  if (mh) return combine(mh, 100);
  const mu = w.match(/^(.+)und(.+)$/);
  if (mu && ONES[mu[1]] >= 1 && ONES[mu[1]] <= 9 && mu[2] in TENS) return ONES[mu[1]] + TENS[mu[2]];
  return null;
}
function combine(m: RegExpMatchArray, factor: number): number | null {
  const a = m[1] ? wordToNumber(m[1]) : 1;
  const b = m[2] ? wordToNumber(m[2]) : 0;
  return a === null || b === null ? null : a * factor + b;
}

/** Einheitliche Schreibweise für Vergleiche. */
export function norm(s: string): string {
  return s
    .toLowerCase()
    .replace(/[’'`´]/g, '')
    .replace(/[-–/+&_()"„“”]/g, ' ')
    .replace(/(\d)\.(\d)/g, '$1,$2')
    .replace(/[.!?;:]/g, ' ')
    .replace(/,(?!\d)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export type Tok =
  | { t: 'num'; v: number; raw: string }
  | { t: 'word'; w: string; raw: string }
  /** Füllmenge wie "1,5 l" – gehört zum Artikel, ist keine Stückzahl */
  | { t: 'size'; v: number; unit: 'l' | 'ml' | 'cl' | 'kg' | 'g'; raw: string }
  /** "Sechserpack": Packung mit ausdrücklich genannter Stückzahl */
  | { t: 'xpack'; v: number; raw: string }
  /** Satzzeichen oder Sprechpause */
  | { t: 'sep'; hard: boolean; raw: string };

const MEASURE: Record<string, 'l' | 'ml' | 'cl' | 'kg' | 'g'> = {
  liter: 'l', litern: 'l', l: 'l', ltr: 'l', milliliter: 'ml', ml: 'ml', zentiliter: 'cl', cl: 'cl',
  kilo: 'kg', kilogramm: 'kg', kg: 'kg', gramm: 'g', g: 'g',
};
const PACKISH = /^(einheit|einheiten|verpackung|verpackungen|verpackungseinheit|verpackungseinheiten|ve|set|bund|pack|packs|packung|packungen|träger|trägern|karton|kartons|kiste|kisten|kasten|kästen|tray|trays|gebinde|er)$/;

/** Zerlegt Text in Token. protectedPhrases: Artikelnamen mit Zahlen wie "7 up". */
export function tokenize(text: string, protectedPhrases: string[] = []): Tok[] {
  let s = ' ' + text.toLowerCase() + ' ';
  s = s
    .replace(/[’'`´"„“”()]/g, '')
    .replace(/(\d)\.(\d{3})(?!\d)/g, '$1$2')
    .replace(/(\d)[.,](\d)/g, '$1ˏ$2')
    .replace(/(\d)([a-zäöü])/g, '$1 $2')
    .replace(/[-–/+&_]/g, ' ')
    .replace(/[.!?;:\n]/g, ' ¦ ')
    .replace(/,/g, ' ‚ ')
    .replace(/\s+/g, ' ');
  const w = s.trim().split(' ').filter(Boolean);
  const phrases = protectedPhrases.map((p) => p.split(' ')).sort((a, b) => b.length - a.length);
  const out: Tok[] = [];
  let i = 0;
  const numAt = (k: number): number | null => {
    const x = w[k];
    if (x === undefined) return null;
    if (/^\d+ˏ\d+$/.test(x)) return parseFloat(x.replace('ˏ', '.'));
    return wordToNumber(x);
  };
  while (i < w.length) {
    const x = w[i];
    if (x === '¦' || x === '‚') {
      const last = out[out.length - 1];
      if (last?.t === 'sep') last.hard = last.hard || x === '¦';
      else out.push({ t: 'sep', hard: x === '¦', raw: '' });
      i++;
      continue;
    }
    const ph = phrases.find((p) => p.every((q, k) => w[i + k] === q || (numAt(i + k) !== null && numAt(i + k) === wordToNumber(q))));
    if (ph) {
      for (const q of ph) out.push({ t: 'word', w: q, raw: q });
      i += ph.length;
      continue;
    }
    // "Sechserpack", "sechser Karton", "6er Träger"
    const ser = x.match(/^(.+?)er(pack|packs|träger|karton|kartons|kiste|kasten|tray)?$/);
    const serNum = ser ? wordToNumber(ser[1]) : null;
    if (ser && serNum && serNum > 1 && (ser[2] || PACKISH.test(w[i + 1] ?? ''))) {
      const two = !ser[2];
      out.push({ t: 'xpack', v: serNum, raw: two ? `${x} ${w[i + 1]}` : x });
      i += two ? 2 : 1;
      continue;
    }
    if (/^\d+$/.test(x) && w[i + 1] === 'er' && PACKISH.test(w[i + 2] ?? '')) {
      out.push({ t: 'xpack', v: parseInt(x, 10), raw: `${x}er ${w[i + 2]}` });
      i += 3;
      continue;
    }
    let v: number | null = null;
    let n = 1;
    if (x === 'anderthalb' || x === 'eineinhalb') v = 1.5;
    else if (/^(halbe|halber|halben|halbes)$/.test(x)) v = 0.5;
    else if (x === 'dreiviertel') v = 0.75;
    else if (/^zweieinhalb$/.test(x)) v = 2.5;
    else v = numAt(i);
    if (v === 1 && /^(halbe|halber|halben|halbes)$/.test(w[i + 1] ?? '')) {
      v = 0.5;
      n = 2;
    }
    if (v !== null) {
      // "null komma drei drei"
      if (w[i + n] === 'komma' && numAt(i + n + 1) !== null && Number.isInteger(v)) {
        let k = i + n + 1;
        let d = '';
        while (d.length < 3) {
          const q = numAt(k);
          if (q === null || !Number.isInteger(q) || (d && q > 9)) break;
          // Nächste Ziffer nur schlucken, wenn die Dezimalzahl damit eine Füllmenge bleibt
          if (d && !(v === 0 && d.length < 2)) break;
          d += String(q);
          k++;
        }
        v = parseFloat(`${v}.${d}`);
        n = k - i;
      } else if (v >= 1 && v <= 9 && w[i + n] === 'und' && (w[i + n + 1] ?? '') in TENS) {
        v += TENS[w[i + n + 1]];
        n += 2;
      }
      const raw = w.slice(i, i + n).join(' ').replace(/ˏ/g, ',');
      const m = MEASURE[w[i + n] ?? ''];
      if (m) {
        out.push({ t: 'size', v, unit: m, raw: `${raw} ${w[i + n]}` });
        i += n + 1;
      } else {
        out.push({ t: 'num', v, raw });
        i += n;
      }
      continue;
    }
    out.push({ t: 'word', w: x, raw: x });
    i++;
  }
  return out;
}

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++)
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}

/** Ähnlichkeit zweier Wörter von 0 bis 1. */
export function similarity(q: string, a: string): number {
  if (q === a) return 1;
  if (/\d/.test(q) || /\d/.test(a)) return 0;
  const plain = (s: string) => s.replace(/ß/g, 'ss').replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ph/g, 'f').replace(/ck/g, 'k').replace(/(.)\1/g, '$1');
  const x = plain(q);
  const y = plain(a);
  if (x === y) return 0.98;
  if (x.length >= 4 && y.startsWith(x)) return 0.92;
  if (y.length >= 4 && x.startsWith(y) && x.length - y.length <= 2) return 0.92;
  const stem = x.replace(/(en|er|es|e|s)$/, '');
  if (stem.length >= 4 && y.length > x.length && y.endsWith(stem)) return 0.9;
  const r = 1 - levenshtein(x, y) / Math.max(x.length, y.length);
  return r >= 0.7 ? r * 0.95 : 0;
}

export const fmtNum = (n: number): string => n.toLocaleString('de-DE', { maximumFractionDigits: 2 });

/** Häufiger Hörfehler: "hohes Zeh", "hohe C" -> "Hohes C" */
export const fixHohesC = (s: string): string => s.replace(/\bhohe[sn]?[\s-]+(?:c|ce|zeh|zee|see|tse)\b/gi, 'Hohes C');
