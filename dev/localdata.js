// Lokaler Test: echte Daten für den Jira-Benutzer aus .env, ohne Forge. Ausgabe dev/data-*.json (nicht im Git).
const fs = require('fs');
const { fetchUserWorklogs, fetchUserSchedule } = require('../src/lib/tempo');
const { absencesByDay, holidaysByDay } = require('../src/lib/absences');
const { buildSuggestions } = require('../src/lib/suggest');
const { fetchUsers, fetchWorktime, fetchAbsenceRows } = require('../src/lib/timebutler');
const { aggregateRange } = require('../src/lib/aggregate');
const { berlinToday, dayRange } = require('../src/lib/dates');
const cfg = require('./env').loadEnv();
const auth = cfg.jiraAuth;
const J = (p, o = {}) => fetch(`${cfg.jiraUrl}${p}`, { ...o, headers: { Authorization: auth, Accept: 'application/json', 'Content-Type': 'application/json' } }).then((r) => r.json());
(async () => {
  const mode = process.argv[2] || 'last7'; const flexDays = Number(process.argv[3]) || 14; const weekends = process.argv[4] || 'all';
  const me = await J('/rest/api/3/myself');
  const days = dayRange(mode, berlinToday(), flexDays);
  const users = await fetchUsers(fetch, cfg.timebutlerKey);
  const tb = users.find((u) => u.email === (me.emailAddress || '').toLowerCase()) || users.find((u) => `${u.firstName} ${u.lastName}` === me.displayName);
  const months = [...new Set(days.map((d) => d.slice(0, 7)))];
  const [wl, ...tbm] = await Promise.all([
    fetchUserWorklogs(fetch, cfg.tempoToken, me.accountId, days[0], days[days.length - 1]),
    ...months.map((m) => fetchWorktime(fetch, cfg.timebutlerKey, tb.id, +m.slice(0, 4), +m.slice(5, 7))),
  ]);
  const sched = await fetchUserSchedule(fetch, cfg.tempoToken, me.accountId, days[0], days[days.length - 1]);
  const absRows = (await Promise.all([...new Set(days.map((d) => d.slice(0, 4)))].map((y) => fetchAbsenceRows(fetch, cfg.timebutlerKey, tb.id, +y)))).flat();
  const absences = { ...absencesByDay(absRows, tb.id, new Set(days)), ...holidaysByDay(sched) };
  const ids = [...new Set(wl.map((w) => w.issueId))];
  const s = ids.length ? await J('/rest/api/3/search/jql', { method: 'POST', body: JSON.stringify({ jql: `id in (${ids.join(',')})`, fields: ['summary', 'project'], maxResults: 100 }) }) : { issues: [] };
  const m = Object.fromEntries(s.issues.map((i) => [i.id, i]));
  const enr = wl.map((w) => { const i = m[w.issueId]; return { id: w.id, startTime: w.startTime, description: w.description, date: w.date, seconds: w.seconds, issueKey: i ? i.key : '#' + w.issueId, issueSummary: i ? i.fields.summary : '?', projectKey: i ? i.fields.project.key : '?', projectName: i ? i.fields.project.name : '?' }; });
  const data = { ...aggregateRange(days, enr, tbm.flat(), { low: 80, high: 120 }, weekends, absences), mode, flexDays, weekends, tbUser: { name: tb.firstName + ' ' + tb.lastName, via: 'E-Mail' } };
  fs.writeFileSync(`dev/data-${mode}${weekends === 'all' ? '' : '-' + weekends}.json`, JSON.stringify(data, null, 1));
  console.log(mode, 'TB-User via', users.find((u) => u.email === (me.emailAddress || '').toLowerCase()) ? 'E-Mail' : 'Name', '| worklogs', wl.length, '| totals', JSON.stringify(data.totals));
  console.log(data.days.map((d) => `${d.weekday} ${d.date} TB ${d.tbHours} Jira ${d.jiraHours} ${d.quota ?? '-'}% ${d.status}`).join('\n'));
})().catch((e) => { console.error(e); process.exit(1); });
