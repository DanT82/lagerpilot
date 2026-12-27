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

const names = (t: string) => parseCatalog(t).drafts.map((x) => `${x.brand}|${x.name}`);
const cat = (t: string, m: string[]) => test('Einsprechen: ' + t.replace(/\n/g, ' / '), () => assert.deepEqual(names(t), m));
cat('Hohes C Orange', ['Hohes C|Orange']);
cat('hohes c orange hohes c multivitamin hohes c apfel', ['Hohes C|Orange', 'Hohes C|Multivitamin', 'Hohes C|Apfel']);
cat('Hohes C Orange, Hohes C Orange mild, Granini Kirsche.', ['Hohes C|Orange', 'Hohes C|Orange mild', 'Granini|Kirsche']);
cat('Hohes C Orange, Multivitamin, Apfel', ['Hohes C|Orange', 'Hohes C|Multivitamin', 'Hohes C|Apfel']);
cat('Hohes C\nOrange\nhohe C milde Orange', ['Hohes C|Orange', 'Hohes C|Milde Orange']);
cat('hohes zeh orange', ['Hohes C|Orange']);
cat('Hohes C Orange 1 Liter PET Flasche, Hohes C Multivitamin 1 Liter', ['Hohes C|Orange', 'Hohes C|Multivitamin']);
cat('neuer sortimentsblock hohes c orange multivitamin apfel', ['Hohes C|Orange', 'Hohes C|Multivitamin', 'Hohes C|Apfel']);
cat('Valencina Orange, Punica Tea und Fruit Pfirsich', ['Valensina|Orange', 'Punica|Tea und Fruit Pfirsich']);
cat('Musterhof Orange, Musterhof Apfel naturtrüb', ['Musterhof|Orange', 'Musterhof|Apfel naturtrüb']);
cat('musterhof apfel klar rote traube birne', ['Musterhof|Apfel klar', 'Musterhof|Rote Traube', 'Musterhof|Birne']);
cat('Krombacher Pils, Krombacher Radler alkoholfrei, Veltins Pilsener', ['Krombacher|Pils', 'Krombacher|Radler alkoholfrei', 'Veltins|Pilsener']);
cat('coca cola zero coca cola light coca cola original', ['Coca-Cola|Zero', 'Coca-Cola|Light', 'Coca-Cola|Original']);
cat('Coca-Cola Zero 1,5 Liter, Fanta Orange 1,5 Liter, Sprite Zero 1,5 Liter', ['Coca-Cola|Zero', 'Fanta|Orange', 'Sprite|Zero']);
cat('Neuer Sortimentsblock Coca-Cola. Original, Zero, Vanille, Cherry Zero.', ['Coca-Cola|Original', 'Coca-Cola|Zero', 'Coca-Cola|Vanille', 'Coca-Cola|Cherry Zero']);

const full = (t: string, m: string[]) => test('Marke, Größe, Sorten: ' + t, () => assert.deepEqual(parseCatalog(t).drafts.map((x) => [x.brand, x.name, x.size ?? '-', x.packaging || '-', x.unitsPerPack ?? '-'].join('|')), m));
full('Hohes C 1 Liter Orange Multivitamin Apfel', ['Hohes C|Orange|1|-|-', 'Hohes C|Multivitamin|1|-|-', 'Hohes C|Apfel|1|-|-']);
full('Hohes C, ein Liter, PET Flasche, sechs im Karton, Orange, Orange mild, Multivitamin', ['Hohes C|Orange|1|PET-Flasche|6', 'Hohes C|Orange mild|1|PET-Flasche|6', 'Hohes C|Multivitamin|1|PET-Flasche|6']);
full('hohes c pet flasche 1 liter 6er karton orange apfel', ['Hohes C|Orange|1|PET-Flasche|6', 'Hohes C|Apfel|1|PET-Flasche|6']);
full('Hohes C Säfte 1 Liter Orange Apfel', ['Hohes C|Orange|1|-|-', 'Hohes C|Apfel|1|-|-']);
full('hohes c 1 liter pet 6 im karton orange multivitamin granini 0,7 liter kirsche mango', ['Hohes C|Orange|1|PET-Flasche|6', 'Hohes C|Multivitamin|1|PET-Flasche|6', 'Granini|Kirsche|0.7|-|-', 'Granini|Mango|0.7|-|-']);
full('coca cola 1,5 liter original zero light vanille cherry zero', ['Coca-Cola|Original|1.5|-|-', 'Coca-Cola|Zero|1.5|-|-', 'Coca-Cola|Light|1.5|-|-', 'Coca-Cola|Vanille|1.5|-|-', 'Coca-Cola|Cherry Zero|1.5|-|-']);
full('Musterhof ein Liter Orange Apfel', ['Musterhof|Orange|1|-|-', 'Musterhof|Apfel|1|-|-']);
full('hohes c 1 liter orange apfel 0,5 liter orange apfel', ['Hohes C|Orange|1|-|-', 'Hohes C|Apfel|1|-|-', 'Hohes C|Orange|0.5|-|-', 'Hohes C|Apfel|0.5|-|-']);
full('Hohes C 1 Liter Orange 0,2 Liter Multivitamin', ['Hohes C|Orange|0.2|-|-', 'Hohes C|Multivitamin|1|-|-']);
full('Marke Hohes C Größe 1 Liter Sorten Orange Multivitamin', ['Hohes C|Orange|1|-|-', 'Hohes C|Multivitamin|1|-|-']);

// Echte Aufnahme vom iPhone am 27.12.
const H = ['Hohes C|Milde Orange', 'Hohes C|Orange mit Fruchtfleisch', 'Hohes C|Orange ohne Fruchtfleisch', 'Hohes C|Multivitamin', 'Hohes C|Eisen', 'Hohes C|Milder Apfelsaft', 'Hohes C|Kirsche', 'Hohes C|Kiba'];
cat('Hohes C 1 Liter Flasche milde Orange Orangen mit Fruchtfleisch Orange ohne Fruchtfleischmultivitamin Eisen milder Apfelsaftkirsche Kiva', H);
cat('Hohes C 1 Liter Flasche milde Orange Orangen\nmit Fruchtfleisch\nOrange ohne Fruchtfleischmultivitamin\nEisen milder Apfelsaftkirsche\nKiva', H);
cat('Hohes C Orange mit Fruchtfleisch Eisen milder Apfelsaft', ['Hohes C|Orange mit Fruchtfleisch', 'Hohes C|Eisen', 'Hohes C|Milder Apfelsaft']);
cat('Hohes C Multivitamin plus Eisen, Orange plus Calcium, Apfelkirsche, Sauerkirsche', ['Hohes C|Multivitamin plus Eisen', 'Hohes C|Orange plus Calcium', 'Hohes C|Apfelkirsche', 'Hohes C|Sauerkirsche']);
cat('Albi Orangemultivitamin Apfelschorle Trauben', ['Albi|Orange', 'Albi|Multivitamin', 'Albi|Apfelschorle', 'Albi|Traube']);
cat('Hohes C plus Eisen plus Vitamin C plus Calcium Orange', ['Hohes C|Plus Eisen', 'Hohes C|Plus Vitamin C', 'Hohes C|Plus Calcium', 'Hohes C|Orange']);
cat('Hohes C milde Orange rote Früchte Apfel', ['Hohes C|Milde Orange', 'Hohes C|Rote Früchte', 'Hohes C|Apfel']);

// Zweite echte Aufnahme (Deepgram) am 27.12.
full('Hohes C, ein Liter, PET-Flasche, Sechser Einheit, milde Orange, Multivitamin, milde Apfelsaft', ['Hohes C|Milde Orange|1|PET-Flasche|6', 'Hohes C|Multivitamin|1|PET-Flasche|6', 'Hohes C|Milder Apfelsaft|1|PET-Flasche|6']);
full('Hohes C 1 Liter PET Flasche Sechser milde Orange Eisen', ['Hohes C|Milde Orange|1|PET-Flasche|6', 'Hohes C|Eisen|1|PET-Flasche|6']);
full('Hohes C 1 Liter Einheit sechs Orange Kiba', ['Hohes C|Orange|1|-|6', 'Hohes C|Kiba|1|-|6']);
full('Krombacher 0,5 Liter Dose 24er Pils Radler', ['Krombacher|Pils|0.5|Dose|24', 'Krombacher|Radler|0.5|Dose|24']);
test('Warengruppe aus der Marke, wechselt mit der Marke', () => assert.deepEqual(parseCatalog('Hohes C Orange Krombacher Pils').drafts.map((x) => x.group), ['Saft', 'Bier']));
