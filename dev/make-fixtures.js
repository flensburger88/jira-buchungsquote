// Erzeugt fiktive Beispieldaten für die lokale Vorschau (dev/gadget.html). Keine echten Personen/Tickets.
const fs = require('fs');
const path = require('path');
const { aggregateRange } = require('../src/lib/aggregate');
const { dayRange } = require('../src/lib/dates');

const TICKETS = [
  ['DEV-101', 'Login-Seite überarbeiten', 'DEV', 'Entwicklung'],
  ['DEV-117', 'Export als CSV', 'DEV', 'Entwicklung'],
  ['DEV-123', 'Performance der Suche verbessern', 'DEV', 'Entwicklung'],
  ['DEV-130', 'Refactoring Datenzugriff', 'DEV', 'Entwicklung'],
  ['OPS-12', 'Backup-Monitoring einrichten', 'OPS', 'Betrieb'],
  ['OPS-15', 'Zertifikate erneuern', 'OPS', 'Betrieb'],
  ['SUP-201', 'Kundenanfrage: Fehler beim Import', 'SUP', 'Support'],
  ['SUP-207', 'Rückfrage zur Abrechnung', 'SUP', 'Support'],
  ['ORG-3', 'Weekly', 'ORG', 'Organisation'],
  ['ORG-8', 'Schulung neue Kollegen', 'ORG', 'Organisation'],
];

// deterministischer Zufall, damit die Vorschau stabil bleibt
let seed = 7;
const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
const hhmm = (min) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

function build(mode, today, days, weekends, absences, live = 0) {
  const range = dayRange(mode, today, days);
  const worklogs = [];
  const worktimes = [];
  let id = 1000;
  for (const date of range) {
    const dow = new Date(`${date}T12:00:00Z`).getUTCDay();
    const weekend = dow === 0 || dow === 6;
    if (absences[date] && absences[date].kind === 'absent') continue;
    if (weekend && rnd() > 0.15) continue;
    const tb = weekend ? 0 : Math.round((6.5 + rnd() * 2.5) * 12) * 300;
    if (tb) worktimes.push({ date, seconds: tb });
    // Quote je Tag zwischen etwa 60 % und 140 %
    let left = weekend ? 2 * 3600 : Math.round((tb * (0.6 + rnd() * 0.8)) / 900) * 900;
    let start = 8 * 60;
    while (left > 0) {
      const t = TICKETS[Math.floor(rnd() * TICKETS.length)];
      const sec = Math.min(left, (1 + Math.floor(rnd() * 8)) * 900);
      worklogs.push({
        id: id++, date, startTime: hhmm(start), seconds: sec, description: 'Beispielbuchung',
        issueKey: t[0], issueSummary: t[1], projectKey: t[2], projectName: t[3],
      });
      start += sec / 60;
      left -= sec;
    }
  }
  const r = { ...aggregateRange(range, worklogs, worktimes, { low: 80, high: 120 }, weekends, absences), mode, flexDays: days, weekends };
  if (live) {
    // Heute läuft die Stempeluhr (fiktiv): Anteil am Timebutler-Balken markieren
    const d = r.days.find((x) => x.date === today);
    if (d && d.tbHours > 0) {
      d.tbLiveHours = Math.min(d.tbHours, live);
      r.live = { date: today, since: '07:40', state: 'RUNNING', tbHours: d.tbHours, jiraHours: d.jiraHours };
    }
  }
  return r;
}

const out = path.join(__dirname, 'fixtures');
fs.mkdirSync(out, { recursive: true });
const today = '2026-12-02';
fs.writeFileSync(path.join(out, 'last7.json'), JSON.stringify(build('last7', today, 7, 'all', {
  '2026-11-30': { label: 'Dienstreise', kind: 'work', half: false },
}, 2.5), null, 1));
fs.writeFileSync(path.join(out, 'flex.json'), JSON.stringify(build('flex', today, 30, 'all', {
  '2026-11-04': { label: 'Fortbildung', kind: 'work', half: false },
  '2026-11-13': { label: 'Abwesend', kind: 'absent', half: false },
  '2026-11-16': { label: 'Urlaub', kind: 'absent', half: false },
  '2026-11-17': { label: 'Urlaub', kind: 'absent', half: false },
}), null, 1));
console.log('Fixtures geschrieben:', fs.readdirSync(out).join(', '));
