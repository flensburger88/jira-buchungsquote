'use strict';

const { dmyToYmd } = require('./dates');

const BASE = 'https://app.timebutler.com/api/v1';

/** Semikolon-CSV ohne Kopfzeile; einfache Anführungszeichen-Behandlung. */
function parseCsv(text) {
  const lines = text.replace(/\r/g, '').split('\n').filter((l) => l.trim() !== '');
  return lines.slice(1).map((line) => {
    const cells = [];
    let cur = '';
    let q = false;
    for (const ch of line) {
      if (ch === '"') q = !q;
      else if (ch === ';' && !q) { cells.push(cur); cur = ''; } else cur += ch;
    }
    cells.push(cur);
    return cells;
  });
}

async function post(fetchFn, endpoint, apiKey, params = {}) {
  const body = new URLSearchParams({ auth: apiKey, ...params }).toString();
  const res = await fetchFn(`${BASE}/${endpoint}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Timebutler ${endpoint}: HTTP ${res.status}`);
  if (/^\s*(Error|<)/i.test(text)) throw new Error(`Timebutler ${endpoint}: ${text.slice(0, 120)}`);
  return text;
}

/** Alle Timebutler-Nutzer (Admin-API v1). */
async function fetchUsers(fetchFn, apiKey) {
  const rows = parseCsv(await post(fetchFn, 'users', apiKey));
  return rows.map((c) => ({
    id: c[0], lastName: c[1], firstName: c[2], email: (c[4] || '').toLowerCase(), locked: c[13] === 'true',
  }));
}

/** Arbeitszeiten eines Nutzers für einen Monat, als {date, seconds}. */
async function fetchWorktime(fetchFn, apiKey, userId, year, month) {
  const rows = parseCsv(await post(fetchFn, 'worktime', apiKey, {
    userid: String(userId), year: String(year), month: String(month),
  }));
  return rows
    .filter((c) => c[1] === String(userId))
    .map((c) => ({ date: dmyToYmd(c[3]), seconds: Number(c[6]) || 0, state: c[8] }));
}

/** Abwesenheiten eines Nutzers für ein Jahr (rohe CSV-Zeilen; Auswertung datensparsam in absences.js) */
async function fetchAbsenceRows(fetchFn, apiKey, userId, year) {
  const rows = parseCsv(await post(fetchFn, 'absences', apiKey, { userid: String(userId), year: String(year) }));
  return rows.filter((c) => c[5] === String(userId));
}

/**
 * Stempeluhr-Status (nur lesend: command=status, nie start/stop).
 * Antwort z. B. "OK;RUNNING;1796278376367;0" = Status, Start (ms seit 1970), Pause.
 */
function parseClock(text) {
  const c = String(text || '').trim().split(';');
  if (c[0] !== 'OK') return null;
  const startMs = Number(c[2]);
  return { state: c[1] || 'UNKNOWN', startMs: Number.isFinite(startMs) && startMs > 0 ? startMs : null, pause: Number(c[3]) || 0 };
}

async function fetchClock(fetchFn, apiKey, userId) {
  return parseClock(await post(fetchFn, 'timeclock', apiKey, { userid: String(userId), command: 'status' }));
}

/**
 * Laufende Stempeluhr als Arbeitszeit von heute.
 * Nur wenn die Uhr heute (Europe/Berlin) gestartet wurde; Pause in Sekunden (bei
 * unplausibel großen Werten als Millisekunden gedeutet).
 * @returns {{date, seconds, since, state}|null}
 */
function liveWorktime(clock, today, now = Date.now()) {
  if (!clock || !clock.startMs || !['RUNNING', 'PAUSED'].includes(clock.state)) return null;
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
  });
  const p = Object.fromEntries(fmt.formatToParts(new Date(clock.startMs)).map((x) => [x.type, x.value]));
  if (`${p.year}-${p.month}-${p.day}` !== today) return null;
  const elapsed = Math.max(0, Math.round((now - clock.startMs) / 1000));
  const pause = clock.pause > elapsed ? Math.round(clock.pause / 1000) : clock.pause;
  return {
    date: today,
    seconds: Math.max(0, elapsed - Math.min(pause, elapsed)),
    since: `${p.hour === '24' ? '00' : p.hour}:${p.minute}`,
    state: clock.state,
  };
}

module.exports = { parseCsv, fetchUsers, fetchWorktime, fetchAbsenceRows, parseClock, fetchClock, liveWorktime };
