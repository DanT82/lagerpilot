import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoData } from '../src/core/demo.ts';
import { buildIndex } from '../src/core/matcher.ts';
import { duplicateState, parseCatalog } from '../src/core/catalog.ts';
import { answer } from '../src/core/query.ts';

const d = demoData();
const ix = buildIndex(Object.values(d.articles), d.settings);
const NAMES = ['Orange', 'Multivitamin', 'Kirsche', 'Banane', 'Maracuja', 'Apfel naturtrüb', 'Apfel klar', 'Traube rot'];

test('Artikelstamm: Beispiel aus Abschnitt 7', () => {
  const r = parseCatalog('Neuer Sortimentsblock Albi Säfte. Alle folgenden Artikel sind ein Liter im Tetrapak mit sechs Stück pro Karton. Orange, Multivitamin, Kirsche, Banane, Maracuja, Apfel naturtrüb, Apfel klar, Traube rot. Aufnahme beenden.');
  assert.deepEqual(r.drafts.map((x) => x.name), NAMES);
  for (const x of r.drafts) assert.deepEqual([x.brand, x.size, x.unit, x.packaging, x.unitsPerPack, x.block, x.group], ['Albi', 1, 'l', 'Tetrapak', 6, 'Albi Säfte', 'Saft']);
  assert.ok(r.closed);
});
test('Artikelstamm ohne Satzzeichen', () => {
  const r = parseCatalog('neuer sortimentsblock albi säfte alle folgenden artikel sind 1 liter im tetrapak mit 6 stück pro karton orange multivitamin kirsche banane maracuja apfel naturtrüb apfel klar traube rot aufnahme beenden');
  assert.deepEqual(r.drafts.map((x) => x.name), NAMES);
  assert.deepEqual([r.drafts[0].brand, r.drafts[7].unitsPerPack], ['Albi', 6]);
});
test('Artikelstamm: Pausen als Zeilen, Abweichung bei einem Artikel, Markenwechsel', () => {
  const r = parseCatalog('Neuer Block Granini Säfte\nalle Artikel sind ein Liter PET Flasche sechs im Karton\nOrange\nKirsche\nMango 0,33 Liter Dose\nPfirsich\nMarke Hohes C\nalle folgenden Artikel eins komma fünf Liter\nOrange mild\nTea Fruit Pfirsich');
  assert.deepEqual(r.drafts.map((x) => [x.brand, x.name, x.size, x.packaging, x.unitsPerPack]), [
    ['Granini', 'Orange', 1, 'PET-Flasche', 6], ['Granini', 'Kirsche', 1, 'PET-Flasche', 6], ['Granini', 'Mango', 0.33, 'Dose', 6], ['Granini', 'Pfirsich', 1, 'PET-Flasche', 6],
    ['Hohes C', 'Orange mild', 1.5, '', null], ['Hohes C', 'Tea Fruit Pfirsich', 1.5, '', null],
  ]);
});
test('Artikelstamm: mehrere Sorten in einem Atemzug, Mischsorte mit Komma', () => {
  const n = (t: string) => parseCatalog(t, [], { brand: 'Albi' }).drafts.map((x) => x.name);
  assert.deepEqual(n('banane\norange multivitamin kirsche\napfel klar'), ['Banane', 'Orange', 'Multivitamin', 'Kirsche', 'Apfel klar']);
  assert.deepEqual(n('Banane, Mango Maracuja, Orange ohne Zucker, Apfel'), ['Banane', 'Mango Maracuja', 'Orange ohne Zucker', 'Apfel']);
});
test('Doppelte Artikel werden erkannt', () => {
  const r = parseCatalog('Neuer Block Albi Säfte. Alle Artikel sind ein Liter im Tetrapak mit sechs Stück pro Karton. Orange, Birne, Birne.');
  const s = r.drafts.map((x, i) => duplicateState(x, Object.values(d.articles), r.drafts.slice(0, i)));
  assert.deepEqual(s, ['exists', 'new', 'repeated']);
  const k = parseCatalog('Neuer Block Albi Säfte. Alle Artikel sind 0,2 Liter im Tetrapak. Orange.').drafts[0];
  assert.equal(duplicateState(k, Object.values(d.articles), []), 'similar');
});

const q = (s: string) => answer(s, d, ix);
test('4 + Suche: 17 Packungen auf Rolli 1 und 7', () => {
  const r = q('Haben wir noch Albi Multivitamin im Lager?');
  assert.equal(r.text, 'Bei der letzten Aufnahme wurden insgesamt 17 Packungen Albi Multivitamin erfasst. Fünf auf Rolli 1 und zwölf auf Rolli 7.');
  assert.equal(r.hits[0].total, 17);
});
test('Weitere Suchfragen aus Abschnitt 16', () => {
  assert.match(q('Wo steht Albi Orange?').text, /insgesamt 12 Packungen Albi Orange/);
  assert.equal(q('Was befindet sich auf Rolli vier?').hits.length, 4);
  assert.match(q('Haben wir noch sechs Packungen Granini Kirsche?').text, /^Laut letzter Aufnahme ja\..* 18 Packungen/);
  assert.match(q('Haben wir noch fünfzig Granini Kirsche?').text, /nicht genug/);
  assert.deepEqual(q('Welche Rollis enthalten Albi?').rollis.map((r) => r.number), [1, 2, 4, 7]);
  assert.ok(q('Welche Artikel befinden sich auf mehreren Rollis?').hits.length >= 3);
  assert.deepEqual(q('Welche Rollis wurden länger als sieben Tage nicht kontrolliert?').rollis.map((r) => r.number), [5, 6, 8]);
  const saft = Object.values(d.rollis).flatMap((r) => Object.entries(r.items)).filter(([id]) => d.articles[id].group === 'Saft').reduce((s, [, n]) => s + n, 0);
  assert.match(q('Wie viele Packungen Saft befinden sich insgesamt im Lager?').text, new RegExp(`insgesamt ${saft} Packungen Saft`));
  assert.equal(q('Haben wir noch Albi Maracuja?').text, 'Auf den bisher erfassten Rollis ist kein Bestand dieses Artikels hinterlegt.');
  assert.match(q('Wo steht Bionade?').text, /finde ich im Artikelstamm nicht/);
  assert.match(q('Wo steht Albi Apfel?').text, /^Meinst du/);
  assert.match(q('wo ist cola zero').text, /11 Packungen/);
});
