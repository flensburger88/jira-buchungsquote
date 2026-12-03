'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { dayRange } = require('../src/lib/dates');
const { fieldText, dimValues, normalizeDimensions, jiraFieldsFor, needsAccounts } = require('../src/lib/dimensions');

const span = (r) => [r[0], r[r.length - 1], r.length];

test('dayRange: Blättern je Modus', () => {
  const today = '2026-12-03'; // Donnerstag
  assert.deepStrictEqual(span(dayRange('last7', today)), ['2026-11-27', '2026-12-03', 7]);
  assert.deepStrictEqual(span(dayRange('last7', today, 14, 1)), ['2026-11-20', '2026-11-26', 7]);
  assert.deepStrictEqual(span(dayRange('week', today, 14, 0)), ['2026-11-30', '2026-12-06', 7]);
  assert.deepStrictEqual(span(dayRange('week', today, 14, 2)), ['2026-11-16', '2026-11-22', 7]);
  assert.deepStrictEqual(span(dayRange('flex', today, 10, 1)), ['2026-11-14', '2026-11-23', 10]);
  assert.deepStrictEqual(span(dayRange('month', today, 14, 0)), ['2026-12-01', '2026-12-03', 3]);
  // Vormonat komplett, auch über den Jahreswechsel und Februar
  assert.deepStrictEqual(span(dayRange('month', today, 14, 1)), ['2026-11-01', '2026-11-30', 30]);
  assert.deepStrictEqual(span(dayRange('month', '2027-01-15', 14, 1)), ['2026-12-01', '2026-12-31', 31]);
  assert.deepStrictEqual(span(dayRange('month', '2027-03-31', 14, 1)), ['2027-02-01', '2027-02-28', 28]);
  // ungültig/negativ -> aktueller Zeitraum
  assert.deepStrictEqual(dayRange('week', today, 14, -3), dayRange('week', today));
});

test('fieldText: Jira-Feldwerte als Text', () => {
  assert.strictEqual(fieldText({ value: 'Kunde A' }), 'Kunde A');
  assert.strictEqual(fieldText([{ value: 'A' }, { value: 'B' }]), 'A, B');
  assert.strictEqual(fieldText({ value: 'A', child: { value: 'Werk 1' } }), 'A / Werk 1');
  assert.strictEqual(fieldText({ name: 'In Arbeit', statusCategory: {} }), 'In Arbeit');
  assert.strictEqual(fieldText(['x', 'y']), 'x, y');
  assert.strictEqual(fieldText([]), null);
});

test('dimValues: alle Quellen', () => {
  const w = { seconds: 3600, billableSeconds: 900, attributes: { _Account_: 'ACC1', _Kostenstelle_: 'K7' } };
  const f = { status: { name: 'Fertig' }, customfield_1: { value: 'X' }, project: { projectCategory: { name: 'Kat' } } };
  const acc = { ACC1: { name: 'Wartung', customer: 'Muster GmbH' } };
  assert.deepStrictEqual(dimValues({ source: 'tempo:billable' }, w, f), [['abrechenbar', 900], ['nicht abrechenbar', 2700]]);
  assert.deepStrictEqual(dimValues({ source: 'tempo:billable' }, { seconds: 60 }, f), [['abrechenbar', 60]]);
  assert.deepStrictEqual(dimValues({ source: 'tempo:customer' }, w, f, acc), [['Muster GmbH', 3600]]);
  assert.deepStrictEqual(dimValues({ source: 'tempo:account' }, w, f, {}), [['ACC1', 3600]]);
  assert.deepStrictEqual(dimValues({ source: 'tempo:customer' }, { seconds: 5 }, f, acc), [[null, 5]]);
  assert.deepStrictEqual(dimValues({ source: 'tempo:attr:_Kostenstelle_' }, w, f), [['K7', 3600]]);
  assert.deepStrictEqual(dimValues({ source: 'jira:status' }, w, f), [['Fertig', 3600]]);
  assert.deepStrictEqual(dimValues({ source: 'jira:customfield_1' }, w, f), [['X', 3600]]);
  assert.deepStrictEqual(dimValues({ source: 'jira:customfield_2' }, w, f), [[null, 3600]]);
  assert.deepStrictEqual(dimValues({ source: 'project:category' }, w, f), [['Kat', 3600]]);
  assert.deepStrictEqual(dimValues({ source: 'jira:status' }, w, null), [[null, 3600]]);
});

test('normalizeDimensions: Prüfung und Ids', () => {
  const d = normalizeDimensions([
    { id: 'kunde', label: ' Kunde ', source: 'jira:customfield_12900' },
    { id: 'kunde', label: 'Status', source: 'jira:status' },
    { label: 'Abr.', source: 'tempo:billable' },
    { id: 'project', label: 'P', source: 'project:category' },
  ]);
  assert.deepStrictEqual(d.map((x) => x.label), ['Kunde', 'Status', 'Abr.', 'P']);
  assert.strictEqual(d[0].id, 'kunde');
  // doppelte, fehlende und reservierte Ids werden neu vergeben, alle eindeutig
  assert.strictEqual(new Set(d.map((x) => x.id)).size, 4);
  assert.ok(d.slice(1).every((x) => /^d[a-z0-9]+$/.test(x.id) && x.id !== 'project'));
  assert.throws(() => normalizeDimensions([{ label: 'x', source: 'sql:drop' }]), /ungültige Quelle/);
  assert.throws(() => normalizeDimensions([{ label: '', source: 'jira:status' }]), /Bezeichnung/);
  assert.deepStrictEqual(jiraFieldsFor(d), ['customfield_12900', 'status']);
  assert.ok(!needsAccounts(d) && needsAccounts([{ source: 'tempo:customer' }]));
});
