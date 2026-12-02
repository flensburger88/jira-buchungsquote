'use strict';

const { dmyToYmd, addDays } = require('./dates');

/**
 * Datensparsame Abbildung der Timebutler-Abwesenheitsarten auf neutrale Anzeigetexte.
 * kind "absent": echte Abwesenheit (Tag wird grau, keine Quote ohne Zeit)
 * kind "work":   dienstlich unterwegs – ist Arbeitszeit, nur Info-Hinweis
 * Gesundheitsbezogene Arten (Krankheit, Kind krank) und alles Unbekannte werden nur als
 * „Abwesend“ angezeigt. Kommentare, Attest-Feld und Vertretung werden nie weitergegeben.
 */
const TYPES = {
  vacation: { label: 'Urlaub', kind: 'absent' },
  'overtime reduction request': { label: 'Frei (Überstunden)', kind: 'absent' },
  'business trip': { label: 'Dienstreise', kind: 'work' },
  fair: { label: 'Messe', kind: 'work' },
  'further training': { label: 'Fortbildung', kind: 'work' },
  'training school': { label: 'Schule/Ausbildung', kind: 'work' },
};
const IGNORED = new Set(['home office']); // Arbeitszeit ohne Hinweis
const VALID_STATES = new Set(['approved', 'done']);

function classify(type) {
  const t = String(type || '').trim().toLowerCase();
  if (IGNORED.has(t)) return null;
  return TYPES[t] || { label: 'Abwesend', kind: 'absent' };
}

/** nur der Anzeigetext (für Tests/Abwärtskompatibilität) */
function neutralLabel(type) {
  const c = classify(type);
  return c ? c.label : null;
}

/**
 * Timebutler-CSV-Zeilen (bereits zerlegt) -> Map date -> {label, kind, half}
 * Spalten: 0 ID;1 From;2 To;3 Half a day;4 Morning;5 User ID;6 Employee number;7 Type;8 Special leave;9 State;…
 */
function absencesByDay(rows, userId, daySet) {
  const out = {};
  for (const c of rows) {
    if (c[5] !== String(userId)) continue;
    if (!VALID_STATES.has(String(c[9] || '').toLowerCase())) continue;
    const cls = classify(c[7]);
    if (!cls) continue;
    const from = dmyToYmd(c[1]);
    const to = dmyToYmd(c[2]);
    for (let d = from, n = 0; d <= to && n < 400; d = addDays(d, 1), n++) {
      if (daySet.has(d)) out[d] = { label: cls.label, kind: cls.kind, half: c[3] === 'true' };
    }
  }
  return out;
}

/** Tempo user-schedule -> Map date -> {label} für Feiertage */
function holidaysByDay(schedule) {
  const out = {};
  for (const s of schedule || []) {
    if (s.type === 'HOLIDAY' || s.type === 'HOLIDAY_AND_NON_WORKING_DAY') {
      out[s.date] = { label: s.holiday && s.holiday.name ? s.holiday.name : 'Feiertag', kind: 'absent', holiday: true };
    }
  }
  return out;
}

module.exports = { neutralLabel, classify, absencesByDay, holidaysByDay };
