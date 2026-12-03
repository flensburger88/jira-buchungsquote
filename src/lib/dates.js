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

const MAX_OFFSET = 104;

/**
 * Liefert die Tage des Zeitraums.
 * mode "last7": heute und die 6 Tage davor.
 * mode "week":  aktuelle Kalenderwoche Mo–So (inkl. kommender Tage).
 * mode "month": aktueller Monat bis heute.
 * mode "flex":  heute und die flexDays-1 Tage davor.
 * offset: so viele Zeiträume gleicher Länge in die Vergangenheit verschoben
 *         (Woche = Vorwoche, Monat = ganzer Vormonat, 7/n Tage = die n Tage davor).
 */
function dayRange(mode, today, flexDays = 14, offset = 0) {
  const off = Math.min(Math.max(Math.round(Number(offset)) || 0, 0), MAX_OFFSET);
  let start;
  let count;
  if (mode === 'week') {
    const dow = parseYmd(today).getUTCDay(); // 0 = So
    start = addDays(today, -((dow + 6) % 7) - 7 * off);
    count = 7;
  } else if (mode === 'month') {
    if (off === 0) {
      // aktueller Monat bis einschließlich heute
      start = `${today.slice(0, 8)}01`;
      count = Number(today.slice(8, 10));
    } else {
      // vergangener Monat komplett
      const first = parseYmd(`${today.slice(0, 8)}01`);
      first.setUTCMonth(first.getUTCMonth() - off);
      start = toYmd(first);
      const next = new Date(first);
      next.setUTCMonth(next.getUTCMonth() + 1);
      count = Math.round((next - first) / 86400000);
    }
  } else {
    count = mode === 'flex' ? Math.min(Math.max(Math.round(Number(flexDays)) || 14, 1), 62) : 7;
    start = addDays(today, -(count - 1) - count * off);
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

// ---------- Jahresauswertung ----------

const MONTHS_SHORT = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
const MAX_YEAR_OFFSET = 10;

/**
 * Zeitraum der Jahresauswertung.
 * mode "rolling":  heute und 364 Tage davor; offset n = n·365 Tage früher
 * mode "calendar": 01.01. bis heute; offset n = komplettes Kalenderjahr n Jahre zurück
 */
function yearRange(mode, today, offset = 0) {
  const off = Math.min(Math.max(Math.round(Number(offset)) || 0, 0), MAX_YEAR_OFFSET);
  if (mode === 'calendar') {
    const y = Number(today.slice(0, 4)) - off;
    return { from: `${y}-01-01`, to: off === 0 ? today : `${y}-12-31` };
  }
  const to = addDays(today, -365 * off);
  return { from: addDays(to, -364), to };
}

/** Monats- bzw. Quartals-Abschnitte von from bis to (Rand-Abschnitte ggf. angeschnitten) */
function periodBuckets(from, to, group = 'month') {
  const out = [];
  let y = Number(from.slice(0, 4));
  let m = Number(from.slice(5, 7)) - 1;
  if (group === 'quarter') m -= m % 3;
  const step = group === 'quarter' ? 3 : 1;
  for (let guard = 0; guard < 40; guard++) {
    const start = `${y}-${String(m + 1).padStart(2, '0')}-01`;
    if (start > to) break;
    const nm = m + step;
    const end = addDays(`${y + Math.floor(nm / 12)}-${String((nm % 12) + 1).padStart(2, '0')}-01`, -1);
    const label = group === 'quarter' ? `Q${m / 3 + 1} ${y}` : `${MONTHS_SHORT[m]} ${String(y).slice(2)}`;
    out.push({ key: start.slice(0, 7), label, from: start < from ? from : start, to: end > to ? to : end, partial: start < from || end > to });
    y += Math.floor(nm / 12);
    m = nm % 12;
  }
  return out;
}

module.exports = { berlinToday, addDays, weekday, dayRange, dmyToYmd, isWeekend, MAX_OFFSET, yearRange, periodBuckets, MAX_YEAR_OFFSET };
