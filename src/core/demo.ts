/** Beispieldaten für den Demomodus. Alle Mengen sind frei erfunden. */
import { emptyData, sum, type AppData, type Article, type RolliKind } from './types.ts';

type Row = [brand: string, name: string, size: number, pack: string, per: number | null, aliases?: string[]];
const J: Row[] = [
  ['Albi', 'Orange', 1, 'Tetrapak', 6], ['Albi', 'Multivitamin', 1, 'Tetrapak', 6, ['Albi Multi']],
  ['Albi', 'Kirsche', 1, 'Tetrapak', 6], ['Albi', 'Banane', 1, 'Tetrapak', 6], ['Albi', 'Maracuja', 1, 'Tetrapak', 6],
  ['Albi', 'Apfel naturtrüb', 1, 'Tetrapak', 6, ['Albi Trüb']], ['Albi', 'Apfel klar', 1, 'Tetrapak', 6],
  ['Albi', 'Traube rot', 1, 'Tetrapak', 6, ['Albi rote Traube']],
  ['Granini', 'Orange', 1, 'PET-Flasche', 6], ['Granini', 'Kirsche', 1, 'PET-Flasche', null], ['Granini', 'Multivitamin', 1, 'PET-Flasche', 6],
  ['Granini', 'Mango', 1, 'PET-Flasche', 6], ['Granini', 'Pfirsich', 1, 'PET-Flasche', 6],
  ['Hohes C', 'Orange', 1, 'PET-Flasche', 6], ['Hohes C', 'Multivitamin', 1, 'PET-Flasche', 6], ['Hohes C', 'Apfel', 1, 'PET-Flasche', 6],
  ['Hohes C', 'Orange mild', 1, 'PET-Flasche', 6],
  ['Valensina', 'Orange', 1, 'PET-Flasche', 6], ['Valensina', 'Multivitamin', 1, 'PET-Flasche', 6],
  ['Punica', 'Multivitamin', 1.25, 'PET-Flasche', 6], ['Punica', 'Tea & Fruit Pfirsich', 1.25, 'PET-Flasche', 6],
];
const S: Row[] = [
  ['Coca-Cola', 'Original', 1.5, 'PET-Flasche', 6, ['Coca-Cola', 'Cola']], ['Coca-Cola', 'Zero', 1.5, 'PET-Flasche', 6, ['Cola Zero']],
  ['Paulaner', 'Spezi', 0.5, 'Dose', 24, ['Spezi']], ['Paulaner', 'Spezi Zero', 0.5, 'Dose', 24, ['Spezi Zero']],
  ['7 Up', 'Zitrone', 1.5, 'PET-Flasche', 6, ['7 Up']], ['Krombacher', 'Pils', 0.5, 'Dose', 24],
];

export function demoData(now = new Date()): AppData {
  const d = emptyData();
  Object.assign(d.settings, { startRollis: 10, targetRollis: 4 });
  const ago = (days: number, h = 9, m = 42) => {
    const t = new Date(now);
    t.setDate(t.getDate() - days);
    t.setHours(h, m, 0, 0);
    return (t > now ? new Date(now.getTime() - 60000) : t).toISOString();
  };
  const add = (r: Row, i: number, group: string) => {
    const id = `demo-a-${r[0]}-${r[1]}`.toLowerCase().replace(/[^a-zäöüß0-9-]+/g, '-');
    const a: Article = {
      id, brand: r[0], name: r[1], size: r[2], unit: 'l', packaging: r[3], packType: r[3] === 'Dose' ? 'Tray' : 'Karton', unitsPerPack: r[4],
      group, block: `${r[0]} ${group}`, aisle: group === 'Saft' ? 'Gang 1' : 'Gang 3', shelfOrder: i + 1, aliases: r[5] ?? [], active: true,
      createdAt: ago(40), updatedAt: ago(40), version: 1,
    };
    d.articles[id] = a;
    return id;
  };
  const juice = J.map((r, i) => add(r, i, 'Saft'));
  const soft = S.map((r, i) => add(r, i + 100, r[0] === 'Krombacher' ? 'Bier' : 'Limonade'));
  const id = (s: string) => {
    const k = `demo-a-${s}`;
    if (!d.articles[k]) throw new Error('Demo-Artikel fehlt: ' + k);
    return k;
  };
  const rolli = (n: number, label: string, group: string, days: number | null, by: string, items: Record<string, number>, kind: RolliKind = 'regular') => {
    const rid = `demo-r-${n}`;
    const at = days === null ? null : ago(days, 9, 12 + n * 3);
    d.rollis[rid] = { id: rid, number: n, label, group, location: n < 5 ? 'Einweglager links' : 'Einweglager rechts', kind, notes: '', status: days === null ? 'open' : 'done', items, countedAt: at, countedBy: days === null ? null : by, updatedAt: at ?? ago(12), version: 1, deletedAt: null };
    if (at) d.recordings.push({ id: `demo-rec-${n}`, rolliId: rid, rolliNumber: n, mode: 'full', lines: items, after: items, transcript: 'Beispielaufnahme', durationSec: 60 + n * 17, createdAt: at, by });
  };
  rolli(1, 'Säfte', 'Saft', 1, 'Daniel', { [id('albi-orange')]: 9, [id('albi-multivitamin')]: 5, [id('albi-banane')]: 11, [id('granini-kirsche')]: 4, [id('hohes-c-orange')]: 8 });
  rolli(2, 'Säfte', 'Saft', 2, 'Philipp', { [id('albi-kirsche')]: 14, [id('albi-apfel-klar')]: 7, [id('valensina-orange')]: 12, [id('granini-orange')]: 6 });
  rolli(3, 'Limonaden', 'Limonade', 5, 'Daniel', { [soft[0]]: 18, [soft[1]]: 11, [soft[4]]: 9 });
  rolli(4, 'Säfte', 'Saft', 6, 'Philipp', { [id('hohes-c-multivitamin')]: 13, [id('punica-multivitamin')]: 10, [id('granini-kirsche')]: 14, [id('albi-orange')]: 3 });
  rolli(5, 'Aktion Dosen', 'Limonade', 9, 'Daniel', { [soft[2]]: 48, [soft[3]]: 31 }, 'promo');
  rolli(6, 'Bier', 'Bier', 11, 'Philipp', { [soft[5]]: 72 }, 'reserve');
  rolli(7, 'Säfte', 'Saft', 1, 'Daniel', { [id('albi-multivitamin')]: 12, [id('albi-traube-rot')]: 9, [id('hohes-c-apfel')]: 5 });
  rolli(8, 'Säfte', 'Saft', null, '', {});
  // Vier Wochen Saft-Zähldurchgänge
  const weeks: [number, number, Record<string, number>][] = [
    [27, 8, { 'albi-orange': 24, 'granini-kirsche': 18, 'albi-multivitamin': 30, 'albi-kirsche': 26, 'hohes-c-orange': 22, 'valensina-orange': 31, 'granini-orange': 17, 'punica-multivitamin': 21, 'albi-banane': 19 }],
    [20, 7, { 'albi-orange': 18, 'granini-kirsche': 18, 'albi-multivitamin': 24, 'albi-kirsche': 22, 'hohes-c-orange': 16, 'valensina-orange': 24, 'granini-orange': 12, 'punica-multivitamin': 18, 'albi-banane': 14 }],
    [13, 6, { 'albi-orange': 12, 'granini-kirsche': 16, 'albi-multivitamin': 21, 'albi-kirsche': 19, 'hohes-c-orange': 11, 'valensina-orange': 15, 'granini-orange': 9, 'punica-multivitamin': 14, 'albi-banane': 12 }],
    [6, 5, { 'granini-kirsche': 18, 'albi-multivitamin': 17, 'albi-kirsche': 14, 'hohes-c-orange': 8, 'valensina-orange': 12, 'granini-orange': 6, 'punica-multivitamin': 10, 'albi-banane': 11 }],
  ];
  weeks.forEach(([days, rollis, w], i) => {
    const byArticle = Object.fromEntries(Object.entries(w).map(([k, v]) => [id(k), v]));
    const units = sum(byArticle);
    d.runs[`demo-run-${i}`] = { id: `demo-run-${i}`, scope: 'Saft', startedAt: ago(days, 8, 0), startedBy: 'Daniel', completedAt: ago(days, 9, 10), snapshot: { rollis, units, articles: Object.keys(w).length, byArticle, byGroup: { Saft: units } } };
  });
  void juice;
  d.recordings.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return d;
}
