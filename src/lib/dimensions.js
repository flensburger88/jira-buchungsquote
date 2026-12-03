'use strict';

// Gruppierungs-Dimensionen für das Stunden-Gadget (reine Funktionen, unit-getestet).
//
// Projekt und Ticket sind immer verfügbar. Weitere Dimensionen definiert ein Jira-Admin auf der
// Einstellungsseite: Bezeichnung + Quelle. Jede Buchung liefert je Dimension eine Liste
// [Wert, Sekunden]; meist genau ein Eintrag, „Abrechenbarkeit“ kann eine Buchung in zwei teilen.
//
// Quellen:
//   jira:<feldId>       beliebiges Jira-Feld (System, z. B. status/priority/labels, oder customfield_…)
//   project:category    Jira-Projektkategorie
//   tempo:billable      Tempo abrechenbar / nicht abrechenbar
//   tempo:account       Name des Tempo-Accounts
//   tempo:customer      Kunde des Tempo-Accounts
//   tempo:attr:<key>    Tempo-Arbeitsattribut

const MAX_DIMENSIONS = 12;
const BILLABLE = 'abrechenbar';
const NONBILLABLE = 'nicht abrechenbar';

const DEFAULT_DIMENSIONS = [
  { id: 'billable', label: 'Abrechenbarkeit', source: 'tempo:billable' },
  { id: 'status', label: 'Ticket-Status', source: 'jira:status' },
];

const SOURCE_RE = /^(jira:[A-Za-z0-9_.-]{1,60}|project:category|tempo:(billable|account|customer)|tempo:attr:[A-Za-z0-9_.-]{1,60})$/;
const validSource = (s) => SOURCE_RE.test(String(s || ''));

const newId = () => `d${Math.random().toString(36).slice(2, 10)}`;

/** Prüft und bereinigt die Admin-Eingabe; wirft bei ungültigen Einträgen. */
function normalizeDimensions(list) {
  if (!Array.isArray(list)) throw new Error('Dimensionen: Liste erwartet.');
  if (list.length > MAX_DIMENSIONS) throw new Error(`Höchstens ${MAX_DIMENSIONS} Dimensionen.`);
  const seen = new Set();
  return list.map((d, i) => {
    const label = String((d && d.label) || '').trim().slice(0, 40);
    const source = String((d && d.source) || '').trim();
    let id = String((d && d.id) || '').trim();
    if (!label) throw new Error(`Dimension ${i + 1}: Bezeichnung fehlt.`);
    if (!validSource(source)) throw new Error(`Dimension „${label}“: ungültige Quelle.`);
    // neue Dimensionen: zufällige Id, damit gespeicherte Gadget-Konfigurationen nie auf eine andere Dimension zeigen
    if (!/^[a-z0-9]{1,16}$/.test(id) || id === 'project' || id === 'ticket') id = newId();
    while (seen.has(id)) id = newId();
    seen.add(id);
    return { id, label, source };
  });
}

/** Jira-Felder, die für die Dimensionen zusätzlich geladen werden müssen */
function jiraFieldsFor(dims) {
  return [...new Set(dims.filter((d) => d.source.startsWith('jira:')).map((d) => d.source.slice(5)))];
}

/** Werden Tempo-Account-Daten gebraucht? */
const needsAccounts = (dims) => dims.some((d) => d.source === 'tempo:account' || d.source === 'tempo:customer');

/** Beliebiger Jira-Feldwert -> lesbarer Text (Auswahl, Mehrfachauswahl, Nutzer, Status, Text, Zahl) */
function fieldText(v) {
  if (v == null || v === '') return null;
  if (Array.isArray(v)) {
    const parts = v.map(fieldText).filter(Boolean);
    return parts.length ? parts.join(', ') : null;
  }
  if (typeof v === 'object') {
    const own = v.value || v.name || v.displayName || v.title || v.key || null;
    if (own && v.child) return `${own} / ${fieldText(v.child)}`; // kaskadierende Auswahl
    return own == null ? null : String(own);
  }
  return String(v);
}

/**
 * Werte einer Buchung für eine Dimension.
 * @param {{source}} dim
 * @param {{seconds, billableSeconds, attributes}} worklog   attributes: {key: value} aus Tempo
 * @param {object|null} issueFields  Jira-Felder des Tickets
 * @param {{[accountKey]: {name, customer}}} accounts
 * @returns {[string|null, number][]}
 */
function dimValues(dim, worklog, issueFields, accounts = {}) {
  const sec = worklog.seconds || 0;
  const src = dim.source;
  if (src === 'tempo:billable') {
    const b = Math.min(worklog.billableSeconds == null ? sec : worklog.billableSeconds, sec);
    const out = [];
    if (b > 0) out.push([BILLABLE, b]);
    if (sec - b > 0) out.push([NONBILLABLE, sec - b]);
    return out.length ? out : [[BILLABLE, sec]];
  }
  const attrs = worklog.attributes || {};
  if (src === 'tempo:account' || src === 'tempo:customer') {
    const key = attrs._Account_;
    if (!key) return [[null, sec]];
    const a = accounts[key] || {};
    return [[(src === 'tempo:customer' ? a.customer : a.name) || (src === 'tempo:account' ? key : null), sec]];
  }
  if (src.startsWith('tempo:attr:')) return [[fieldText(attrs[src.slice(11)]), sec]];
  if (!issueFields) return [[null, sec]];
  if (src === 'project:category') {
    const p = issueFields.project;
    return [[(p && p.projectCategory && p.projectCategory.name) || null, sec]];
  }
  if (src.startsWith('jira:')) return [[fieldText(issueFields[src.slice(5)]), sec]];
  return [[null, sec]];
}

/** Feste Farben je Wert (sonst Palette nach Stunden) */
function dimColors(dim) {
  return dim.source === 'tempo:billable' ? { [BILLABLE]: '#22A06B', [NONBILLABLE]: '#E56910' } : null;
}

module.exports = {
  MAX_DIMENSIONS, DEFAULT_DIMENSIONS, validSource, normalizeDimensions, jiraFieldsFor, needsAccounts, fieldText, dimValues, dimColors,
};
