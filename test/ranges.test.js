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

const { yearRange, periodBuckets } = require('../src/lib/dates');
const { aggregateYear, normalizeCriteria, matchJql, cleanJql } = require('../src/lib/yearly');

test('yearRange und periodBuckets', () => {
  assert.deepStrictEqual(yearRange('rolling', '2026-12-03'), { from: '2025-12-04', to: '2026-12-03' });
  assert.deepStrictEqual(yearRange('rolling', '2026-12-03', 1), { from: '2024-12-04', to: '2025-12-03' });
  assert.deepStrictEqual(yearRange('calendar', '2026-12-03'), { from: '2026-01-01', to: '2026-12-03' });
  assert.deepStrictEqual(yearRange('calendar', '2026-12-03', 2), { from: '2024-01-01', to: '2024-12-31' });
  const m = periodBuckets('2025-12-04', '2026-12-03', 'month');
  assert.strictEqual(m.length, 13);
  assert.deepStrictEqual([m[0].from, m[0].to, m[0].partial, m[0].label], ['2025-12-04', '2025-12-31', true, 'Dez 25']);
  assert.deepStrictEqual([m[12].from, m[12].to, m[12].partial], ['2026-12-01', '2026-12-03', true]);
  assert.strictEqual(m[2].to, '2026-02-28');
  const q = periodBuckets('2025-12-04', '2026-12-03', 'quarter');
  assert.deepStrictEqual(q.map((b) => b.label), ['Q4 2025', 'Q1 2026', 'Q2 2026', 'Q3 2026', 'Q4 2026']);
  assert.deepStrictEqual([q[1].from, q[1].to, q[1].partial], ['2026-01-01', '2026-03-31', false]);
  assert.strictEqual(periodBuckets('2024-01-01', '2024-12-31', 'quarter').every((b) => !b.partial), true);
});

test('aggregateYear: Anteile je Abschnitt und gesamt', () => {
  const b = periodBuckets('2026-01-01', '2026-02-28', 'month');
  const r = aggregateYear(b, [
    { date: '2026-01-05', seconds: 3600 * 4, match: true },
    { date: '2026-01-06', seconds: 3600 * 4, match: false },
    { date: '2026-02-02', seconds: 3600 * 2, match: true },
    { date: '2025-12-31', seconds: 3600 * 9, match: true }, // außerhalb
  ], [{ date: '2026-01-05', seconds: 3600 * 10 }, { date: '2026-02-02', seconds: 3600 * 8 }]);
  assert.deepStrictEqual(r.buckets.map((x) => [x.tbHours, x.jiraHours, x.critHours, x.critShare, x.critOfJira]), [[10, 8, 4, 40, 50], [8, 2, 2, 25, 100]]);
  assert.deepStrictEqual(r.totals, { tbHours: 18, jiraHours: 10, critHours: 6, critShare: 33, jiraShare: 56, critOfJira: 60 });
});

test('Kriterien: Prüfung, ORDER BY entfernt, Match-JQL', () => {
  assert.strictEqual(cleanJql('project = A ORDER BY created DESC'), 'project = A');
  const c = normalizeCriteria([{ label: ' Kunde ', jql: 'project = A order by key' }]);
  assert.strictEqual(c[0].label, 'Kunde');
  assert.strictEqual(c[0].jql, 'project = A');
  assert.match(c[0].id, /^c[a-z0-9]+$/);
  assert.throws(() => normalizeCriteria([{ label: 'x', jql: '' }]), /JQL fehlt/);
  assert.strictEqual(matchJql('a = 1 OR b = 2', [1, 2]), '(a = 1 OR b = 2) AND id in (1,2)');
});

test('Tempo-Paging: Folgeseite über api.tempo.io', () => {
  const { sameHost } = require('../src/lib/tempo');
  assert.strictEqual(sameHost('https://api.us.tempo.io/4/worklogs/user/x?from=2025-01-01&offset=1000&limit=1000'),
    'https://api.tempo.io/4/worklogs/user/x?from=2025-01-01&offset=1000&limit=1000');
});
