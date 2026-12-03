'use strict';

const { weekday, isWeekend } = require('./dates');

/**
 * Wochenend-Behandlung:
 *  "all"       alle Tage
 *  "skip"      Sa/So immer auslassen (vor der Berechnung, zählen also auch nicht in die Summe)
 *  "skipEmpty" Sa/So nur auslassen, wenn weder Timebutler- noch Jira-Zeit gebucht ist
 */
function aggregateRange(days, worklogs, worktimes, thresholds, weekends = 'all', absences = {}) {
  const effDays = weekends === 'skip' ? days.filter((d) => !isWeekend(d)) : days;
  const r = aggregate(effDays, worklogs, worktimes, thresholds, absences);
  if (weekends === 'skipEmpty') {
    r.days = r.days.filter((d) => !(isWeekend(d.date) && d.tbHours === 0 && d.jiraHours === 0));
  }
  return r;
}

const round2 = (x) => Math.round(x * 100) / 100;

/** {dimId: {wert: sek}} -> {dimId: [{value, hours}]} (value null = ohne Wert), größter Anteil zuerst */
function dimsOut(dims) {
  const out = {};
  for (const [id, m] of Object.entries(dims)) {
    out[id] = Object.entries(m).sort((a, b) => b[1] - a[1]).map(([v, sec]) => ({ value: v === '' ? null : v, hours: round2(sec / 3600) }));
  }
  return out;
}

/**
 * Reine Berechnung (unit-getestet).
 * @param {string[]} days            YYYY-MM-DD, aufsteigend
 * @param {{date,seconds,issueKey,issueSummary,projectKey,projectName,dims}[]} worklogs  Tempo; dims = {dimId: [[wert, sek]]}
 * @param {{date,seconds}[]} worktimes  Timebutler
 * @param {{low:number, high:number}} thresholds  Prozent, z. B. 80 / 120
 */
function aggregate(days, worklogs, worktimes, thresholds, absences = {}) {
  const daySet = new Set(days);
  const tb = {};
  const jira = {};
  const seg = {};
  for (const d of days) { tb[d] = 0; jira[d] = 0; seg[d] = {}; }

  for (const w of worktimes) {
    if (daySet.has(w.date)) tb[w.date] += w.seconds;
  }
  for (const w of worklogs) {
    if (!daySet.has(w.date)) continue;
    jira[w.date] += w.seconds;
    const s = seg[w.date][w.issueKey] || (seg[w.date][w.issueKey] = {
      issueKey: w.issueKey, issueSummary: w.issueSummary,
      projectKey: w.projectKey, projectName: w.projectName,
      seconds: 0, dims: {}, worklogs: [],
    });
    s.seconds += w.seconds;
    // Dimensionen: je Dimension Sekunden je Wert ("" = ohne Wert)
    for (const [dimId, parts] of Object.entries(w.dims || {})) {
      const m = s.dims[dimId] || (s.dims[dimId] = {});
      for (const [value, sec] of parts) m[value == null ? '' : value] = (m[value == null ? '' : value] || 0) + sec;
    }
    if (w.id) {
      s.worklogs.push({ id: w.id, seconds: w.seconds, startTime: w.startTime || null, description: w.description || '' });
    }
  }

  let tbTotal = 0;
  let jiraTotal = 0;
  let jiraOnTbDays = 0;
  const out = days.map((date) => {
    const tbH = tb[date] / 3600;
    const jiraH = jira[date] / 3600;
    tbTotal += tbH;
    jiraTotal += jiraH;
    let quota = null;
    let status = 'none'; // keine Timebutler-Zeit (Wochenende, Urlaub, Zukunft)
    if (tb[date] > 0) {
      jiraOnTbDays += jiraH;
      quota = (jira[date] / tb[date]) * 100;
      status = quota < thresholds.low ? 'low' : quota > thresholds.high ? 'high' : 'ok';
    } else if (jira[date] > 0) {
      status = 'nobase'; // Jira-Buchung ohne Timebutler-Zeit
    } else if (absences[date] && absences[date].kind !== 'work') {
      status = 'absent'; // Dienstreise o. Ä. ist Arbeitszeit, keine Abwesenheit
    }
    return {
      date,
      weekday: weekday(date),
      tbHours: round2(tbH),
      jiraHours: round2(jiraH),
      quota: quota === null ? null : Math.round(quota),
      status,
      absence: absences[date] || null,
      // fehlende Stunden bis zur unteren Schwelle bzw. bis 100 %
      gapLow: round2(Math.max(0, (tbH * thresholds.low) / 100 - jiraH)),
      gapFull: round2(Math.max(0, tbH - jiraH)),
      segments: Object.values(seg[date])
        .sort((a, b) => b.seconds - a.seconds)
        .map((s) => ({ ...s, hours: round2(s.seconds / 3600), dims: dimsOut(s.dims) })),
    };
  });

  return {
    days: out,
    totals: {
      tbHours: round2(tbTotal),
      jiraHours: round2(jiraTotal),
      // Gesamtfaktor: alle Jira-Stunden im Zeitraum / Timebutler-Stunden
      quota: tbTotal > 0 ? Math.round((jiraTotal / tbTotal) * 100) : null,
    },
    thresholds,
  };
}

module.exports = { aggregate, aggregateRange };
