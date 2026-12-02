'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { neutralLabel, absencesByDay, holidaysByDay } = require('../src/lib/absences');
const { buildSuggestions, nextStartTime } = require('../src/lib/suggest');

test('Abwesenheiten: Krankheit wird neutralisiert, Home Office ignoriert', () => {
  assert.strictEqual(neutralLabel('Sickness'), 'Abwesend');
  assert.strictEqual(neutralLabel('Child ill'), 'Abwesend');
  assert.strictEqual(neutralLabel('Irgendwas Neues'), 'Abwesend');
  assert.strictEqual(neutralLabel('Vacation'), 'Urlaub');
  assert.strictEqual(neutralLabel('Home office'), null);
});

test('absencesByDay: nur eigener Nutzer, nur genehmigt, Zeitraum aufgespannt', () => {
  const rows = [
    ['1', '30/11/2026', '02/12/2026', 'false', 'false', '7', '8', 'Sickness', '', 'Done', '', '3', '0', 'ATTEST', 'Kommentar'],
    ['2', '01/12/2026', '01/12/2026', 'true', 'true', '9', '8', 'Vacation', '', 'Approved'],
    ['3', '03/12/2026', '03/12/2026', 'false', 'false', '7', '8', 'Vacation', '', 'Declined'],
  ];
  const r = absencesByDay(rows, 7, new Set(['2026-12-01', '2026-12-02', '2026-12-03']));
  assert.deepStrictEqual(r, { '2026-12-01': { label: 'Abwesend', kind: 'absent', half: false }, '2026-12-02': { label: 'Abwesend', kind: 'absent', half: false } });
  assert.ok(!JSON.stringify(r).includes('ATTEST') && !JSON.stringify(r).includes('Kommentar'));
});

test('holidaysByDay', () => {
  assert.deepStrictEqual(holidaysByDay([{ date: '2026-12-25', type: 'HOLIDAY', holiday: { name: '1. Weihnachtstag' } }, { date: '2026-12-23', type: 'WORKING_DAY' }]),
    { '2026-12-25': { label: '1. Weihnachtstag', kind: 'absent', holiday: true } });
});

test('Vorschläge: Sitzungen, gebucht, fehlt, sortiert nach fehlender Zeit', () => {
  const { estimateWork } = require('../src/lib/suggest');
  // 09:00–09:40 eine Sitzung (40+10 min), 14:00 einzeln (15 min)
  assert.deepStrictEqual(estimateWork(['09:00', '09:20', '09:40', '14:00']), { sessions: 2, seconds: 65 * 60 });
  const s = buildSuggestions([
    { issueKey: 'A-1', times: ['09:00', '09:20', '09:40'] },    // 50 min, 50 gebucht -> 0
    { issueKey: 'B-2', times: ['14:00'] },                      // 15 min, nichts gebucht -> 15
    { issueKey: 'C-3', times: ['10:00', '10:30', '11:00'] },    // 70 min, 31 gebucht (-> 30) -> 40
  ], { 'A-1': 50 * 60, 'C-3': 31 * 60 });
  assert.deepStrictEqual(s.map((x) => [x.issueKey, x.missingSeconds / 60, x.bookedSeconds / 60]),
    [['C-3', 40, 30], ['B-2', 15, 0], ['A-1', 0, 50]]);
  assert.ok(s.every((x) => x.missingSeconds % 300 === 0 && x.suggestedSeconds % 300 === 0));
});

test('nextStartTime', () => {
  assert.strictEqual(nextStartTime([]), '08:00');
  assert.strictEqual(nextStartTime([{ startTime: '09:00', seconds: 5400 }, { startTime: '08:00', seconds: 1800 }]), '10:30');
  assert.strictEqual(nextStartTime([{ startTime: '09:00', seconds: 60 }]), '09:05');
});

test('aggregate: Abwesenheit und Lücken', () => {
  const { aggregate } = require('../src/lib/aggregate');
  const r = aggregate(['2026-12-01', '2026-12-02'],
    [{ date: '2026-12-02', seconds: 3 * 3600, issueKey: 'A-1', issueSummary: '', projectKey: 'A', projectName: '' }],
    [{ date: '2026-12-02', seconds: 8 * 3600 }], { low: 80, high: 120 }, { '2026-12-01': { label: 'Urlaub', half: false } });
  assert.strictEqual(r.days[0].status, 'absent');
  assert.strictEqual(r.days[0].absence.label, 'Urlaub');
  assert.strictEqual(r.days[1].gapLow, 3.4);
  assert.strictEqual(r.days[1].gapFull, 5);
});

test('Dienstreise ist Arbeitszeit, keine Abwesenheit', () => {
  const { aggregate } = require('../src/lib/aggregate');
  const { classify } = require('../src/lib/absences');
  assert.deepStrictEqual(classify('Business trip'), { label: 'Dienstreise', kind: 'work' });
  const r = aggregate(['2026-11-03'], [], [], { low: 80, high: 120 }, { '2026-11-03': { label: 'Dienstreise', kind: 'work', half: false } });
  assert.strictEqual(r.days[0].status, 'none');
  assert.strictEqual(r.days[0].absence.kind, 'work');
});
