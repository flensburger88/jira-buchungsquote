import { view, invoke, router } from '@forge/bridge';
import { renderReport, chartHtml, esc, fmtH, fmtDate, gapChips, gapDays, groupingOptions, normColorBy } from './chart.js';
import { parseDuration } from './duration.mjs';
import { showBooking, moveRow } from './booking.js';
import { renderYear, yearChartHtml } from './year.js';

const app = document.getElementById('app');
const DEFAULT_CFG = { mode: 'last7', days: 14, weekends: 'all', colorBy: 'project', display: 'both', hideLegend: false };

let kind = 'hours';
let cfg = DEFAULT_CFG;
let siteUrl = '';
let last = null; // { data, meta }
let lastWidth = 0;
let offset = 0; // Blättern: 0 = aktueller Zeitraum, 1 = einer davor … (nicht gespeichert)
let loadSeq = 0; // nur die Antwort der letzten Anfrage zählt (schnelles Klicken auf die Pfeile)

// ---------- Konfiguration ----------

/** Konfiguration der Jahresauswertung */
async function renderYearEdit() {
  let yc = { enabled: false, criteria: [] };
  try {
    const r = await invoke('getYearConfig');
    if (r.ok) yc = r;
  } catch (e) { /* Hinweis unten */ }
  const chk = (name, val, def) => ((cfg[name] || def) === val ? 'checked' : '');
  const critOpts = yc.criteria.map((c) => `<option value="${esc(c.id)}" ${cfg.criterion === c.id ? 'selected' : ''}>${esc(c.label)}</option>`).join('');
  app.innerHTML = `
    <form class="cfg" id="cfg">
      ${yc.enabled ? '' : '<div class="error">Die Jahresauswertung ist noch nicht freigeschaltet. Ein Jira-Admin aktiviert sie unter „Buchungsquote – Einstellungen“.</div>'}
      <fieldset><legend>Kriterium (JQL)</legend>
        ${critOpts ? `<select name="criterion">${critOpts}</select>` : '<p class="muted">Noch kein Kriterium definiert – ein Jira-Admin legt es in den App-Einstellungen an.</p>'}
        <p class="muted small">Gezählt werden deine Jira-Stunden in Tickets, die das Kriterium erfüllen, im Verhältnis zu deiner Arbeitszeit in Timebutler.</p>
      </fieldset>
      <fieldset><legend>Zeitraum</legend>
        <label><input type="radio" name="mode" value="rolling" ${chk('mode', 'rolling', 'rolling')}> Letzte 365 Tage (ab heute)</label>
        <label><input type="radio" name="mode" value="calendar" ${chk('mode', 'calendar', 'rolling')}> Laufendes Kalenderjahr</label>
      </fieldset>
      <fieldset><legend>Gruppierung</legend>
        <label><input type="radio" name="group" value="month" ${chk('group', 'month', 'month')}> je Monat</label>
        <label><input type="radio" name="group" value="quarter" ${chk('group', 'quarter', 'month')}> je Quartal</label>
      </fieldset>
      <fieldset><legend>Darstellung</legend>
        <label><input type="radio" name="display" value="bars" ${chk('display', 'bars', 'both')}> nur Balken</label>
        <label><input type="radio" name="display" value="numbers" ${chk('display', 'numbers', 'both')}> nur Zahlen (Tabelle)</label>
        <label><input type="radio" name="display" value="both" ${chk('display', 'both', 'both')}> beides</label>
      </fieldset>
      <div><button class="primary" type="submit">Speichern</button> <button type="button" id="cancel">Abbrechen</button></div>
    </form>`;
  document.getElementById('cfg').addEventListener('submit', (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    view.submit({ mode: f.get('mode'), group: f.get('group'), display: f.get('display'), criterion: f.get('criterion') || cfg.criterion || '' });
  });
  document.getElementById('cancel').addEventListener('click', () => view.close());
}

async function renderEdit() {
  if (kind === 'year') { await renderYearEdit(); return; }
  // freigegebene Gruppierungen holen; schlägt das fehl, bleibt die gespeicherte Wahl wählbar
  let dims = [];
  try {
    const r = await invoke('getDimensions');
    if (r.ok) dims = r.dimensions;
  } catch (e) { /* nur Projekt/Ticket */ }
  const opts = groupingOptions(dims);
  if (cfg.colorBy && !opts.some(([k]) => k === cfg.colorBy)) opts.push([cfg.colorBy, '(nicht mehr freigegeben)']);
  const chk = (name, val) => (String(cfg[name]) === val ? 'checked' : '');
  const kindSpecific = kind === 'quota'
    ? `<fieldset><legend>Darstellung</legend>
        <label><input type="radio" name="display" value="bars" ${chk('display', 'bars')}> nur Balken</label>
        <label><input type="radio" name="display" value="numbers" ${chk('display', 'numbers')}> nur Zahlen (Tabelle)</label>
        <label><input type="radio" name="display" value="both" ${chk('display', 'both')}> beides</label>
      </fieldset>`
    : `<fieldset><legend>Farbe der Jira-Balken (Aufteilung)</legend>
        <select name="colorBy">${opts.map(([k, label]) => `<option value="${esc(k)}" ${(cfg.colorBy || 'project') === k ? 'selected' : ''}>nach ${esc(label)}</option>`).join('')}</select>
        <p class="muted small">Weitere Gruppierungen (z. B. Kunde, Abrechenbarkeit, Status) gibt ein Jira-Admin unter „Buchungsquote – Einstellungen“ frei.</p>
      </fieldset>
      <fieldset><legend>Anzeige</legend>
        <label><input type="checkbox" name="hideLegend" value="1" ${cfg.hideLegend ? 'checked' : ''}> Legende und Hinweise unter dem Diagramm ausblenden</label>
      </fieldset>`;
  app.innerHTML = `
    <form class="cfg" id="cfg">
      <fieldset><legend>Zeitraum</legend>
        <label><input type="radio" name="mode" value="last7" ${chk('mode', 'last7')}> Letzte 7 Tage</label>
        <label><input type="radio" name="mode" value="week" ${chk('mode', 'week')}> Aktuelle Arbeitswoche (Mo–So)</label>
        <label><input type="radio" name="mode" value="month" ${chk('mode', 'month')}> Aktueller Monat (bis heute)</label>
        <label><input type="radio" name="mode" value="flex" ${chk('mode', 'flex')}> Flexibel: letzte
          <input type="number" name="days" min="1" max="62" value="${esc(cfg.days)}" class="num"> Tage</label>
      </fieldset>
      <fieldset><legend>Wochenenden</legend>
        <label><input type="radio" name="weekends" value="all" ${chk('weekends', 'all')}> anzeigen</label>
        <label><input type="radio" name="weekends" value="skipEmpty" ${chk('weekends', 'skipEmpty')}> auslassen, wenn keine Zeiten gebucht</label>
        <label><input type="radio" name="weekends" value="skip" ${chk('weekends', 'skip')}> immer auslassen (zählen nicht in die Summe)</label>
      </fieldset>
      ${kindSpecific}
      <div><button class="primary" type="submit">Speichern</button> <button type="button" id="cancel">Abbrechen</button></div>
      <p class="muted small">Schwellen (rote Linie, Überschreitung) und Cache-Dauer stellt ein Jira-Admin unter „Buchungsquote – Einstellungen“ ein.</p>
    </form>`;
  document.getElementById('cfg').addEventListener('submit', (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const out = {
      mode: f.get('mode'),
      days: Math.min(Math.max(Number(f.get('days')) || 14, 1), 62),
      weekends: f.get('weekends'),
    };
    if (kind === 'quota') out.display = f.get('display');
    else { out.colorBy = String(f.get('colorBy') || 'project'); out.hideLegend = f.get('hideLegend') === '1'; }
    view.submit(out);
  });
  document.getElementById('cancel').addEventListener('click', () => view.close());
}

// ---------- Anzeige ----------

const width = () => Math.floor(app.clientWidth || document.body.clientWidth || 760);

function draw() {
  if (!last) return;
  lastWidth = width();
  releaseOverlay();
  app.innerHTML = kind === 'year'
    ? renderYear(last.data, cfg, last.meta, lastWidth)
    : `${renderReport(kind, last.data, cfg, last.meta, lastWidth)}<div id="editor"></div>`;
  document.getElementById('refresh').addEventListener('click', () => load(true));
  wireNav();
  if (kind === 'hours') {
    wireChart();
    wireLegend();
    document.getElementById('book').addEventListener('click', () => {
      const ed = document.getElementById('editor');
      if (ed.classList.contains('ovl') && ed.querySelector('.booking')) { closeEditor(); return; }
      openBooking(defaultBookingDay());
    });
    if (reopen) {
      const r = reopen;
      reopen = null;
      openBooking(last.data.days.find((d) => d.date === r.date) || null, r.flash);
    }
  }
}

let reopen = null; // nach einer Buchung das Overlay mit frischen Daten wieder öffnen

/** Vorbelegung „Zeiten ergänzen“: jüngster Tag mit offener Zeit, sonst heute */
function defaultBookingDay() {
  const g = gapDays(last.data);
  return g.length ? g[g.length - 1].d : null;
}

/**
 * Nur das Diagramm neu zeichnen (Breitenänderung). Kopfzeile, Legende und vor allem ein offenes
 * Overlay („Zeiten ergänzen“, „Zeit anpassen“) bleiben erhalten. Früher wurde hier alles neu
 * gerendert: Öffnete sich das Overlay, wuchs das Gadget, der Browser blendete kurz eine
 * Scrollleiste ein (Edge/Windows: 17 px schmaler), das löste ein Neuzeichnen aus und das Overlay
 * verschwand sofort wieder.
 */
function redrawChart() {
  if (!last) return;
  const box = app.querySelector('.chartbox');
  if (!box) { draw(); return; }
  lastWidth = width();
  box.innerHTML = kind === 'year' ? yearChartHtml(last.data, lastWidth) : chartHtml(kind, last.data, cfg, lastWidth);
  if (kind === 'hours') {
    wireChart();
    if (moveMode) chartPick.start(moveMode); // Ziel-Tag-Auswahl am neuen SVG fortsetzen
  }
}

function setOffset(n) {
  const next = Math.min(Math.max(n, 0), kind === 'year' ? 10 : 104);
  if (next === offset) return;
  offset = next;
  closeEditor();
  app.querySelectorAll('[data-nav], #navtoday').forEach((b) => { b.disabled = true; });
  load(false);
}

function wireNav() {
  app.querySelectorAll('[data-nav]').forEach((b) => b.addEventListener('click', () => setOffset(offset + (b.getAttribute('data-nav') === 'prev' ? 1 : -1))));
  const t = document.getElementById('navtoday');
  if (t) t.addEventListener('click', () => setOffset(0));
}

async function load(force) {
  const seq = ++loadSeq;
  const btn = document.getElementById('refresh');
  if (btn) { btn.disabled = true; btn.textContent = 'Lade …'; }
  let res;
  try {
    res = kind === 'year'
      ? await invoke('getYearData', { mode: cfg.mode, group: cfg.group, criterion: cfg.criterion, offset, force })
      : await invoke('getData', { mode: cfg.mode, days: cfg.days, weekends: cfg.weekends, offset, force });
  } catch (e) {
    res = { ok: false, error: e.message || String(e) };
  }
  if (seq !== loadSeq) return; // inzwischen weitergeblättert
  if (!res.ok) {
    last = null;
    app.innerHTML = `<div class="error">${esc(res.error)}</div><p><button id="refresh" type="button">Erneut versuchen</button></p>`;
    document.getElementById('refresh').addEventListener('click', () => load(true));
    return;
  }
  const t = new Date(res.cachedAt).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  last = { data: res.data, meta: `Stand ${t}${res.fromCache ? ' (Cache)' : ''}` };
  draw();
}

// ---------- Interaktion Stunden-Gadget ----------

const tip = document.createElement('div');
tip.id = 'tip';
document.body.appendChild(tip);
const menu = document.createElement('div');
menu.id = 'ctxmenu';
document.body.appendChild(menu);

function segAt(el) {
  const ref = el && el.getAttribute && el.getAttribute('data-seg');
  if (!ref) return null;
  const [i, j] = ref.split(':').map(Number);
  const day = last.data.days[i];
  return { day, seg: day.segments[j] };
}

function place(el, ev) {
  const pad = 12;
  el.style.left = '0px';
  el.style.top = '0px';
  const r = el.getBoundingClientRect();
  let x = ev.clientX + pad;
  let y = ev.clientY + pad;
  if (x + r.width > window.innerWidth - 4) x = Math.max(4, ev.clientX - r.width - pad);
  if (y + r.height > window.innerHeight - 4) y = Math.max(4, ev.clientY - r.height - pad);
  el.style.left = `${x + window.scrollX}px`;
  el.style.top = `${y + window.scrollY}px`;
}

const openable = (seg) => !String(seg.issueKey).startsWith('#');

function openIssue(seg) {
  if (!openable(seg)) return;
  router.open(`${siteUrl}/browse/${encodeURIComponent(seg.issueKey)}`);
}

function showTip(hit, ev) {
  const { day, seg } = hit;
  const share = day.jiraHours > 0 ? Math.round((seg.hours / day.jiraHours) * 100) : 0;
  const wl = (seg.worklogs || []).map((w) => `<li>${w.startTime ? `${esc(w.startTime)} · ` : ''}${fmtH(w.seconds / 3600)} h${w.description ? ` – ${esc(w.description)}` : ''}</li>`).join('');
  tip.innerHTML = `<div class="tip-h"><b>${fmtH(seg.hours)} h</b> <span class="muted">(${share} % der Jira-Zeit am ${day.weekday} ${fmtDate(day.date)})</span></div>
    <div class="tip-key">${esc(seg.issueKey)} ${esc(seg.issueSummary)}</div>
    <div class="muted">${esc(seg.projectName)}</div>
    ${dimNotes(seg)}
    ${wl ? `<ul>${wl}</ul>` : ''}
    <div class="muted small">${openable(seg) ? 'Klick: Ticket in neuem Tab · ' : ''}Rechtsklick: Zeit anpassen</div>`;
  tip.style.display = 'block';
  place(tip, ev);
}

/** Werte der freigegebenen Dimensionen für diesen Abschnitt (bei mehreren Werten mit Stunden) */
function dimNotes(seg) {
  const dims = (last && last.data.dimensions) || [];
  const rows = dims.map((d) => {
    const vals = (seg.dims && seg.dims[d.id]) || [];
    if (!vals.length) return '';
    const txt = vals.length === 1
      ? esc(vals[0].value == null ? '–' : vals[0].value)
      : vals.map((v) => `${esc(v.value == null ? '–' : v.value)} ${fmtH(v.hours)} h`).join(' · ');
    return `<div class="muted">${esc(d.label)}: ${txt}</div>`;
  }).join('');
  return rows;
}

function hideTip() { tip.style.display = 'none'; }
function hideMenu() { menu.style.display = 'none'; }

/** Tag-Index eines Diagramm-Elements (Spalte, Timebutler-Balken oder Segment) */
function dayIndexAt(el) {
  if (!el || !el.getAttribute) return null;
  const v = el.getAttribute('data-day') || el.getAttribute('data-tb') || (el.getAttribute('data-seg') || '').split(':')[0];
  return v === '' || v == null ? null : Number(v);
}

// ---------- Verschiebe-Modus: Ziel-Tag im Diagramm wählen ----------
let moveMode = null; // { sourceDate, onPick }

const chartPick = {
  start(opts) {
    moveMode = opts;
    const svg = app.querySelector('.chartwrap svg');
    if (!svg) return;
    svg.classList.add('move-mode');
    const ed = document.getElementById('editor');
    if (ed) ed.classList.add('picking');
    let bar = app.querySelector('.pickbar');
    if (!bar) {
      bar = document.createElement('div');
      bar.className = 'pickbar';
      bar.innerHTML = 'Ziel-Tag im Diagramm anklicken <button type="button">Abbrechen</button>';
      bar.querySelector('button').addEventListener('click', () => chartPick.stop());
      app.appendChild(bar);
    }
    const today = todayYmd();
    svg.querySelectorAll('.dayhit').forEach((r) => {
      const d = last.data.days[Number(r.getAttribute('data-day'))];
      r.classList.toggle('source', d.date === opts.sourceDate);
      r.classList.toggle('target', d.date !== opts.sourceDate && d.date <= today);
    });
  },
  stop() {
    moveMode = null;
    const ed = document.getElementById('editor');
    if (ed) ed.classList.remove('picking');
    const bar = app.querySelector('.pickbar');
    if (bar) bar.remove();
    const svg = app.querySelector('.chartwrap svg');
    if (!svg) return;
    svg.classList.remove('move-mode');
    svg.querySelectorAll('.dayhit').forEach((r) => r.classList.remove('source', 'target', 'hover-target'));
  },
};

/** Ticket an allen Tagen hervorheben (Segmente mit gleichem Ticket bzw. gleicher Legenden-Gruppe) */
function focusSegments(svg, attr, value) {
  svg.classList.toggle('focus', Boolean(value));
  svg.querySelectorAll('.seg').forEach((n) => n.classList.toggle('same', Boolean(value) && n.getAttribute(attr) === value));
}

function wireChart() {
  const svg = app.querySelector('.chartwrap svg');
  if (!svg) return;
  svg.addEventListener('mousemove', (ev) => {
    if (moveMode) {
      const i = dayIndexAt(ev.target);
      svg.querySelectorAll('.dayhit').forEach((r) => r.classList.toggle('hover-target', Number(r.getAttribute('data-day')) === i && r.classList.contains('target')));
      const d = i == null ? null : last.data.days[i];
      if (d && d.date !== moveMode.sourceDate && d.date <= todayYmd()) {
        tip.innerHTML = `<b>Hierhin verschieben</b><div class="muted">${d.weekday} ${fmtDate(d.date)}</div>`;
        tip.style.display = 'block';
        place(tip, ev);
      } else hideTip();
      return;
    }
    const hit = segAt(ev.target);
    if (hit && menu.style.display !== 'block') {
      focusSegments(svg, 'data-issue', hit.seg.issueKey);
      ev.target.classList.add('hover');
      showTip(hit, ev);
    } else {
      focusSegments(svg, 'data-issue', null);
      hideTip();
    }
    svg.querySelectorAll('.seg.hover').forEach((n) => { if (n !== ev.target) n.classList.remove('hover'); });
  });
  svg.addEventListener('mouseleave', () => {
    hideTip();
    focusSegments(svg, 'data-issue', null);
    svg.querySelectorAll('.seg.hover').forEach((n) => n.classList.remove('hover'));
    svg.querySelectorAll('.dayhit.hover-target').forEach((n) => n.classList.remove('hover-target'));
  });
  const dayAt = (el) => {
    const i = dayIndexAt(el);
    return i == null ? null : last.data.days[i];
  };
  svg.addEventListener('click', (ev) => {
    if (moveMode) {
      const d = dayAt(ev.target);
      if (d && d.date !== moveMode.sourceDate && d.date <= todayYmd()) {
        hideTip();
        const pick = moveMode.onPick;
        chartPick.stop();
        pick(d.date);
      }
      return;
    }
    const hit = segAt(ev.target);
    if (hit) { openIssue(hit.seg); return; }
    const day = dayAt(ev.target);
    if (day) openBooking(day);
  });
  svg.addEventListener('contextmenu', (ev) => {
    if (moveMode) return;
    const hit = segAt(ev.target);
    const day = hit ? hit.day : dayAt(ev.target);
    if (!day) return;
    ev.preventDefault();
    hideTip();
    menu.innerHTML = hit
      ? `<div class="mh">${esc(hit.seg.issueKey)} · ${day.weekday} ${fmtDate(day.date)} · ${fmtH(hit.seg.hours)} h</div>
        ${openable(hit.seg) ? '<button type="button" data-act="open">Ticket in neuem Tab öffnen</button>' : ''}
        <button type="button" data-act="edit">Gebuchte Zeit anpassen / verschieben …</button>
        <button type="button" data-act="book">Weitere Zeit an diesem Tag ergänzen …</button>`
      : `<div class="mh">${day.weekday} ${fmtDate(day.date)}</div>
        <button type="button" data-act="book">Zeiten an diesem Tag ergänzen …</button>`;
    menu.style.display = 'block';
    place(menu, ev);
    menu.onclick = (e) => {
      const act = e.target.getAttribute('data-act');
      hideMenu();
      if (act === 'open') openIssue(hit.seg);
      if (act === 'edit') showEditor(hit);
      if (act === 'book') openBooking(day);
    };
  });
}

/** Legende: Hover hebt die Gruppe im Diagramm hervor (SVG erst beim Ereignis holen – es wird bei Resize ersetzt) */
function wireLegend() {
  const svg = () => app.querySelector('.chartwrap svg');
  app.querySelectorAll('.legend .item[data-key]').forEach((it) => {
    it.addEventListener('mouseenter', () => { if (svg()) focusSegments(svg(), 'data-group', it.getAttribute('data-key')); });
    it.addEventListener('mouseleave', () => { if (svg()) focusSegments(svg(), 'data-group', null); });
  });
}

/**
 * #editor als Overlay über dem Diagramm (unterhalb der Kopfzeile). Das Overlay scrollt nicht selbst:
 * Ist es höher als das Diagramm, wächst das Gadget mit (min-height von #app folgt der Overlay-Höhe).
 */
let ovlObserver = null;
function fitOverlay() {
  const ed = document.getElementById('editor');
  if (!ed || !ed.classList.contains('ovl')) { app.style.minHeight = ''; return; }
  app.style.minHeight = `${ed.offsetTop + ed.offsetHeight + 8}px`;
}
function openOverlay() {
  const ed = document.getElementById('editor');
  const head = app.querySelector('.head');
  ed.style.top = `${head ? head.offsetTop + head.offsetHeight + 4 : 0}px`;
  ed.classList.add('ovl');
  if (ovlObserver) ovlObserver.disconnect();
  ovlObserver = new ResizeObserver(fitOverlay);
  ovlObserver.observe(ed);
  return ed;
}
function releaseOverlay() {
  if (ovlObserver) { ovlObserver.disconnect(); ovlObserver = null; }
  app.style.minHeight = '';
}

function openBooking(day, flash) {
  hideTip();
  hideMenu();
  chartPick.stop();
  const ed = openOverlay();
  const date = day ? day.date : todayYmd();
  ed.innerHTML = `<div class="ovl-top">${flash ? `<div class="flash okc">${esc(flash)}</div>` : ''}<div class="muted small">Offene Zeit:</div>${gapChips(last.data, date)}</div><div class="bk-host"></div>`;
  ed.querySelectorAll('.daychip').forEach((b) => b.addEventListener('click', () => openBooking(last.data.days[Number(b.getAttribute('data-i'))])));
  showBooking(ed.querySelector('.bk-host'), day, todayYmd(), (msg, bookedDate) => {
    reopen = { date: bookedDate || date, flash: msg };
    load(true);
  }, closeEditor);
}

function todayYmd() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

document.addEventListener('click', (ev) => { if (!menu.contains(ev.target)) hideMenu(); });
document.addEventListener('keydown', (ev) => {
  // ←/→ blättern, solange kein Eingabefeld/Overlay aktiv ist
  const ed = document.getElementById('editor');
  if ((ev.key === 'ArrowLeft' || ev.key === 'ArrowRight') && last && !moveMode
    && !/^(INPUT|TEXTAREA|SELECT)$/.test((ev.target && ev.target.tagName) || '')
    && !(ed && ed.classList.contains('ovl'))) {
    setOffset(offset + (ev.key === 'ArrowLeft' ? 1 : -1));
    return;
  }
  if (ev.key !== 'Escape') return;
  hideMenu();
  hideTip();
  // Esc während der Ziel-Tag-Auswahl bricht nur die Auswahl ab
  if (moveMode) chartPick.stop(); else closeEditor();
});

function closeEditor() {
  chartPick.stop();
  const ed = document.getElementById('editor');
  if (ed) { ed.innerHTML = ''; ed.classList.remove('ovl', 'picking'); }
  releaseOverlay();
}

function showEditor({ day, seg }) {
  hideTip();
  const ed = openOverlay();
  const rows = (seg.worklogs || []).map((w) => `
    <tr data-id="${esc(w.id)}">
      <td>${esc(w.startTime || '')}</td>
      <td class="desc">${esc(w.description || '–')}</td>
      <td><input class="dur" value="${fmtH(w.seconds / 3600)}" size="6" aria-label="Dauer"></td>
      <td class="nowrap"><button type="button" class="primary save">Speichern</button> <button type="button" class="move">Verschieben …</button></td>
      <td class="st"></td>
    </tr>`).join('');
  ed.innerHTML = `<div class="editor">
    <div class="ed-h"><span><b>Gebuchte Zeit anpassen</b> – ${esc(seg.issueKey)} ${esc(seg.issueSummary)} · ${day.weekday} ${fmtDate(day.date)}</span>
      <button type="button" class="close" aria-label="Schließen">×</button></div>
    <table><thead><tr><th>Start</th><th>Beschreibung</th><th>Dauer (h:mm)</th><th></th><th></th></tr></thead><tbody>${rows}</tbody></table>
    <p class="muted small">Speichern ändert die Dauer der Tempo-Buchung (abrechenbare Zeit wird mitgeführt), Eingabe z. B. 1:30, 1,5 oder 90m. Verschieben ändert Datum und/oder Ticket; Beschreibung und Startzeit bleiben.</p>
  </div>`;
  ed.querySelector('.close').addEventListener('click', closeEditor);
  ed.querySelectorAll('button.move').forEach((b) => b.addEventListener('click', () => {
    const tr = b.closest('tr');
    if (tr.nextElementSibling && tr.nextElementSibling.classList.contains('moverow')) return;
    const wl = seg.worklogs.find((w) => String(w.id) === tr.getAttribute('data-id'));
    // nur ein Verschiebe-Vorgang gleichzeitig
    ed.querySelectorAll('.moverow').forEach((r) => r.remove());
    moveRow(tr, { ...wl, date: day.date }, seg, todayYmd(), () => load(true), chartPick);
  }));
  ed.querySelectorAll('button.save').forEach((b) => b.addEventListener('click', async () => {
    const tr = b.closest('tr');
    const st = tr.querySelector('.st');
    const seconds = parseDuration(tr.querySelector('.dur').value);
    if (!seconds) { st.className = 'st err'; st.textContent = 'Ungültige Dauer'; return; }
    b.disabled = true;
    st.className = 'st';
    st.textContent = 'Speichere …';
    const r = await invoke('updateWorklog', { id: tr.getAttribute('data-id'), seconds });
    b.disabled = false;
    if (!r.ok) { st.className = 'st err'; st.textContent = r.error; return; }
    st.className = 'st okc';
    st.textContent = `Gespeichert (${fmtH(r.seconds / 3600)} h)`;
    setTimeout(() => load(true), 700);
  }));
}

// ---------- Start ----------

(async () => {
  try { await view.theme.enable(); } catch (e) { /* ältere Hosts */ }
  const ctx = await view.getContext();
  kind = { 'buchungsquote-quota': 'quota', 'buchungsquote-year': 'year' }[ctx.moduleKey] || 'hours';
  siteUrl = ctx.siteUrl || '';
  const saved = (ctx.extension && ctx.extension.gadgetConfiguration) || {};
  // Jahresauswertung hat eigene Vorgaben (Zeitraum rolling, je Monat)
  cfg = kind === 'year' ? { mode: 'rolling', group: 'month', display: 'both', criterion: '', ...saved } : { ...DEFAULT_CFG, ...saved };
  if (kind === 'year' && cfg.mode !== 'calendar') cfg.mode = 'rolling';
  if (ctx.extension && ctx.extension.entryPoint === 'edit') { renderEdit(); return; }
  await load(false);
  let t;
  new ResizeObserver(() => {
    clearTimeout(t);
    t = setTimeout(() => { if (last && Math.abs(width() - lastWidth) > 4) redrawChart(); }, 150);
  }).observe(document.body);
})();
