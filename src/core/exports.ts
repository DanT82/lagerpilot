/** Welche Tabellen exportiert werden können. */
import { MODE_LABEL, ROLLI_KINDS, type AppData, type Article, type Rolli, type StockCheck } from './types.ts';
import { activeRollis, checkDiff, checkTotal, snapshot } from './ops.ts';
import type { Sheet } from './xlsx.ts';

const day = (s: string | null) => (s ? new Date(s) : null);
const art = (d: AppData, id: string): Partial<Article> => d.articles[id] ?? { brand: '?', name: id };
const ACOLS: Sheet['columns'] = [{ title: 'Marke', width: 18 }, { title: 'Artikel', width: 28 }, { title: 'Füllmenge', type: 'num', width: 12 }, { title: 'Einheit', width: 9 }, { title: 'Warengruppe', width: 15 }];
const acells = (a: Partial<Article>) => [a.brand, a.name, a.size, a.unit, a.group];
const byName = (d: AppData) => (x: string, y: string) => `${art(d, x).brand} ${art(d, x).name}`.localeCompare(`${art(d, y).brand} ${art(d, y).name}`, 'de');

export const exports = {
  articles: (d: AppData): Sheet[] => [{
    name: 'Artikelstamm',
    columns: [{ title: 'Marke', width: 18 }, { title: 'Artikel', width: 28 }, { title: 'EAN', width: 17 }, { title: 'Hersteller' }, { title: 'Füllmenge', type: 'num', width: 12 }, { title: 'Einheit', width: 9 }, { title: 'Verpackung' }, { title: 'Verpackungseinheit', width: 20 }, { title: 'Stück pro VE', type: 'int', width: 13 }, { title: 'Warengruppe' }, { title: 'Sortimentsblock', width: 20 }, { title: 'Gang', width: 10 }, { title: 'Regalposition' }, { title: 'Regalreihenfolge', type: 'int' }, { title: 'Max. Regalmenge', type: 'int' }, { title: 'Weitere Bezeichnungen', width: 30 }, { title: 'Aktiv', width: 8 }, { title: 'Angelegt', type: 'date', width: 18 }, { title: 'Geändert', type: 'date', width: 18 }],
    rows: Object.values(d.articles).sort((a, b) => byName(d)(a.id, b.id)).map((a) => [a.brand, a.name, a.ean, a.manufacturer, a.size, a.unit, a.packaging, a.packType, a.unitsPerPack, a.group, a.block, a.aisle, a.shelfPos, a.shelfOrder, a.maxShelf, a.aliases.join('; '), a.active ? 'Ja' : 'Nein', day(a.createdAt), day(a.updatedAt)]),
  }],
  rolli: (d: AppData, r: Rolli): Sheet[] => [{
    name: `Rolli ${String(r.number).padStart(2, '0')}`,
    columns: [...ACOLS, { title: 'Stück', type: 'int', width: 10 }, { title: 'Aufgenommen am', type: 'date', width: 18 }, { title: 'Von', width: 12 }],
    rows: Object.entries(r.items).sort((a, b) => byName(d)(a[0], b[0])).map(([id, q]) => [...acells(art(d, id)), q, day(r.countedAt), r.countedBy]),
  }],
  stock: (d: AppData): Sheet[] => [{
    name: 'Lagerbestand',
    columns: [{ title: 'Rolli', type: 'int', width: 8 }, { title: 'Bezeichnung', width: 18 }, { title: 'Restantenart', width: 20 }, { title: 'Standort', width: 20 }, ...ACOLS, { title: 'Stück', type: 'int', width: 10 }, { title: 'Aufgenommen am', type: 'date', width: 18 }, { title: 'Von', width: 12 }],
    rows: activeRollis(d).flatMap((r) => Object.entries(r.items).sort((a, b) => byName(d)(a[0], b[0])).map(([id, q]) => [r.number, r.label, ROLLI_KINDS[r.kind], r.location, ...acells(art(d, id)), q, day(r.countedAt), r.countedBy])),
  }],
  summary: (d: AppData): Sheet[] => {
    const s = snapshot(d, '');
    return [{
      name: 'Artikel gesamt',
      columns: [...ACOLS, { title: 'Stück gesamt', type: 'int', width: 13 }, { title: 'Anzahl Rollis', type: 'int', width: 13 }, { title: 'Rollis', width: 20 }],
      rows: Object.entries(s.byArticle).sort((a, b) => byName(d)(a[0], b[0])).map(([id, q]) => {
        const on = activeRollis(d).filter((r) => r.items[id]);
        return [...acells(art(d, id)), q, on.length, on.map((r) => r.number).join(', ')];
      }),
    }];
  },
  checks: (d: AppData, only?: StockCheck, diffOnly = false): Sheet[] => [{
    name: diffOnly ? 'Abweichungen' : 'Bestandskontrollen',
    columns: [{ title: 'Kontrolle', width: 24 }, { title: 'Datum', type: 'date', width: 18 }, ...ACOLS, { title: 'EAN', width: 17 }, { title: 'Lager', type: 'int', width: 9 }, { title: 'Regal', type: 'int', width: 9 }, { title: 'Weitere Plätze', type: 'int', width: 14 }, { title: 'Gesamt', type: 'int', width: 9 }, { title: 'Systembestand', type: 'int', width: 14 }, { title: 'Abweichung', type: 'int', width: 12 }, { title: 'Status', width: 16 }],
    rows: (only ? [only] : Object.values(d.checks)).flatMap((c) => Object.values(c.lines).filter((l) => !diffOnly || (checkDiff(l) ?? 0) !== 0).sort((a, b) => byName(d)(a.articleId, b.articleId)).map((l) => {
      const a = art(d, l.articleId);
      return [c.title, day(c.startedAt), ...acells(a), a.ean, l.stock, l.shelf, l.extra, checkTotal(l), l.system, checkDiff(l), l.shelf === null ? 'Regal offen' : l.done ? 'Erledigt' : 'Gezählt'];
    })),
  }],
  history: (d: AppData): Sheet[] => [
    {
      name: 'Zähldurchgänge',
      columns: [{ title: 'Abgeschlossen am', type: 'date', width: 18 }, { title: 'Bereich', width: 16 }, { title: 'Belegte Rollis', type: 'int' }, { title: 'Artikel', type: 'int' }, { title: 'Stück', type: 'int' }],
      rows: Object.values(d.runs).filter((r) => r.snapshot && r.completedAt).sort((a, b) => a.completedAt!.localeCompare(b.completedAt!)).map((r) => [day(r.completedAt), r.scope || 'Alle Rollis', r.snapshot!.rollis, r.snapshot!.articles, r.snapshot!.units]),
    },
    {
      name: 'Aufnahmen',
      columns: [{ title: 'Zeitpunkt', type: 'date', width: 18 }, { title: 'Rolli', type: 'int', width: 8 }, { title: 'Art', width: 18 }, { title: 'Von', width: 12 }, { title: 'Stück danach', type: 'int', width: 13 }, { title: 'Artikel danach', type: 'int', width: 14 }, { title: 'Dauer (Sek.)', type: 'int', width: 12 }, { title: 'Gesprochener Text', width: 60 }],
      rows: d.recordings.map((r) => [day(r.createdAt), r.rolliNumber, MODE_LABEL[r.mode], r.by, Object.values(r.after).reduce((s, x) => s + x, 0), Object.keys(r.after).length, Math.round(r.durationSec), r.transcript.replace(/\n/g, ' ').slice(0, 30000)]),
    },
  ],
};
