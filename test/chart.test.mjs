import test from 'node:test';
import assert from 'node:assert';
import { segmentParts, buildGroups, periodLabel, renderReport, normColorBy, groupingOptions } from '../ui/chart.js';

const seg = (o) => ({ issueKey: 'A-1', issueSummary: 'S', projectKey: 'A', projectName: 'Proj', hours: 2, dims: {}, ...o });
const BILL = { id: 'b', label: 'Abrechenbarkeit', colors: { abrechenbar: '#22A06B', 'nicht abrechenbar': '#E56910' } };
const KUNDE = { id: 'k', label: 'Kunde', colors: null };

test('segmentParts: eingebaute und Admin-Dimensionen', () => {
  assert.strictEqual(segmentParts(seg({}), 'project')[0].key, 'A');
  assert.strictEqual(segmentParts(seg({}), 'ticket')[0].key, 'A-1');
  const split = seg({ dims: { b: [{ value: 'abrechenbar', hours: 0.5 }, { value: 'nicht abrechenbar', hours: 1.5 }] } });
  assert.deepStrictEqual(segmentParts(split, 'b', BILL).map((p) => [p.key, p.hours]), [['abrechenbar', 0.5], ['nicht abrechenbar', 1.5]]);
  assert.deepStrictEqual(segmentParts(seg({}), 'k', KUNDE).map((p) => [p.key, p.label]), [['~none', 'ohne Kunde']]);
  assert.strictEqual(segmentParts(seg({ dims: { k: [{ value: null, hours: 2 }] } }), 'k', KUNDE)[0].label, 'ohne Kunde');
});

test('buildGroups: „ohne …“ grau, feste Farben der Dimension', () => {
  const days = [{ segments: [seg({ hours: 1, dims: { k: [{ value: 'K1', hours: 1 }] } }), seg({ issueKey: 'B-2', hours: 3 })] }];
  const g = buildGroups(days, 'k', KUNDE);
  assert.strictEqual(g.get('~none').color, '#8590A2');
  assert.notStrictEqual(g.get('K1').color, '#8590A2');
  const b = buildGroups([{ segments: [seg({ dims: { b: [{ value: 'abrechenbar', hours: 1 }, { value: 'nicht abrechenbar', hours: 1 }] } })] }], 'b', BILL);
  assert.strictEqual(b.get('abrechenbar').color, '#22A06B');
  assert.strictEqual(b.get('nicht abrechenbar').color, '#E56910');
});

test('normColorBy: entfernte Dimension fällt auf Projekt zurück', () => {
  assert.strictEqual(normColorBy('k', [KUNDE]), 'k');
  assert.strictEqual(normColorBy('k', []), 'project');
  assert.strictEqual(normColorBy('ticket', []), 'ticket');
  assert.deepStrictEqual(groupingOptions([KUNDE]).map(([k]) => k), ['project', 'ticket', 'k']);
});

test('periodLabel beim Blättern', () => {
  assert.strictEqual(periodLabel({ mode: 'week', offset: 0, days: [] }), 'aktuelle Woche');
  assert.strictEqual(periodLabel({ mode: 'week', offset: 1, from: '2026-11-23', to: '2026-11-29', days: [] }), 'Woche 23.11.–29.11.2026');
  assert.strictEqual(periodLabel({ mode: 'month', offset: 1, from: '2026-11-01', to: '2026-11-30', days: [] }), 'November 2026');
});

test('renderReport: Pfeile, „weiter“ im aktuellen Zeitraum gesperrt', () => {
  const data = { mode: 'week', offset: 0, weekends: 'all', thresholds: { low: 80, high: 120 }, totals: { tbHours: 0, jiraHours: 0, quota: null },
    days: [{ date: '2026-12-01', weekday: 'Di', tbHours: 0, jiraHours: 0, quota: null, status: 'none', segments: [] }] };
  const h = renderReport('hours', data, { colorBy: 'status' }, '', 600);
  assert.match(h, /data-nav="prev"(?![^>]*disabled)/);
  assert.match(h, /data-nav="next"[^>]*disabled/);
  assert.doesNotMatch(h, /navtoday/);
  const h2 = renderReport('hours', { ...data, offset: 2 }, { colorBy: 'status' }, '', 600);
  assert.match(h2, /data-nav="next"(?![^>]*disabled)/);
  assert.match(h2, /id="navtoday"/);
});

import { renderYear, yearPeriodLabel } from '../ui/year.js';

test('Jahresauswertung: Darstellung und Zeitraum-Beschriftung', () => {
  const data = { mode: 'rolling', group: 'month', offset: 0, from: '2025-12-04', to: '2026-12-03', criterion: { id: 'c1', label: 'Kunde & Co' },
    buckets: [{ key: '2025-12', label: 'Dez 25', from: '2025-12-04', to: '2025-12-31', partial: true, tbHours: 100, jiraHours: 90, critHours: 50, critShare: 50, jiraShare: 90, critOfJira: 56 }],
    totals: { tbHours: 100, jiraHours: 90, critHours: 50, critShare: 50, jiraShare: 90, critOfJira: 56 } };
  const h = renderYear(data, { display: 'both' }, 'Stand', 700);
  assert.match(h, /50 %<\/b> der Arbeitszeit in „Kunde &amp; Co“/);
  assert.match(h, /data-nav="next"[^>]*disabled/);
  assert.match(h, /Dez 25\*/);
  assert.strictEqual(yearPeriodLabel(data), 'letzte 365 Tage');
  assert.strictEqual(yearPeriodLabel({ ...data, mode: 'calendar', offset: 1, from: '2025-01-01' }), 'Kalenderjahr 2025');
  assert.strictEqual(yearPeriodLabel({ ...data, offset: 1, from: '2024-12-04', to: '2025-12-03' }), '04.12.2024–03.12.2025');
});
