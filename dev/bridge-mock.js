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

export async function invoke(name, payload) {
  window.__calls = (window.__calls || []).concat([[name, payload]]);
  await new Promise((r) => setTimeout(r, 150));
  switch (name) {
    case 'getData':
      return { ok: true, fromCache: false, cachedAt: Date.now(), data: payload.mode === 'flex' ? flex : last7 };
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
