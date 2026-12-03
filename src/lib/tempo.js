'use strict';

const BASE = 'https://api.tempo.io/4';

/** Folge-URL von Tempo auf den freigegebenen Host api.tempo.io umschreiben */
function sameHost(next) {
  const u = new URL(next, BASE);
  return `https://api.tempo.io${u.pathname}${u.search}`;
}

const auth = (token) => ({ Authorization: `Bearer ${token}`, Accept: 'application/json' });

async function failText(res, label) {
  let t = '';
  try { t = await res.text(); } catch (e) { /* ignore */ }
  let msg = t.slice(0, 200);
  try {
    const j = JSON.parse(t);
    if (j.errors && j.errors.length) msg = j.errors.map((e) => e.message).join('; ');
  } catch (e) { /* kein JSON */ }
  return new Error(`${label}: HTTP ${res.status} ${msg}`.trim());
}

/** Alle Tempo-Worklogs eines Nutzers im Zeitraum (mit Paginierung). */
async function fetchUserWorklogs(fetchFn, token, accountId, from, to) {
  let url = `${BASE}/worklogs/user/${encodeURIComponent(accountId)}?from=${from}&to=${to}&limit=1000`;
  const result = [];
  for (let page = 0; url && page < 20; page++) {
    const res = await fetchFn(url, { headers: auth(token) });
    if (!res.ok) throw await failText(res, 'Tempo');
    const data = await res.json();
    for (const w of data.results || []) {
      const seconds = w.timeSpentSeconds || 0;
      const attributes = {};
      for (const a of (w.attributes && w.attributes.values) || []) if (a.value != null && a.value !== '') attributes[a.key] = a.value;
      result.push({
        id: w.tempoWorklogId,
        date: w.startDate,
        startTime: w.startTime ? w.startTime.slice(0, 5) : null,
        seconds,
        // fehlt der Wert, gilt die Buchung als voll abrechenbar (Tempo-Standard)
        billableSeconds: w.billableSeconds == null ? seconds : w.billableSeconds,
        attributes, // Tempo-Arbeitsattribute {key: value}, u. a. _Account_
        description: w.description || '',
        issueId: w.issue && w.issue.id,
      });
    }
    // Tempo verweist bei Folgeseiten ggf. auf einen regionalen Host (api.us.tempo.io …), der nicht in den
    // Forge-Egress-Rechten steht → gleichen Pfad über api.tempo.io abrufen
    url = data.metadata && data.metadata.next ? sameHost(data.metadata.next) : null;
  }
  return result;
}

async function getWorklog(fetchFn, token, id) {
  const res = await fetchFn(`${BASE}/worklogs/${encodeURIComponent(id)}`, { headers: auth(token) });
  if (!res.ok) throw await failText(res, 'Tempo-Worklog');
  return res.json();
}

/** Bestehenden Worklog ändern (Dauer, Ticket, Datum); alle anderen Felder bleiben erhalten. */
async function updateWorklog(fetchFn, token, worklog, changes) {
  const oldSeconds = worklog.timeSpentSeconds || 0;
  const newSeconds = changes.seconds || oldSeconds;
  const oldBillable = worklog.billableSeconds == null ? oldSeconds : worklog.billableSeconds;
  // abrechenbare Zeit: war sie gleich der Dauer, mitziehen; sonst höchstens die neue Dauer
  const billableSeconds = oldBillable === oldSeconds ? newSeconds : Math.min(oldBillable, newSeconds);
  const body = {
    authorAccountId: worklog.author.accountId,
    issueId: changes.issueId || worklog.issue.id,
    timeSpentSeconds: newSeconds,
    billableSeconds,
    startDate: changes.startDate || worklog.startDate,
    startTime: worklog.startTime,
    description: worklog.description || '',
    attributes: ((worklog.attributes && worklog.attributes.values) || []).map((a) => ({ key: a.key, value: a.value })),
  };
  const res = await fetchFn(`${BASE}/worklogs/${encodeURIComponent(worklog.tempoWorklogId)}`, {
    method: 'PUT',
    headers: { ...auth(token), 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw await failText(res, 'Tempo-Update');
  return res.json();
}

/** Neue Buchung anlegen */
async function createWorklog(fetchFn, token, w) {
  const res = await fetchFn(`${BASE}/worklogs`, {
    method: 'POST',
    headers: { ...auth(token), 'Content-Type': 'application/json' },
    body: JSON.stringify({
      authorAccountId: w.accountId,
      issueId: Number(w.issueId),
      startDate: w.date,
      startTime: `${w.startTime}:00`,
      timeSpentSeconds: w.seconds,
      description: w.description || '',
    }),
  });
  if (!res.ok) throw await failText(res, 'Tempo-Buchung');
  return res.json();
}

/** Arbeitsplan (Soll-Zeit, Feiertage) eines Nutzers */
async function fetchUserSchedule(fetchFn, token, accountId, from, to) {
  const res = await fetchFn(`${BASE}/user-schedule/${encodeURIComponent(accountId)}?from=${from}&to=${to}`, { headers: auth(token) });
  if (!res.ok) throw await failText(res, 'Tempo-Arbeitsplan');
  return (await res.json()).results || [];
}

/** Tempo-Account -> {name, customer}; null, wenn nicht lesbar */
async function fetchAccount(fetchFn, token, key) {
  const res = await fetchFn(`${BASE}/accounts/${encodeURIComponent(key)}`, { headers: auth(token) });
  if (!res.ok) return null;
  const a = await res.json();
  return { name: a.name || null, customer: (a.customer && a.customer.name) || null };
}

/** Tempo-Arbeitsattribute (für die Dimensions-Auswahl im Admin) */
async function fetchWorkAttributes(fetchFn, token) {
  const res = await fetchFn(`${BASE}/work-attributes?limit=100`, { headers: auth(token) });
  if (!res.ok) throw await failText(res, 'Tempo-Arbeitsattribute');
  return ((await res.json()).results || []).map((a) => ({ key: a.key, name: a.name, type: a.type }));
}

async function checkToken(fetchFn, token) {
  const res = await fetchFn(`${BASE}/work-attributes?limit=1`, { headers: auth(token) });
  return res.status;
}

module.exports = { fetchUserWorklogs, getWorklog, updateWorklog, createWorklog, fetchUserSchedule, fetchAccount, fetchWorkAttributes, checkToken, sameHost };
