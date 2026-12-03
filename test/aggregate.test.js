'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { aggregate } = require('../src/lib/aggregate');
const { dayRange, berlinToday, dmyToYmd } = require('../src/lib/dates');
const { parseCsv } = require('../src/lib/timebutler');

const TH = { low: 80, high: 120 };
const wl = (date, h, issueKey = 'DEV-1', projectKey = 'DEV') =>
  ({ date, seconds: h * 3600, issueKey, issueSummary: 's', projectKey, projectName: 'p' });

test('dayRange last7 endet heute', () => {
  const d = dayRange('last7', '2026-12-02');
  assert.deepStrictEqual([d[0], d[6]], ['2026-11-26', '2026-12-02']);
});

test('dayRange week = Mo bis So der aktuellen Woche', () => {
  assert.deepStrictEqual(dayRange('week', '2026-12-02').slice(0, 1), ['2026-11-30']);
  assert.strictEqual(dayRange('week', '2026-12-06')[6], '2026-12-06'); // Sonntag
  assert.strictEqual(dayRange('week', '2026-12-07')[0], '2026-12-07'); // Montag
});

test('berlinToday nutzt Europe/Berlin (23:30 UTC = nächster Tag)', () => {
  assert.strictEqual(berlinToday(new Date('2026-12-01T23:30:00Z')), '2026-12-02');
});

test('dmyToYmd', () => assert.strictEqual(dmyToYmd('01/12/2026'), '2026-12-01'));

test('Quote und Status je Tag, Tage ohne Timebutler ohne Quote', () => {
  const days = ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-05'];
  const r = aggregate(days,
    [wl('2026-11-30', 4), wl('2026-12-01', 8), wl('2026-12-02', 2), wl('2026-12-02', 4, 'X-9', 'X'), wl('2026-12-05', 1)],
    [{ date: '2026-11-30', seconds: 8 * 3600 }, { date: '2026-12-01', seconds: 6 * 3600 }, { date: '2026-12-02', seconds: 7.5 * 3600 }],
    TH);
  assert.deepStrictEqual(r.days.map((d) => [d.quota, d.status]),
    [[50, 'low'], [133, 'high'], [80, 'ok'], [null, 'nobase']]);
  assert.strictEqual(r.days[2].segments.length, 2);
  assert.strictEqual(r.days[2].segments[0].issueKey, 'X-9'); // größter zuerst
  assert.strictEqual(r.totals.tbHours, 21.5);
  assert.strictEqual(r.totals.jiraHours, 19);
  assert.strictEqual(r.totals.quota, 88);
});

test('keine Division durch 0', () => {
  const r = aggregate(['2026-12-06'], [], [], TH);
  assert.strictEqual(r.days[0].quota, null);
  assert.strictEqual(r.totals.quota, null);
});

test('Timebutler-CSV wird geparst', () => {
  const csv = 'ID;User ID;Employee number;Date (dd/mm/yyyy);Start;End;Working time in seconds;Pause\n'
    + '1;100001;42;01/12/2026;08:49;17:31;29340;1980\n2;100001;42;02/12/2026;06:44;14:57;29580;0\n';
  const rows = parseCsv(csv);
  assert.strictEqual(rows.length, 2);
  assert.strictEqual(rows[1][6], '29580');
});

const { aggregateRange } = require('../src/lib/aggregate');

test('dayRange month und flex', () => {
  const m = dayRange('month', '2026-12-02');
  assert.deepStrictEqual(m, ['2026-12-01', '2026-12-02']);
  const f = dayRange('flex', '2026-12-02', 10);
  assert.strictEqual(f.length, 10);
  assert.strictEqual(f[0], '2026-11-23');
  assert.strictEqual(dayRange('flex', '2026-12-02', 500).length, 62);
});

test('Wochenenden: skip zählt Sa/So nicht, skipEmpty nur leere', () => {
  const days = dayRange('week', '2026-12-02'); // 30.11.–06.12.
  const logs = [wl('2026-12-05', 2), wl('2026-12-01', 4)];
  const tbt = [{ date: '2026-12-01', seconds: 4 * 3600 }];
  const skip = aggregateRange(days, logs, tbt, TH, 'skip');
  assert.strictEqual(skip.days.length, 5);
  assert.strictEqual(skip.totals.jiraHours, 4);
  const se = aggregateRange(days, logs, tbt, TH, 'skipEmpty');
  assert.deepStrictEqual(se.days.map((d) => d.date).filter((d) => d >= '2026-12-05'), ['2026-12-05']);
  assert.strictEqual(se.totals.jiraHours, 6);
  assert.strictEqual(aggregateRange(days, logs, tbt, TH, 'all').days.length, 7);
});

test('Segmente tragen Worklog-Details', () => {
  const r = aggregate(['2026-12-01'], [{ ...wl('2026-12-01', 1), id: 5, startTime: '08:00:00', description: 'x' }], [], TH);
  assert.deepStrictEqual(r.days[0].segments[0].worklogs, [{ id: 5, seconds: 3600, startTime: '08:00:00', description: 'x' }]);
});

test('Segmente: Dimensionswerte je Ticket und Tag summiert', () => {
  const r = aggregate(['2026-12-01'], [
    { ...wl('2026-12-01', 2), id: 1, dims: { b: [['abrechenbar', 3600], ['nicht abrechenbar', 3600]], k: [['Kunde A', 7200]] } },
    { ...wl('2026-12-01', 1), id: 2, dims: { b: [['abrechenbar', 3600]], k: [[null, 3600]] } },
  ], [], TH);
  const s = r.days[0].segments[0];
  assert.strictEqual(s.hours, 3);
  assert.deepStrictEqual(s.dims.b, [{ value: 'abrechenbar', hours: 2 }, { value: 'nicht abrechenbar', hours: 1 }]);
  assert.deepStrictEqual(s.dims.k, [{ value: 'Kunde A', hours: 2 }, { value: null, hours: 1 }]);
});
