// Lokaler Test der Vorschläge (gleiche Logik wie dayActivities im Resolver)
const fs = require('fs');
const { buildSuggestions } = require('../src/lib/suggest');
const cfg = require('./env').loadEnv();
const auth = cfg.jiraAuth;
const date = process.argv[2] || '2026-12-02';
const fmt = new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
const loc = (iso) => { const p = Object.fromEntries(fmt.formatToParts(new Date(iso)).map((x) => [x.type, x.value])); return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` }; };
(async () => {
  const me = await (await fetch(`${cfg.jiraUrl}/rest/api/3/myself`, { headers: { Authorization: auth } })).json();
  const next = new Date(Date.parse(date) + 86400000).toISOString().slice(0, 10);
  const r = await (await fetch(`${cfg.jiraUrl}/rest/api/3/search/jql`, { method: 'POST', headers: { Authorization: auth, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ jql: `issue in updatedBy("${me.accountId}", "${date}", "${next}") ORDER BY updated DESC`, fields: ['summary', 'project', 'comment'], expand: 'changelog', maxResults: 50 }) })).json();
  const acts = r.issues.map((is) => {
    const t = new Set(); let comments = 0;
    for (const h of is.changelog.histories) if (h.author && h.author.accountId === me.accountId) { const l = loc(h.created); if (l.date === date) t.add(l.time); }
    for (const c of is.fields.comment.comments) if (c.author.accountId === me.accountId) { const l = loc(c.created); if (l.date === date) { t.add(l.time); comments++; } }
    return { issueKey: is.key, summary: is.fields.summary, times: [...t], comments };
  });
  const s = buildSuggestions(acts, {});
  console.log(`${r.issues.length} Tickets mit Aktivität am ${date}`);
  for (const x of s.slice(0, 10)) console.log(x.issueKey.padEnd(10), String(x.count).padStart(3), x.first, x.last, `fehlt ${x.missingSeconds / 60} min`, x.summary.slice(0, 50));
})();
