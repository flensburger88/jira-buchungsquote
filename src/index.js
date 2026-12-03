'use strict';

const Resolver = require('@forge/resolver').default;
const api = require('@forge/api');
const { kvs } = require('@forge/kvs');
const { route, fetch } = api;
const { aggregateRange } = require('./lib/aggregate');
const { berlinToday, dayRange, addDays, MAX_OFFSET, yearRange, periodBuckets, MAX_YEAR_OFFSET } = require('./lib/dates');
const { normalizeCriteria, matchJql, aggregateYear } = require('./lib/yearly');
const { fetchUserWorklogs, getWorklog, updateWorklog, createWorklog, fetchUserSchedule, fetchAccount, fetchWorkAttributes, checkToken } = require('./lib/tempo');
const { DEFAULT_DIMENSIONS, normalizeDimensions, jiraFieldsFor, needsAccounts, dimValues, dimColors } = require('./lib/dimensions');
const { fetchUsers, fetchWorktime, fetchAbsenceRows, fetchClock, liveWorktime } = require('./lib/timebutler');
const { absencesByDay, holidaysByDay } = require('./lib/absences');
const { buildSuggestions, nextStartTime } = require('./lib/suggest');

const DEFAULTS = { low: 80, high: 120, cacheMinutes: 5, mapping: {}, cacheVersion: 1, dimensions: DEFAULT_DIMENSIONS, yearly: { enabled: false, criteria: [] } };
const TIMEOUT_MS = 12000;
const ADMIN_GROUPS = new Set(['jira-administrators', 'site-admins', 'org-admins', 'administrators']);

// ---------- Hilfsfunktionen ----------

function withTimeout(promise, label) {
  let t;
  const timeout = new Promise((_, rej) => { t = setTimeout(() => rej(new Error(`${label}: Zeitüberschreitung`)), TIMEOUT_MS); });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(t));
}

async function getSettings() {
  return { ...DEFAULTS, ...((await kvs.get('settings')) || {}) };
}

async function getSecrets() {
  const [tempoToken, tbApiKey] = await Promise.all([kvs.getSecret('tempoToken'), kvs.getSecret('tbApiKey')]);
  return { tempoToken, tbApiKey };
}

const hint = (s) => (s ? `••••${String(s).slice(-4)}` : null);

async function jiraJson(res, label) {
  if (!res.ok) throw new Error(`${label}: HTTP ${res.status}`);
  return res.json();
}

async function getTbUsers(tbApiKey) {
  const cached = await kvs.get('tbUsers');
  if (cached && Date.now() - cached.ts < 60 * 60 * 1000) return cached.users;
  const users = await withTimeout(fetchUsers(fetch, tbApiKey), 'Timebutler-Nutzer');
  await kvs.set('tbUsers', { ts: Date.now(), users });
  return users;
}

/** Jira-accountId -> Timebutler-Nutzer: manuelle Zuordnung, sonst E-Mail, sonst Anzeigename. */
async function resolveTbUser(accountId, tbApiKey, settings) {
  const users = await getTbUsers(tbApiKey);
  const manual = settings.mapping && settings.mapping[accountId];
  if (manual) {
    const u = users.find((x) => x.id === String(manual));
    if (u) return { ...u, via: 'Zuordnung' };
  }
  const jiraUser = await jiraJson(
    await api.asApp().requestJira(route`/rest/api/3/user?accountId=${accountId}`), 'Jira-Nutzer');
  const email = (jiraUser.emailAddress || '').toLowerCase();
  if (email) {
    const u = users.find((x) => x.email === email && !x.locked) || users.find((x) => x.email === email);
    if (u) return { ...u, via: 'E-Mail' };
  }
  const name = (jiraUser.displayName || '').trim().toLowerCase();
  const byName = users.filter((x) => `${x.firstName} ${x.lastName}`.trim().toLowerCase() === name);
  if (byName.length === 1) return { ...byName[0], via: 'Name' };
  return null;
}

/** Issue-Ids -> {key, summary, projectKey, projectName, fields} (fields = Rohfelder für die Dimensionen) */
async function lookupIssues(ids, extraFields = []) {
  const map = {};
  const unique = [...new Set(ids.filter(Boolean))];
  for (let i = 0; i < unique.length; i += 100) {
    const chunk = unique.slice(i, i + 100);
    const res = await api.asApp().requestJira(route`/rest/api/3/search/jql`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ jql: `id in (${chunk.join(',')})`, fields: [...new Set(['summary', 'project', ...extraFields])], maxResults: 100 }),
    });
    const data = await jiraJson(res, 'Jira-Suche');
    for (const is of data.issues || []) {
      map[is.id] = {
        key: is.key,
        summary: is.fields.summary,
        projectKey: is.fields.project.key,
        projectName: is.fields.project.name,
        fields: is.fields,
      };
    }
  }
  return map;
}

/** Tempo-Account-Keys -> {name, customer}, 1 h im KVS zwischengespeichert */
async function lookupAccounts(keys, tempoToken) {
  const unique = [...new Set(keys.filter(Boolean))];
  if (!unique.length) return {};
  const cached = (await kvs.get('tempoAccounts')) || { ts: 0, map: {} };
  const fresh = Date.now() - cached.ts < 60 * 60 * 1000;
  const map = fresh ? { ...cached.map } : {};
  const missing = unique.filter((k) => !(k in map));
  if (!missing.length) return map;
  const names = await Promise.all(missing.map((k) => fetchAccount(fetch, tempoToken, k).catch(() => null)));
  missing.forEach((k, i) => { map[k] = names[i]; });
  await kvs.set('tempoAccounts', { ts: fresh ? cached.ts : Date.now(), map });
  return map;
}

async function loadData(accountId, opts, settings, secrets) {
  const today = berlinToday();
  const days = dayRange(opts.mode, today, opts.days, opts.offset);
  const from = days[0];
  const to = days[days.length - 1];

  const tbUser = await resolveTbUser(accountId, secrets.tbApiKey, settings);
  if (!tbUser) {
    throw new Error('Kein Timebutler-Konto zu deinem Jira-Benutzer gefunden. Ein Admin kann die Zuordnung in den App-Einstellungen hinterlegen.');
  }

  const months = [...new Set(days.map((d) => d.slice(0, 7)))];
  const years = [...new Set(days.map((d) => d.slice(0, 4)))];
  const [worklogs, schedule, absenceRows, clock, ...tbMonths] = await Promise.all([
    withTimeout(fetchUserWorklogs(fetch, secrets.tempoToken, accountId, from, to), 'Tempo'),
    // Feiertage/Abwesenheiten sind Zusatzinfo: Fehler hier dürfen das Gadget nicht blockieren
    withTimeout(fetchUserSchedule(fetch, secrets.tempoToken, accountId, from, to), 'Tempo-Arbeitsplan')
      .catch((e) => { console.warn('schedule', e.message); return []; }),
    Promise.all(years.map((y) => withTimeout(fetchAbsenceRows(fetch, secrets.tbApiKey, tbUser.id, Number(y)), 'Timebutler-Abwesenheiten')))
      .then((r) => r.flat())
      .catch((e) => { console.warn('absences', e.message); return []; }),
    // Laufende Stempeluhr (nur lesend), nur wenn heute im Zeitraum liegt
    days.includes(today)
      ? withTimeout(fetchClock(fetch, secrets.tbApiKey, tbUser.id), 'Timebutler-Stempeluhr')
        .catch((e) => { console.warn('timeclock', e.message); return null; })
      : null,
    ...months.map((ym) => withTimeout(
      fetchWorktime(fetch, secrets.tbApiKey, tbUser.id, Number(ym.slice(0, 4)), Number(ym.slice(5, 7))),
      'Timebutler')),
  ]);
  // Datensparsam: nur neutrale Bezeichnungen; Feiertage haben Vorrang
  const absences = { ...absencesByDay(absenceRows, tbUser.id, new Set(days)), ...holidaysByDay(schedule) };

  const dims = settings.dimensions || [];
  const [issues, accounts] = await Promise.all([
    withTimeout(lookupIssues(worklogs.map((w) => w.issueId), jiraFieldsFor(dims)), 'Jira-Issues'),
    needsAccounts(dims)
      ? withTimeout(lookupAccounts(worklogs.map((w) => w.attributes && w.attributes._Account_), secrets.tempoToken), 'Tempo-Accounts')
        .catch((e) => { console.warn('accounts', e.message); return {}; })
      : {},
  ]);
  const enriched = worklogs.map((w) => {
    const is = issues[w.issueId] || { key: `#${w.issueId}`, summary: '(kein Zugriff)', projectKey: '?', projectName: 'Unbekannt', fields: null };
    return {
      id: w.id, startTime: w.startTime, description: w.description, date: w.date, seconds: w.seconds,
      issueKey: is.key, issueSummary: is.summary, projectKey: is.projectKey, projectName: is.projectName,
      dims: Object.fromEntries(dims.map((d) => [d.id, dimValues(d, w, is.fields, accounts)])),
    };
  });

  // „Jetzt“: die laufende Stempeluhr zählt als Timebutler-Zeit von heute
  const live = liveWorktime(clock, today);
  const worktimes = tbMonths.flat();
  if (live) worktimes.push({ date: today, seconds: live.seconds });
  const result = aggregateRange(days, enriched, worktimes, { low: settings.low, high: settings.high }, opts.weekends, absences);
  if (live) {
    const d = result.days.find((x) => x.date === today);
    if (d) {
      d.tbLiveHours = Math.round((live.seconds / 3600) * 100) / 100;
      result.live = { date: today, since: live.since, state: live.state, tbHours: d.tbHours, jiraHours: d.jiraHours };
    }
  }
  // Für die Anzeige: nur Id, Bezeichnung und feste Farben (Quelle bleibt auf dem Server)
  result.dimensions = dims.map((d) => ({ id: d.id, label: d.label, colors: dimColors(d) }));
  return { ...result, mode: opts.mode, flexDays: opts.days, offset: opts.offset, weekends: opts.weekends, from, to, tbUser: { name: `${tbUser.firstName} ${tbUser.lastName}`, via: tbUser.via } };
}

/** Darf der Nutzer auf diesem Ticket Zeit buchen? (asApp-Abfrage für genau diesen Nutzer) */
async function canWorkOn(accountId, issueKey) {
  const res = await api.asApp().requestJira(
    route`/rest/api/3/user/permission/search?accountId=${accountId}&permissions=BROWSE_PROJECTS,WORK_ON_ISSUES&issueKey=${issueKey}`);
  if (!res.ok) {
    console.error('permission/search', res.status, (await res.text()).slice(0, 200));
    return false;
  }
  const users = await res.json();
  return Array.isArray(users) && users.some((u) => u.accountId === accountId);
}

async function issueInfo(key) {
  const res = await api.asApp().requestJira(route`/rest/api/3/issue/${key}?fields=summary,project`);
  if (res.status === 404) throw new Error(`Ticket ${key} nicht gefunden.`);
  const is = await jiraJson(res, 'Jira-Ticket');
  return { id: is.id, key: is.key, summary: is.fields.summary, projectKey: is.fields.project.key, projectName: is.fields.project.name };
}

async function bumpUserCache(accountId) {
  await kvs.set(`uver:${accountId}`, ((await kvs.get(`uver:${accountId}`)) || 0) + 1);
}

const isYmd = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || ''));

const berlinParts = new Intl.DateTimeFormat('de-DE', {
  timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
});
function toBerlin(iso) {
  const p = Object.fromEntries(berlinParts.formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour === '24' ? '00' : p.hour}:${p.minute}` };
}

/** Eigene Jira-Aktivität eines Tages (Änderungen + Kommentare) als Uhrzeiten je Ticket */
async function dayActivities(accountId, date) {
  const res = await api.asApp().requestJira(route`/rest/api/3/search/jql`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      jql: `issue in updatedBy("${accountId}", "${date}", "${addDays(date, 1)}") ORDER BY updated DESC`,
      fields: ['summary', 'project', 'comment'],
      expand: 'changelog',
      maxResults: 50,
    }),
  });
  const data = await jiraJson(res, 'Jira-Aktivität');
  return (data.issues || []).map((is) => {
    const times = new Set();
    for (const h of (is.changelog && is.changelog.histories) || []) {
      if (h.author && h.author.accountId === accountId) {
        const l = toBerlin(h.created);
        if (l.date === date) times.add(l.time);
      }
    }
    let comments = 0;
    for (const c of (is.fields.comment && is.fields.comment.comments) || []) {
      if (c.author && c.author.accountId === accountId) {
        const l = toBerlin(c.created);
        if (l.date === date) { times.add(l.time); comments++; }
      }
    }
    return {
      issueId: is.id, issueKey: is.key, summary: is.fields.summary,
      projectKey: is.fields.project.key, projectName: is.fields.project.name,
      times: [...times], comments,
    };
  });
}

async function isJiraAdmin(accountId) {
  if (!accountId) return false;
  // Zusätzlich zur Forge-Sichtbarkeit der Admin-Seite (nur Jira-Admins): Mitgliedschaft in einer
  // Admin-Gruppe prüfen. permissions/check ist für Forge-Apps gesperrt, asUser bräuchte eine Nutzerzustimmung.
  const res = await api.asApp().requestJira(route`/rest/api/3/user/groups?accountId=${accountId}`);
  if (!res.ok) {
    console.error('user/groups', res.status, await res.text());
    return false;
  }
  const groups = (await res.json()).map((g) => g.name);
  return groups.some((g) => ADMIN_GROUPS.has(g) || /^jira-admins-/.test(g));
}

// ---------- Jahresauswertung ----------

/** Welche der Ticket-Ids erfüllen das JQL-Kriterium? (asApp; liefert nur Ids aus den eigenen Buchungen) */
async function matchingIssueIds(ids, jql) {
  const unique = [...new Set(ids.filter(Boolean).map(String))];
  const chunks = [];
  for (let i = 0; i < unique.length; i += 100) chunks.push(unique.slice(i, i + 100));
  const found = new Set();
  // höchstens 4 Suchen gleichzeitig
  for (let i = 0; i < chunks.length; i += 4) {
    await Promise.all(chunks.slice(i, i + 4).map(async (chunk) => {
      const res = await api.asApp().requestJira(route`/rest/api/3/search/jql`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ jql: matchJql(jql, chunk), fields: ['id'], maxResults: 100 }),
      });
      if (res.status === 400) {
        const t = await res.text();
        let m = t.slice(0, 200);
        try { m = (JSON.parse(t).errorMessages || []).join(' ') || m; } catch (e) { /* kein JSON */ }
        throw new Error(`Das JQL-Kriterium ist ungültig: ${m}`);
      }
      const data = await jiraJson(res, 'Jira-Suche (Kriterium)');
      for (const is of data.issues || []) found.add(String(is.id));
    }));
  }
  return found;
}

async function loadYearData(accountId, opts, crit, secrets, settings) {
  const today = berlinToday();
  const { from, to } = yearRange(opts.mode, today, opts.offset);
  const buckets = periodBuckets(from, to, opts.group);
  const tbUser = await resolveTbUser(accountId, secrets.tbApiKey, settings);
  if (!tbUser) throw new Error('Kein Timebutler-Konto zu deinem Jira-Benutzer gefunden. Ein Admin kann die Zuordnung in den App-Einstellungen hinterlegen.');
  const months = periodBuckets(from, to, 'month').map((b) => b.key);
  const [worklogs, clock, ...tbMonths] = await Promise.all([
    withTimeout(fetchUserWorklogs(fetch, secrets.tempoToken, accountId, from, to), 'Tempo'),
    to === today
      ? withTimeout(fetchClock(fetch, secrets.tbApiKey, tbUser.id), 'Timebutler-Stempeluhr').catch(() => null)
      : null,
    ...months.map((ym) => withTimeout(
      fetchWorktime(fetch, secrets.tbApiKey, tbUser.id, Number(ym.slice(0, 4)), Number(ym.slice(5, 7))), 'Timebutler')),
  ]);
  const match = await withTimeout(matchingIssueIds(worklogs.map((w) => w.issueId), crit.jql), 'Jira-Suche (Kriterium)');
  const worktimes = tbMonths.flat();
  const live = liveWorktime(clock, today);
  if (live) worktimes.push({ date: today, seconds: live.seconds });
  const result = aggregateYear(buckets, worklogs.map((w) => ({ date: w.date, seconds: w.seconds, match: match.has(String(w.issueId)) })), worktimes);
  return {
    ...result, mode: opts.mode, group: opts.group, offset: opts.offset, from, to,
    criterion: { id: crit.id, label: crit.label }, thresholds: { low: settings.low, high: settings.high },
  };
}

// ---------- Gadget-Resolver (jeder Nutzer, nur eigene Daten) ----------

const gadget = new Resolver();

/** Jahresauswertung: freigeschaltet? und welche Kriterien gibt es (ohne JQL) */
gadget.define('getYearConfig', async () => {
  try {
    const y = (await getSettings()).yearly || {};
    return { ok: true, enabled: Boolean(y.enabled), criteria: (y.criteria || []).map((c) => ({ id: c.id, label: c.label })) };
  } catch (e) {
    return { ok: false, error: e.message || String(e) };
  }
});

gadget.define('getYearData', async ({ payload, context }) => {
  const accountId = context.accountId; // Datenschutz: nur aus dem Kontext
  if (!accountId) return { ok: false, error: 'Nicht angemeldet.' };
  const p = payload || {};
  const opts = {
    mode: p.mode === 'calendar' ? 'calendar' : 'rolling',
    group: p.group === 'quarter' ? 'quarter' : 'month',
    offset: Math.min(Math.max(Math.round(Number(p.offset)) || 0, 0), MAX_YEAR_OFFSET),
  };
  try {
    const settings = await getSettings();
    const y = settings.yearly || {};
    if (!y.enabled) return { ok: false, disabled: true, error: 'Die Jahresauswertung ist nicht freigeschaltet. Ein Jira-Admin kann sie unter „Buchungsquote – Einstellungen“ aktivieren.' };
    const criteria = y.criteria || [];
    const crit = criteria.find((c) => c.id === p.criterion) || criteria[0];
    if (!crit) return { ok: false, error: 'Es ist noch kein Kriterium (JQL) definiert. Ein Jira-Admin legt es unter „Buchungsquote – Einstellungen“ an.' };
    const secrets = await getSecrets();
    if (!secrets.tempoToken || !secrets.tbApiKey) return { ok: false, error: 'Die App ist noch nicht eingerichtet (Tempo-Token / Timebutler-Key fehlen).' };
    const cacheKey = `ycache:${accountId}:${opts.mode}:${opts.group}:${opts.offset}:${crit.id}`;
    const userVer = (await kvs.get(`uver:${accountId}`)) || 0;
    // Jahresdaten sind teuer: mindestens 30 Minuten zwischenspeichern („Aktualisieren“ umgeht das)
    const maxAge = Math.max(30, Number(settings.cacheMinutes) || 0) * 60 * 1000;
    if (!p.force) {
      const c = await kvs.get(cacheKey);
      if (c && c.ver === settings.cacheVersion && c.uver === userVer && c.today === berlinToday() && Date.now() - c.ts < maxAge) {
        return { ok: true, data: c.data, cachedAt: c.ts, fromCache: true };
      }
    }
    const data = await loadYearData(accountId, opts, crit, secrets, settings);
    const ts = Date.now();
    await kvs.set(cacheKey, { ts, ver: settings.cacheVersion, uver: userVer, today: berlinToday(), data });
    return { ok: true, data, cachedAt: ts, fromCache: false };
  } catch (e) {
    console.error('getYearData', e);
    return { ok: false, error: e.message || String(e) };
  }
});

/** Für die Gadget-Konfiguration: vom Admin freigegebene Gruppierungen */
gadget.define('getDimensions', async () => {
  try {
    const s = await getSettings();
    return { ok: true, dimensions: (s.dimensions || []).map((d) => ({ id: d.id, label: d.label })) };
  } catch (e) {
    return { ok: false, error: e.message || String(e) };
  }
});

gadget.define('getData', async ({ payload, context }) => {
  // Datenschutz: accountId ausschließlich aus dem Forge-Kontext, nie aus dem Payload.
  const accountId = context.accountId;
  if (!accountId) return { ok: false, error: 'Nicht angemeldet.' };
  const p = payload || {};
  const opts = {
    mode: ['last7', 'week', 'month', 'flex'].includes(p.mode) ? p.mode : 'last7',
    days: Math.min(Math.max(Math.round(Number(p.days)) || 14, 1), 62),
    weekends: ['all', 'skip', 'skipEmpty'].includes(p.weekends) ? p.weekends : 'all',
    // Blättern in die Vergangenheit (0 = aktueller Zeitraum)
    offset: Math.min(Math.max(Math.round(Number(p.offset)) || 0, 0), MAX_OFFSET),
  };
  const force = Boolean(p.force);
  try {
    const settings = await getSettings();
    const secrets = await getSecrets();
    if (!secrets.tempoToken || !secrets.tbApiKey) {
      return { ok: false, error: 'Die App ist noch nicht eingerichtet: Ein Jira-Admin muss unter Einstellungen → Apps → „Buchungsquote – Einstellungen“ den Tempo-Token und den Timebutler-API-Key hinterlegen.' };
    }
    const cacheKey = `cache:${accountId}:${opts.mode}:${opts.mode === 'flex' ? opts.days : 0}:${opts.weekends}:${opts.offset}`;
    const userVer = (await kvs.get(`uver:${accountId}`)) || 0;
    const maxAge = Math.max(0, Number(settings.cacheMinutes) || 0) * 60 * 1000;
    if (!force && maxAge > 0) {
      const c = await kvs.get(cacheKey);
      if (c && c.ver === settings.cacheVersion && c.uver === userVer && c.today === berlinToday() && Date.now() - c.ts < maxAge) {
        return { ok: true, data: c.data, cachedAt: c.ts, fromCache: true };
      }
    }
    const data = await loadData(accountId, opts, settings, secrets);
    const ts = Date.now();
    await kvs.set(cacheKey, { ts, ver: settings.cacheVersion, uver: userVer, today: berlinToday(), data });
    return { ok: true, data, cachedAt: ts, fromCache: false };
  } catch (e) {
    console.error('getData', e);
    return { ok: false, error: e.message || String(e) };
  }
});

gadget.define('updateWorklog', async ({ payload, context }) => {
  const accountId = context.accountId;
  if (!accountId) return { ok: false, error: 'Nicht angemeldet.' };
  try {
    const id = String((payload && payload.id) || '');
    const seconds = Math.round(Number(payload && payload.seconds));
    if (!/^\d+$/.test(id)) throw new Error('Ungültige Worklog-ID.');
    if (!(seconds >= 60 && seconds <= 24 * 3600)) throw new Error('Dauer muss zwischen 0:01 und 24:00 liegen.');
    const { tempoToken } = await getSecrets();
    const wl = await withTimeout(getWorklog(fetch, tempoToken, id), 'Tempo');
    // Datenschutz/Sicherheit: nur eigene Worklogs dürfen geändert werden
    if (!wl.author || wl.author.accountId !== accountId) throw new Error('Du kannst nur deine eigenen Buchungen ändern.');
    const changes = { seconds };
    // Verschieben: anderes Datum und/oder anderes Ticket
    if (payload.date && payload.date !== wl.startDate) {
      if (!isYmd(payload.date)) throw new Error('Ungültiges Datum.');
      if (payload.date > berlinToday()) throw new Error('Verschieben in die Zukunft ist nicht vorgesehen.');
      changes.startDate = payload.date;
    }
    if (payload.issueKey) {
      const target = await issueInfo(String(payload.issueKey).trim().toUpperCase());
      if (String(target.id) !== String(wl.issue.id)) {
        if (!(await canWorkOn(accountId, target.key))) throw new Error(`Keine Berechtigung, auf ${target.key} zu buchen.`);
        changes.issueId = Number(target.id);
      }
    }
    const upd = await withTimeout(updateWorklog(fetch, tempoToken, wl, changes), 'Tempo');
    await bumpUserCache(accountId); // Caches dieses Nutzers ungültig machen
    return { ok: true, seconds: upd.timeSpentSeconds, date: upd.startDate };
  } catch (e) {
    console.error('updateWorklog', e);
    return { ok: false, error: e.message || String(e) };
  }
});

gadget.define('createWorklog', async ({ payload, context }) => {
  const accountId = context.accountId;
  if (!accountId) return { ok: false, error: 'Nicht angemeldet.' };
  try {
    const p = payload || {};
    const seconds = Math.round(Number(p.seconds));
    if (!isYmd(p.date)) throw new Error('Ungültiges Datum.');
    if (p.date > berlinToday()) throw new Error('Buchungen in der Zukunft sind hier nicht vorgesehen.');
    if (!/^\d{2}:\d{2}$/.test(String(p.startTime || ''))) throw new Error('Ungültige Startzeit (HH:MM).');
    if (!(seconds >= 60 && seconds <= 24 * 3600)) throw new Error('Dauer muss zwischen 0:01 und 24:00 liegen.');
    const target = await issueInfo(String(p.issueKey || '').trim().toUpperCase());
    if (!(await canWorkOn(accountId, target.key))) throw new Error(`Keine Berechtigung, auf ${target.key} zu buchen.`);
    const { tempoToken } = await getSecrets();
    // authorAccountId immer aus dem Kontext: man kann nur für sich selbst buchen
    const created = await withTimeout(createWorklog(fetch, tempoToken, {
      accountId, issueId: target.id, date: p.date, startTime: p.startTime, seconds,
      description: String(p.description || '').slice(0, 2000),
    }), 'Tempo');
    await bumpUserCache(accountId);
    return { ok: true, id: created.tempoWorklogId, issueKey: target.key };
  } catch (e) {
    console.error('createWorklog', e);
    return { ok: false, error: e.message || String(e) };
  }
});

/** Daten für den Buchen-Dialog: Vorschläge aus eigener Jira-Aktivität, zuletzt gebuchte Tickets, Startzeit */
gadget.define('getBookingContext', async ({ payload, context }) => {
  const accountId = context.accountId;
  if (!accountId) return { ok: false, error: 'Nicht angemeldet.' };
  try {
    const date = String((payload && payload.date) || '');
    if (!isYmd(date)) throw new Error('Ungültiges Datum.');
    const { tempoToken } = await getSecrets();
    const [acts, recentLogs] = await Promise.all([
      withTimeout(dayActivities(accountId, date), 'Jira-Aktivität').catch((e) => { console.warn(e.message); return []; }),
      withTimeout(fetchUserWorklogs(fetch, tempoToken, accountId, addDays(date, -21), date), 'Tempo'),
    ]);
    const dayLogs = recentLogs.filter((w) => w.date === date);
    const issues = await withTimeout(lookupIssues(recentLogs.map((w) => w.issueId)), 'Jira-Issues');
    const bookedByKey = {};
    for (const w of dayLogs) {
      const k = issues[w.issueId] && issues[w.issueId].key;
      if (k) bookedByKey[k] = (bookedByKey[k] || 0) + w.seconds;
    }
    const suggestions = buildSuggestions(acts, bookedByKey).slice(0, 12).map((a) => ({
      issueKey: a.issueKey, summary: a.summary, projectName: a.projectName, count: a.count, comments: a.comments,
      first: a.first, last: a.last, sessions: a.sessions, estimatedSeconds: a.estimatedSeconds,
      bookedSeconds: a.bookedSeconds, missingSeconds: a.missingSeconds, suggestedSeconds: a.suggestedSeconds,
    }));
    // zuletzt gebuchte Tickets der letzten 3 Wochen
    const agg = {};
    for (const w of recentLogs) {
      const is = issues[w.issueId];
      if (!is) continue;
      const a = agg[is.key] || (agg[is.key] = { issueKey: is.key, summary: is.summary, projectName: is.projectName, seconds: 0, lastDate: w.date });
      a.seconds += w.seconds;
      if (w.date > a.lastDate) a.lastDate = w.date;
    }
    const recent = Object.values(agg).sort((a, b) => b.lastDate.localeCompare(a.lastDate) || b.seconds - a.seconds).slice(0, 12);
    return { ok: true, suggestions, recent, startTime: nextStartTime(dayLogs) };
  } catch (e) {
    console.error('getBookingContext', e);
    return { ok: false, error: e.message || String(e) };
  }
});

/** Ticketsuche für Buchen/Verschieben (nur Tickets, auf die der Nutzer buchen darf) */
gadget.define('searchIssues', async ({ payload, context }) => {
  const accountId = context.accountId;
  if (!accountId) return { ok: false, error: 'Nicht angemeldet.' };
  try {
    const q = String((payload && payload.query) || '').trim();
    if (q.length < 2) return { ok: true, issues: [] };
    // JQL statt Issue-Picker: der Picker liefert für den App-Nutzer nur dessen (leeren) Verlauf
    const safe = q.replace(/["\\]/g, ' ').trim();
    const isKey = /^[A-Za-z][A-Za-z0-9_]+-\d+$/.test(safe);
    const words = safe.split(/\s+/).filter(Boolean).map((w) => `summary ~ "${w}*"`).join(' AND ');
    const jql = isKey ? `key = "${safe.toUpperCase()}"` : `${words} ORDER BY updated DESC`;
    const res = await api.asApp().requestJira(route`/rest/api/3/search/jql`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ jql, fields: ['summary'], maxResults: 12 }),
    });
    if (res.status === 400) return { ok: true, issues: [] }; // z. B. unbekannter Key
    const data = await jiraJson(res, 'Ticketsuche');
    const top = (data.issues || []).map((i) => ({ issueKey: i.key, summary: i.fields.summary }));
    const allowed = await Promise.all(top.map((i) => canWorkOn(accountId, i.issueKey).catch(() => false)));
    return { ok: true, issues: top.filter((_, n) => allowed[n]) };
  } catch (e) {
    console.error('searchIssues', e);
    return { ok: false, error: e.message || String(e) };
  }
});

// ---------- Admin-Resolver (nur Jira-Admins) ----------

const admin = new Resolver();

function adminOnly(fn) {
  return async (req) => {
    try {
      if (!(await isJiraAdmin(req.context.accountId))) return { ok: false, error: 'Nur für Jira-Administratoren.' };
      return await fn(req);
    } catch (e) {
      console.error(e);
      return { ok: false, error: e.message || String(e) };
    }
  };
}

admin.define('getSettings', adminOnly(async () => {
  const s = await getSettings();
  const sec = await getSecrets();
  return {
    ok: true,
    settings: {
      low: s.low, high: s.high, cacheMinutes: s.cacheMinutes, mapping: s.mapping, dimensions: s.dimensions, yearly: s.yearly,
      tempoToken: hint(sec.tempoToken), tbApiKey: hint(sec.tbApiKey),
    },
  };
}));

admin.define('saveSettings', adminOnly(async ({ payload }) => {
  const s = await getSettings();
  const low = Number(payload.low);
  const high = Number(payload.high);
  const cacheMinutes = Number(payload.cacheMinutes);
  if (!(low > 0 && low < 1000) || !(high > low && high < 1000)) throw new Error('Schwellen ungültig (0 < untere < obere).');
  if (!(cacheMinutes >= 0 && cacheMinutes <= 60)) throw new Error('Cache-Dauer muss zwischen 0 und 60 Minuten liegen.');
  const mapping = {};
  for (const [k, v] of Object.entries(payload.mapping || {})) {
    if (/^[\w:-]+$/.test(k) && /^\d+$/.test(String(v))) mapping[k] = String(v);
  }
  const dimensions = payload.dimensions == null ? s.dimensions : normalizeDimensions(payload.dimensions);
  const yearly = payload.yearly == null ? s.yearly
    : { enabled: Boolean(payload.yearly.enabled), criteria: normalizeCriteria(payload.yearly.criteria || []) };
  if (payload.tempoToken) await kvs.setSecret('tempoToken', String(payload.tempoToken).trim());
  if (payload.tbApiKey) {
    await kvs.setSecret('tbApiKey', String(payload.tbApiKey).trim());
    await kvs.delete('tbUsers');
  }
  // cacheVersion erhöhen: alle Nutzer-Caches werden damit ungültig
  await kvs.set('settings', { low, high, cacheMinutes, mapping, dimensions, yearly, cacheVersion: (s.cacheVersion || 1) + 1 });
  return { ok: true };
}));

admin.define('testConnection', adminOnly(async () => {
  const sec = await getSecrets();
  const out = { tempo: 'nicht gesetzt', timebutler: 'nicht gesetzt' };
  if (sec.tempoToken) {
    const st = await withTimeout(checkToken(fetch, sec.tempoToken), 'Tempo').catch((e) => e.message);
    out.tempo = st === 200 ? 'OK' : `Fehler (${st})`;
  }
  if (sec.tbApiKey) {
    await kvs.delete('tbUsers');
    out.timebutler = await getTbUsers(sec.tbApiKey)
      .then((u) => `OK (${u.filter((x) => !x.locked).length} aktive Nutzer)`)
      .catch((e) => `Fehler (${e.message})`);
  }
  return { ok: true, result: out };
}));

admin.define('listTbUsers', adminOnly(async () => {
  const sec = await getSecrets();
  if (!sec.tbApiKey) return { ok: true, users: [] };
  const users = await getTbUsers(sec.tbApiKey);
  return {
    ok: true,
    users: users.filter((u) => !u.locked).map((u) => ({ id: u.id, name: `${u.lastName}, ${u.firstName}` }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  };
}));

// Systemfelder, nach denen eine Gruppierung sinnvoll ist (Freitext wie Zusammenfassung/Beschreibung nicht)
const SYSTEM_GROUP_FIELDS = new Set(['status', 'priority', 'issuetype', 'labels', 'components', 'fixVersions', 'versions', 'assignee', 'reporter', 'resolution', 'parent']);
const CUSTOM_GROUP_TYPES = new Set(['option', 'string', 'array', 'user', 'option-with-child', 'number', 'project', 'version']);

/** Mögliche Quellen für Gruppierungs-Dimensionen: Jira-Felder und Tempo-Arbeitsattribute */
admin.define('listDimensionSources', adminOnly(async () => {
  const res = await api.asApp().requestJira(route`/rest/api/3/field`);
  const fields = await jiraJson(res, 'Jira-Felder');
  const sec = await getSecrets();
  const attributes = sec.tempoToken
    ? await withTimeout(fetchWorkAttributes(fetch, sec.tempoToken), 'Tempo').catch((e) => { console.warn('work-attributes', e.message); return []; })
    : [];
  const byName = (a, b) => a.name.localeCompare(b.name);
  return {
    ok: true,
    system: fields.filter((f) => !f.custom && SYSTEM_GROUP_FIELDS.has(f.id)).map((f) => ({ id: f.id, name: f.name })).sort(byName),
    custom: fields.filter((f) => f.custom && f.schema && CUSTOM_GROUP_TYPES.has(f.schema.type)).map((f) => ({ id: f.id, name: f.name })).sort(byName),
    attributes: attributes.filter((a) => a.key !== '_Account_').map((a) => ({ key: a.key, name: a.name })).sort(byName),
  };
}));

/** JQL prüfen: gültig? wie viele Tickets? */
admin.define('testJql', adminOnly(async ({ payload }) => {
  const { cleanJql } = require('./lib/yearly');
  const jql = cleanJql(payload.jql);
  if (!jql) return { ok: false, error: 'JQL fehlt.' };
  const res = await api.asApp().requestJira(route`/rest/api/3/search/approximate-count`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ jql }),
  });
  const t = await res.text();
  if (!res.ok) {
    let m = t.slice(0, 200);
    try { m = (JSON.parse(t).errorMessages || []).join(' ') || m; } catch (e) { /* kein JSON */ }
    return { ok: false, error: `Ungültig: ${m}` };
  }
  return { ok: true, count: JSON.parse(t).count };
}));

admin.define('findJiraUser', adminOnly(async ({ payload }) => {
  const q = String(payload.query || '').trim();
  if (q.length < 2) return { ok: true, users: [] };
  const res = await api.asApp().requestJira(route`/rest/api/3/user/search?query=${q}&maxResults=10`);
  const users = await jiraJson(res, 'Jira-Nutzersuche');
  return {
    ok: true,
    users: users.filter((u) => u.accountType === 'atlassian').map((u) => ({ accountId: u.accountId, name: u.displayName })),
  };
}));

exports.gadgetHandler = gadget.getDefinitions();
exports.adminHandler = admin.getDefinitions();
