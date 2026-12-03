'use strict';

// Jahresauswertung: Timebutler-Arbeitszeit gegen Jira-Stunden in Tickets, die ein JQL-Kriterium
// erfüllen (z. B. „bezahlte Kundentickets“), je Monat oder Quartal. Reine Funktionen, unit-getestet.

const MAX_CRITERIA = 10;
const round2 = (x) => Math.round(x * 100) / 100;
const pct = (a, b) => (b > 0 ? Math.round((a / b) * 100) : null);

/** JQL ohne ORDER BY (wird mit „AND id in (…)“ kombiniert) */
function cleanJql(jql) {
  return String(jql || '').replace(/\s+order\s+by\s+[\s\S]*$/i, '').trim();
}

/** Admin-Eingabe prüfen: [{id, label, jql}] */
function normalizeCriteria(list) {
  if (!Array.isArray(list)) throw new Error('Kriterien: Liste erwartet.');
  if (list.length > MAX_CRITERIA) throw new Error(`Höchstens ${MAX_CRITERIA} Kriterien.`);
  const seen = new Set();
  return list.map((c, i) => {
    const label = String((c && c.label) || '').trim().slice(0, 60);
    const jql = cleanJql(c && c.jql).slice(0, 2000);
    if (!label) throw new Error(`Kriterium ${i + 1}: Bezeichnung fehlt.`);
    if (!jql) throw new Error(`Kriterium „${label}“: JQL fehlt.`);
    let id = String((c && c.id) || '');
    if (!/^[a-z0-9]{1,16}$/.test(id) || seen.has(id)) {
      do { id = `c${Math.random().toString(36).slice(2, 10)}`; } while (seen.has(id));
    }
    seen.add(id);
    return { id, label, jql };
  });
}

/** JQL, die von den gegebenen Ticket-Ids die passenden liefert */
function matchJql(criterionJql, ids) {
  return `(${cleanJql(criterionJql)}) AND id in (${ids.join(',')})`;
}

/**
 * @param {{key,label,from,to,partial}[]} buckets
 * @param {{date, seconds, match:boolean}[]} worklogs  Tempo-Buchungen; match = Ticket erfüllt das Kriterium
 * @param {{date, seconds}[]} worktimes  Timebutler
 */
function aggregateYear(buckets, worklogs, worktimes) {
  const rows = buckets.map((b) => ({ ...b, tb: 0, jira: 0, crit: 0 }));
  const find = (date) => rows.find((r) => date >= r.from && date <= r.to);
  for (const w of worktimes) { const r = find(w.date); if (r) r.tb += w.seconds; }
  for (const w of worklogs) {
    const r = find(w.date);
    if (!r) continue;
    r.jira += w.seconds;
    if (w.match) r.crit += w.seconds;
  }
  const t = { tb: 0, jira: 0, crit: 0 };
  const out = rows.map((r) => {
    t.tb += r.tb; t.jira += r.jira; t.crit += r.crit;
    return {
      key: r.key, label: r.label, from: r.from, to: r.to, partial: r.partial,
      tbHours: round2(r.tb / 3600), jiraHours: round2(r.jira / 3600), critHours: round2(r.crit / 3600),
      critShare: pct(r.crit, r.tb), // Kriterium an der Arbeitszeit
      jiraShare: pct(r.jira, r.tb), // Buchungsquote
      critOfJira: pct(r.crit, r.jira), // Kriterium an den Jira-Stunden
    };
  });
  return {
    buckets: out,
    totals: {
      tbHours: round2(t.tb / 3600), jiraHours: round2(t.jira / 3600), critHours: round2(t.crit / 3600),
      critShare: pct(t.crit, t.tb), jiraShare: pct(t.jira, t.tb), critOfJira: pct(t.crit, t.jira),
    },
  };
}

module.exports = { MAX_CRITERIA, cleanJql, normalizeCriteria, matchJql, aggregateYear };
