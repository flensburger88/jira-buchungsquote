// Attrappe von @forge/bridge für die lokale Vorschau (dev/gadget.html) mit fiktiven Daten aus dev/fixtures
import last7 from './fixtures/last7.json';
import flex from './fixtures/flex.json';

const p = new URLSearchParams(location.search);
const cfg = { mode: p.get('mode') || 'last7', colorBy: p.get('color') || 'project', display: p.get('display') || 'both', days: 30, weekends: 'all' };

export const view = {
  theme: { enable: async () => {} },
  getContext: async () => ({
    moduleKey: { quota: 'buchungsquote-quota', year: 'buchungsquote-year' }[p.get('kind')] || 'buchungsquote-gadget',
    siteUrl: 'https://example.invalid',
    extension: { entryPoint: p.get('edit') ? 'edit' : undefined, gadgetConfiguration: cfg },
  }),
  submit: async (c) => { window.__submitted = c; },
  close: async () => {},
};

export const router = { open: (u) => { window.__opened = u; } };

const SUGGESTIONS = [
  { issueKey: 'DEV-123', summary: 'Performance der Suche verbessern', count: 12, comments: 1, first: '13:10', last: '16:20', sessions: 2, estimatedSeconds: 10200, bookedSeconds: 9000, missingSeconds: 1200, suggestedSeconds: 1200 },
  { issueKey: 'SUP-201', summary: 'Kundenanfrage: Fehler beim Import', count: 4, comments: 0, first: '09:50', last: '15:05', sessions: 3, estimatedSeconds: 2700, bookedSeconds: 1800, missingSeconds: 900, suggestedSeconds: 900 },
  { issueKey: 'OPS-12', summary: 'Backup-Monitoring einrichten', count: 10, comments: 2, first: '10:45', last: '12:20', sessions: 1, estimatedSeconds: 6300, bookedSeconds: 7200, missingSeconds: 0, suggestedSeconds: 900 },
];

// Fiktive Zusatzfelder (Status, Kunde, Abrechenbarkeit) und Blättern: Fixture-Tage um n Zeiträume zurückdatieren
const DIMENSIONS = [
  { id: 'billable', label: 'Abrechenbarkeit', source: 'tempo:billable' },
  { id: 'status', label: 'Ticket-Status', source: 'jira:status' },
  { id: 'kunde', label: 'Kunde', source: 'jira:customfield_10001' },
];
const STATUS = ['In Arbeit', 'Test / Review', 'Fertig'];
const CUSTOMERS = ['Muster GmbH', 'Beispiel AG', null];
function mockPeriod(base, offset) {
  const data = JSON.parse(JSON.stringify(base));
  const shift = (ymd) => {
    const d = new Date(`${ymd}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - data.days.length * offset);
    return d.toISOString().slice(0, 10);
  };
  data.days.forEach((d, i) => {
    if (offset) { d.date = shift(d.date); delete d.tbLiveHours; }
    d.segments.forEach((s, j) => {
      const h = s.issueKey.length + j;
      const half = Math.round(s.hours * 50) / 100;
      s.dims = {
        billable: (h + i) % 4 === 0
          ? [{ value: 'abrechenbar', hours: half }, { value: 'nicht abrechenbar', hours: Math.round((s.hours - half) * 100) / 100 }]
          : [{ value: 'abrechenbar', hours: s.hours }],
        status: [{ value: STATUS[h % 3], hours: s.hours }],
        kunde: [{ value: CUSTOMERS[s.projectKey.length % 3], hours: s.hours }],
      };
    });
  });
  if (offset) delete data.live;
  data.dimensions = DIMENSIONS.map((d) => ({ id: d.id, label: d.label, colors: d.id === 'billable' ? { abrechenbar: '#22A06B', 'nicht abrechenbar': '#E56910' } : null }));
  data.offset = offset;
  data.from = data.days[0].date;
  data.to = data.days[data.days.length - 1].date;
  return data;
}

// Jahresauswertung: fiktive Monatswerte
function mockYear(payload) {
  const group = payload.group === 'quarter' ? 'quarter' : 'month';
  const off = payload.offset || 0;
  const MON = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
  const calendar = payload.mode === 'calendar';
  const endY = 2026 - off;
  const months = [];
  if (calendar) for (let m = 0; m < (off ? 12 : 12); m++) months.push([endY, m]);
  else for (let k = 12; k >= 0; k--) { const t = 11 - k; months.push([endY - (t < 0 ? 1 : 0), (t + 12) % 12]); }
  const rows = months.map(([y, m], i) => {
    const tb = m === 7 ? 96 : 150 + ((i * 37) % 30);
    const jira = Math.round(tb * (0.85 + ((i * 13) % 30) / 100) * 4) / 4;
    const crit = Math.round(jira * (0.45 + ((i * 7) % 25) / 100) * 4) / 4;
    return { y, m, tb, jira, crit };
  });
  const groups = [];
  for (const r of rows) {
    const key = group === 'quarter' ? `Q${Math.floor(r.m / 3) + 1} ${r.y}` : `${MON[r.m]} ${String(r.y).slice(2)}`;
    let g = groups.find((x) => x.label === key);
    if (!g) groups.push(g = { label: key, key, tb: 0, jira: 0, crit: 0, from: `${r.y}-${String(r.m + 1).padStart(2, '0')}-01`, to: `${r.y}-${String(r.m + 1).padStart(2, '0')}-28`, partial: false });
    g.tb += r.tb; g.jira += r.jira; g.crit += r.crit; g.to = `${r.y}-${String(r.m + 1).padStart(2, '0')}-28`;
  }
  if (!calendar) { groups[0].partial = true; groups[groups.length - 1].partial = true; }
  const pct = (a, b) => (b > 0 ? Math.round((a / b) * 100) : null);
  const t = groups.reduce((a, g) => ({ tb: a.tb + g.tb, jira: a.jira + g.jira, crit: a.crit + g.crit }), { tb: 0, jira: 0, crit: 0 });
  return {
    buckets: groups.map((g) => ({ ...g, tbHours: g.tb, jiraHours: g.jira, critHours: g.crit, critShare: pct(g.crit, g.tb), jiraShare: pct(g.jira, g.tb), critOfJira: pct(g.crit, g.jira) })),
    totals: { tbHours: t.tb, jiraHours: t.jira, critHours: t.crit, critShare: pct(t.crit, t.tb), jiraShare: pct(t.jira, t.tb), critOfJira: pct(t.crit, t.jira) },
    mode: calendar ? 'calendar' : 'rolling', group, offset: off, from: groups[0].from, to: groups[groups.length - 1].to,
    criterion: { id: 'c1', label: 'Bezahlte Kundentickets' },
  };
}

export async function invoke(name, payload) {
  window.__calls = (window.__calls || []).concat([[name, payload]]);
  await new Promise((r) => setTimeout(r, 150));
  switch (name) {
    case 'getData':
      return { ok: true, fromCache: false, cachedAt: Date.now(), data: mockPeriod(payload.mode === 'flex' ? flex : last7, payload.offset || 0) };
    // Admin-Seite (dev/admin.html)
    case 'getSettings':
      return { ok: true, settings: { low: 80, high: 120, cacheMinutes: 5, mapping: {}, dimensions: DIMENSIONS, yearly: { enabled: true, criteria: [{ id: 'c1', label: 'Bezahlte Kundentickets', jql: 'project = KUNDE AND "Abrechenbar" = Ja' }] }, tempoToken: '••••abcd', tbApiKey: '••••wxyz' } };
    case 'listTbUsers':
      return { ok: true, users: [{ id: '1', name: 'Muster, Max' }] };
    case 'listDimensionSources':
      return { ok: true,
        system: [{ id: 'components', name: 'Komponenten' }, { id: 'labels', name: 'Labels' }, { id: 'priority', name: 'Priorität' }, { id: 'status', name: 'Status' }],
        custom: [{ id: 'customfield_10001', name: 'Kunde' }, { id: 'customfield_10002', name: 'Abrechnungsart' }],
        attributes: [{ key: '_Kostenstelle_', name: 'Kostenstelle' }] };
    case 'saveSettings':
      window.__saved = payload;
      return { ok: true };
    case 'getYearConfig':
      return { ok: true, enabled: true, criteria: [{ id: 'c1', label: 'Bezahlte Kundentickets' }, { id: 'c2', label: 'Support' }] };
    case 'getYearData':
      return { ok: true, fromCache: false, cachedAt: Date.now(), data: mockYear(payload) };
    case 'testJql':
      return payload.jql.includes('=') ? { ok: true, count: 1234 } : { ok: false, error: 'Ungültig: Fehler in der JQL-Abfrage' };
    case 'getDimensions':
      return { ok: true, dimensions: DIMENSIONS.map((d) => ({ id: d.id, label: d.label })) };
    case 'updateWorklog':
      return { ok: true, seconds: payload.seconds };
    case 'createWorklog':
      return { ok: true, id: 1, issueKey: payload.issueKey };
    case 'searchIssues':
      return { ok: true, issues: [{ issueKey: 'DEV-123', summary: 'Performance der Suche verbessern' }, { issueKey: 'ORG-3', summary: 'Weekly' }] };
    case 'getBookingContext':
      return { ok: true, startTime: '16:35', suggestions: SUGGESTIONS, recent: [{ issueKey: 'DEV-123', summary: 'Performance der Suche verbessern' }, { issueKey: 'ORG-3', summary: 'Weekly' }] };
    default:
      return { ok: false, error: `Mock: ${name} nicht implementiert` };
  }
}
