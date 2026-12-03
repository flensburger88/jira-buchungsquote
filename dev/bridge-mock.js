// Attrappe von @forge/bridge für die lokale Vorschau (dev/gadget.html) mit fiktiven Daten aus dev/fixtures
import last7 from './fixtures/last7.json';
import flex from './fixtures/flex.json';

const p = new URLSearchParams(location.search);
const cfg = { mode: p.get('mode') || 'last7', colorBy: p.get('color') || 'project', display: p.get('display') || 'both', days: 30, weekends: 'all' };

export const view = {
  theme: { enable: async () => {} },
  getContext: async () => ({
    moduleKey: p.get('kind') === 'quota' ? 'buchungsquote-quota' : 'buchungsquote-gadget',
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

export async function invoke(name, payload) {
  window.__calls = (window.__calls || []).concat([[name, payload]]);
  await new Promise((r) => setTimeout(r, 150));
  switch (name) {
    case 'getData':
      return { ok: true, fromCache: false, cachedAt: Date.now(), data: mockPeriod(payload.mode === 'flex' ? flex : last7, payload.offset || 0) };
    // Admin-Seite (dev/admin.html)
    case 'getSettings':
      return { ok: true, settings: { low: 80, high: 120, cacheMinutes: 5, mapping: {}, dimensions: DIMENSIONS, tempoToken: '••••abcd', tbApiKey: '••••wxyz' } };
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
