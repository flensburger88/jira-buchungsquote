'use strict';

const TZ = 'Europe/Berlin';
const WEEKDAYS = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];

/** Heutiges Datum (YYYY-MM-DD) in Europe/Berlin. */
function berlinToday(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

function parseYmd(ymd) {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function toYmd(date) {
  return date.toISOString().slice(0, 10);
}

function addDays(ymd, n) {
  const d = parseYmd(ymd);
  d.setUTCDate(d.getUTCDate() + n);
  return toYmd(d);
}

function weekday(ymd) {
  return WEEKDAYS[parseYmd(ymd).getUTCDay()];
}

/**
 * Liefert die Tage des Zeitraums.
 * mode "last7": heute und die 6 Tage davor.
 * mode "week":  aktuelle Kalenderwoche Mo–So (inkl. kommender Tage).
 */
function dayRange(mode, today, flexDays = 14) {
  let start;
  let count;
  if (mode === 'week') {
    const dow = parseYmd(today).getUTCDay(); // 0 = So
    start = addDays(today, -((dow + 6) % 7));
    count = 7;
  } else if (mode === 'month') {
    // aktueller Monat bis einschließlich heute
    start = `${today.slice(0, 8)}01`;
    count = Number(today.slice(8, 10));
  } else if (mode === 'flex') {
    count = Math.min(Math.max(Math.round(Number(flexDays)) || 14, 1), 62);
    start = addDays(today, -(count - 1));
  } else {
    start = addDays(today, -6);
    count = 7;
  }
  return Array.from({ length: count }, (_, i) => addDays(start, i));
}

function isWeekend(ymd) {
  const dow = parseYmd(ymd).getUTCDay();
  return dow === 0 || dow === 6;
}

/** "01/12/2026" -> "2026-12-01" */
function dmyToYmd(dmy) {
  const [d, m, y] = dmy.split('/');
  return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
}

module.exports = { berlinToday, addDays, weekday, dayRange, dmyToYmd, isWeekend };
