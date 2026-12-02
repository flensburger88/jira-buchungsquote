'use strict';

const STEP = 5 * 60;            // Raster: 5 Minuten
const MIN_SESSION = 15 * 60;    // eine einzelne Aktion zählt als mindestens 15 Minuten Arbeit
const SESSION_GAP = 30;         // Minuten: größere Pausen trennen Arbeitssitzungen
const SESSION_TAIL = 10;        // Minuten Nachlauf nach der letzten Aktion einer Sitzung

const toMin = (hhmm) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };
const roundStep = (sec) => Math.round(sec / STEP) * STEP;

/** Aktionszeiten (HH:MM) -> Sitzungen und geschätzte Arbeitszeit in Sekunden */
function estimateWork(times) {
  const mins = [...new Set(times)].map(toMin).sort((a, b) => a - b);
  const sessions = [];
  for (const m of mins) {
    const cur = sessions[sessions.length - 1];
    if (cur && m - cur.end <= SESSION_GAP) cur.end = m;
    else sessions.push({ start: m, end: m });
  }
  const seconds = sessions.reduce((s, x) => s + Math.max(MIN_SESSION, (x.end - x.start + SESSION_TAIL) * 60), 0);
  return { sessions: sessions.length, seconds: roundStep(seconds) };
}

/**
 * Buchungsvorschläge aus der eigenen Jira-Aktivität eines Tages.
 * @param {{issueKey,times:string[]}[]} activities   times = HH:MM der eigenen Aktionen
 * @param {Object<string,number>} bookedByKey         bereits gebuchte Sekunden je Ticket an dem Tag
 * Ergebnis absteigend nach fehlender (nicht erfasster) Zeit sortiert.
 */
function buildSuggestions(activities, bookedByKey) {
  return activities
    .filter((a) => a.times.length > 0)
    .map((a) => {
      const times = [...a.times].sort();
      const est = estimateWork(times);
      const bookedSeconds = roundStep(bookedByKey[a.issueKey] || 0);
      const missingSeconds = Math.max(0, roundStep(est.seconds - bookedSeconds));
      return {
        ...a,
        times,
        count: times.length,
        first: times[0],
        last: times[times.length - 1],
        sessions: est.sessions,
        estimatedSeconds: est.seconds,
        bookedSeconds,
        missingSeconds,
        // Vorschlag zum Buchen: fehlende Zeit, sonst 15 Minuten
        suggestedSeconds: missingSeconds > 0 ? missingSeconds : MIN_SESSION,
      };
    })
    .sort((a, b) => b.missingSeconds - a.missingSeconds || b.count - a.count || a.first.localeCompare(b.first));
}

/** Ende der letzten Buchung eines Tages (HH:MM, auf 5 Minuten) als Startzeit-Vorschlag, sonst 08:00 */
function nextStartTime(worklogs) {
  let end = 8 * 60;
  for (const w of worklogs) {
    if (!w.startTime) continue;
    end = Math.max(end, toMin(w.startTime) + Math.round(w.seconds / 60));
  }
  end = Math.min(Math.ceil(end / 5) * 5, 23 * 60 + 55);
  return `${String(Math.floor(end / 60)).padStart(2, '0')}:${String(end % 60).padStart(2, '0')}`;
}

module.exports = { buildSuggestions, nextStartTime, estimateWork, roundStep };
