import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoData } from '../src/core/demo.ts';
import { articleLabel, buildIndex } from '../src/core/matcher.ts';
import { parseAnswer, parseDictation, question } from '../src/core/dictation.ts';
import { tokenize, wordToNumber } from '../src/core/text.ts';

const d = demoData();
const ix = buildIndex(Object.values(d.articles), d.settings);
const run = (t: string) => {
  const r = parseDictation(t, ix);
  const lines = Object.fromEntries(r.lines.map((l) => [articleLabel(d.articles[l.articleId]), l.qty]));
  return { ...r, map: lines };
};
const eq = (t: string, m: Record<string, number>, open = 0) =>
  test(t, () => {
    const r = run(t);
    assert.deepEqual({ map: r.map, open: r.open.length }, { map: m, open }, JSON.stringify(r.open));
  });

test('Zahlwörter', () => {
  const c: [string, number][] = [['zwölf', 12], ['siebenundzwanzig', 27], ['hundertfünf', 105], ['zweihundertvierundvierzig', 244], ['dreizehn', 13], ['siebzehn', 17], ['zwo', 2], ['tausendzweihundert', 1200], ['1.200', 1200], ['fünfzig', 50]];
  for (const [w, n] of c) assert.equal(wordToNumber(w), n, w);
  for (const w of ['orange', 'hundert wasser', 'und', 'unden', 'einer kiste', 'wunder']) assert.equal(wordToNumber(w), null, w);
  assert.deepEqual(tokenize('null komma drei drei Liter').map((t) => ('v' in t ? t.v : t)), [0.33]);
  assert.deepEqual(tokenize('eins komma fünf Liter').map((t) => ('v' in t ? t.v : t)), [1.5]);
});

test('Beispiel aus dem Auftrag, Abschnitt 9', () => {
  const r = run('Rolli Nummer eins. Sieben Albi Orange, zwölf Albi Multivitamin, fünf Albi Banane, drei Granini Kirsche, zwei Kartons Albi Apfel klar, sechs Hohes C Orange. Albi Orange kommen noch drei dazu. Rolli abgeschlossen.');
  assert.deepEqual(r.map, { 'Albi Orange': 10, 'Albi Multivitamin': 12, 'Albi Banane': 5, 'Granini Kirsche': 3, 'Albi Apfel klar': 12, 'Hohes C Orange': 6 });
  assert.equal(r.lines.reduce((s, l) => s + l.qty, 0), 48);
  assert.deepEqual([r.rolli, r.closed, r.open.length], [1, true, 0]);
});
test('Dasselbe ohne jedes Satzzeichen (so liefert es das Handy)', () => {
  const r = run('rolli nummer 1 7 albi orange 12 albi multivitamin 5 albi banane 3 granini kirsche 2 kartons albi apfel klar 6 hohes c orange albi orange kommen noch 3 dazu rolli abgeschlossen');
  assert.deepEqual(r.map, { 'Albi Orange': 10, 'Albi Multivitamin': 12, 'Albi Banane': 5, 'Granini Kirsche': 3, 'Albi Apfel klar': 12, 'Hohes C Orange': 6 });
});
eq('Albi Orange sieben, Albi Multi zwölf, Granini Kirsche drei', { 'Albi Orange': 7, 'Albi Multivitamin': 12, 'Granini Kirsche': 3 });
eq('albi orange sieben albi multi zwölf granini kirsche drei', { 'Albi Orange': 7, 'Albi Multivitamin': 12, 'Granini Kirsche': 3 });
eq('sieben albi orange, albi banane fünf stück, drei granini kirsche', { 'Albi Orange': 7, 'Albi Banane': 5, 'Granini Kirsche': 3 });
eq('sieben albi orange zwölf albi banane albi orange noch drei dazu fünf granini kirsche', { 'Albi Orange': 10, 'Albi Banane': 12, 'Granini Kirsche': 5 });
eq('zehn Albi Orange. Korrektur Albi Orange sechs', { 'Albi Orange': 6 });
eq('zehn Albi Orange fünf Albi Banane Korrektur Albi Orange zwölf', { 'Albi Orange': 12, 'Albi Banane': 5 });
eq('sieben, nein, acht Albi Orange', { 'Albi Orange': 8 });
eq('sieben Albi Orange, nein, acht', { 'Albi Orange': 8 });
eq('sieben Albi Orange, nein, Albi Banane, drei Granini Kirsche', { 'Albi Banane': 7, 'Granini Kirsche': 3 });
eq('fünf Granini Kirsche, sieben Albi Orange, nein acht Albi Banane', { 'Granini Kirsche': 5, 'Albi Banane': 8 });
eq('sieben Albi Orange, fünf Albi Banane, letzten Artikel löschen', { 'Albi Orange': 7 });
eq('ähm also dann haben wir noch sieben Alwi Orange und äh fünf Albio Banane', { 'Albi Orange': 7, 'Albi Banane': 5 });
eq('sechs Kronbacher Pils', { 'Krombacher Pils': 6 });
eq('vier Cola Zero drei Spezi Zero zwei Spezi fünf Cola', { 'Coca-Cola Zero': 4, 'Paulaner Spezi Zero': 3, 'Paulaner Spezi': 2, 'Coca-Cola Original': 5 });
eq('drei 7 Up', { '7 Up Zitrone': 3 });
eq('drei Sieben Up', { '7 Up Zitrone': 3 });
eq('zwei Kartons und drei Stück Albi Orange', { 'Albi Orange': 15 });
eq('Albi Orange zwei Kartons plus drei', { 'Albi Orange': 15 });
eq('zwei Sechserpack Granini Kirsche', { 'Granini Kirsche': 12 });
eq('zwei Kartons mit jeweils sechs Stück Granini Kirsche', { 'Granini Kirsche': 12 });
eq('anderthalb Kartons Albi Orange', { 'Albi Orange': 9 });
eq('acht Albi Trüb, vier Albi rote Traube', { 'Albi Apfel naturtrüb': 8, 'Albi Traube rot': 4 });
eq('zwei Karton Albi Apfel natur trüb', { 'Albi Apfel naturtrüb': 12 });
eq('sieben Albi, Orange, drei Hohes-C Orange', { 'Albi Orange': 7, 'Hohes C Orange': 3 });
eq('siebenundzwanzig Hohes C Multivitamin', { 'Hohes C Multivitamin': 27 });
eq('fünf Coca-Cola 1,5 Liter', { 'Coca-Cola Original': 5 });
eq('fünf Albi Orange 0,33 Liter', {}, 1);
eq('sieben Albi Orange. Pause. Hallo Philipp, drei Albi Banane kannst du liegen lassen. Weiter. zwei Albi Kirsche', { 'Albi Orange': 7, 'Albi Kirsche': 2 });
eq('sieben Albi Orange. drei Albi Zitrone. zwei Albi Kirsche', { 'Albi Orange': 7, 'Albi Kirsche': 2 }, 1);
eq('sieben Albi Orange\nzwölf\nAlbi Multivitamin\nfünf Albi\nBanane', { 'Albi Orange': 7, 'Albi Multivitamin': 12, 'Albi Banane': 5 });
eq('Sieben Orange', {}, 1);
eq('Albi Orange', {}, 1);
eq('drei Bionade Holunder', {}, 1);

test('6: unbekannte Verpackungseinheit führt zu Rückfrage', () => {
  const r = run('zwei Kartons Granini Kirsche');
  assert.equal(r.open[0].problem, 'packsize');
  assert.equal(question(r.open[0], ix), 'Wie viele Stück sind in einem Karton Granini Kirsche?');
  assert.deepEqual(parseAnswer('sechs Stück', r.open[0], ix), { number: 6 });
});
test('7: mehrdeutige Sorte wird markiert, Antwort per Sprache', () => {
  const r = run('Albi Apfel acht Stück');
  const o = r.open[0];
  assert.deepEqual([o.problem, o.qty, o.candidates.length, o.raw], ['ambiguous', 8, 2, 'albi apfel acht stück']);
  assert.match(question(o, ix), /^Meinst du Albi Apfel (klar|naturtrüb) oder Albi Apfel (klar|naturtrüb)\?$/);
  const naturtrueb = o.candidates.find((c) => d.articles[c].name === 'Apfel naturtrüb');
  for (const t of ['naturtrüb', 'den trüben', 'Albi Apfel naturtrüb', 'das naturtrübe']) assert.deepEqual(parseAnswer(t, o, ix), { articleId: naturtrueb }, t);
  assert.deepEqual(parseAnswer('das erste', o, ix), { articleId: o.candidates[0] });
  assert.deepEqual(parseAnswer('überspringen', o, ix), { skip: true });
});
test('15: Zwischenstände verdoppeln nichts', () => {
  const full = 'sieben albi orange zwölf albi multivitamin fünf albi banane';
  const w = full.split(' ');
  for (let i = 1; i <= w.length; i++) run(w.slice(0, i).join(' '));
  assert.deepEqual(run(full).map, run(full).map);
  assert.equal(run(full).map['Albi Orange'], 7);
});
test('Neuer Rolli mitten im Diktat', () => {
  const r = run('Rolli eins starten, sieben Albi Orange, Rolli zwei starten, drei Albi Banane');
  assert.deepEqual([r.rolli, r.closed, r.map], [1, true, { 'Albi Orange': 7 }]);
  const n = run(r.rest);
  assert.deepEqual([n.rolli, n.map], [2, { 'Albi Banane': 3 }]);
});
test('Lange Aufnahme mit 200 Positionen bleibt schnell', () => {
  const t = Array.from({ length: 40 }, () => 'sieben albi orange zwölf albi multivitamin fünf albi banane drei granini kirsche sechs hohes c orange').join(' ');
  const t0 = performance.now();
  const r = run(t);
  assert.equal(r.map['Albi Orange'], 280);
  assert.ok(performance.now() - t0 < 1500, String(performance.now() - t0));
});

test('"Rolli 17" wird getrennt, wenn es nur Rolli 1 gibt', () => {
  const r = parseDictation('Rolli 17 Albi Orange', ix, { known: [1, 2, 3] });
  assert.deepEqual([r.rolli, r.lines[0].qty], [1, 7]);
  assert.equal(parseDictation('Rolli 17 starten', ix, { known: [1, 2] }).rolli, 17);
});
eq('minus drei Albi Orange', {}, 1);
eq('fünf Karton Coca-Cola Zero und 3 einzelne', { 'Coca-Cola Zero': 33 });
eq('7x Albi Orange', { 'Albi Orange': 7 });
eq('sechs hohe C Orange', { 'Hohes C Orange': 6 });
eq('fünf Albi Banane, sieben Albi Orange, nein, doch nicht', { 'Albi Banane': 5 });
eq('sieben Album Orange', {}, 1);
eq('sechs hohes Zeh Orange', { 'Hohes C Orange': 6 });
