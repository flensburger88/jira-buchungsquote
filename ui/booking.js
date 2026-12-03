// Buchen-Dialog, Ticketauswahl und Verschieben (Stunden-Gadget)
import { invoke } from '@forge/bridge';
import { esc, fmtH, fmtDate, fmtStep } from './chart.js';
import { parseDuration } from './duration.mjs';

// Dauer-Vorschlag im 5-Minuten-Raster, mindestens 5 Minuten
const roundStep = (h) => Math.max(5, Math.round((h * 60) / 5) * 5) / 60;

/**
 * Ticketauswahl mit Suche. Liefert {get(), set(key, summary)}.
 * Nur Tickets, auf die der Nutzer buchen darf (Prüfung im Backend).
 */
export function issuePicker(root, initial) {
  root.innerHTML = `<div class="picker">
      <input class="pk-in" placeholder="Ticket-Key oder Suchbegriff …" autocomplete="off">
      <div class="pk-sel muted small"></div>
      <div class="pk-res"></div>
    </div>`;
  const input = root.querySelector('.pk-in');
  const sel = root.querySelector('.pk-sel');
  const res = root.querySelector('.pk-res');
  let value = null;
  const set = (key, summary) => {
    value = key;
    input.value = key;
    sel.textContent = summary ? `${key} – ${summary}` : key;
    res.innerHTML = '';
  };
  if (initial) set(initial.issueKey, initial.summary);
  let timer;
  let seq = 0;
  input.addEventListener('input', () => {
    value = /^[A-Z][A-Z0-9_]+-\d+$/.test(input.value.trim().toUpperCase()) ? input.value.trim().toUpperCase() : null;
    sel.textContent = value ? `${value} (wird beim Speichern geprüft)` : '';
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const q = input.value.trim();
      if (q.length < 2) { res.innerHTML = ''; return; }
      const my = ++seq;
      res.innerHTML = '<div class="muted small">Suche …</div>';
      const r = await invoke('searchIssues', { query: q });
      if (my !== seq) return;
      if (!r.ok) { res.innerHTML = `<div class="err small">${esc(r.error)}</div>`; return; }
      res.innerHTML = r.issues.length
        ? r.issues.map((i) => `<button type="button" class="pk-opt" data-k="${esc(i.issueKey)}" data-s="${esc(i.summary)}"><b>${esc(i.issueKey)}</b> ${esc(i.summary)}</button>`).join('')
        : '<div class="muted small">Keine buchbaren Tickets gefunden.</div>';
    }, 300);
  });
  res.addEventListener('click', (e) => {
    const b = e.target.closest('.pk-opt');
    if (b) set(b.getAttribute('data-k'), b.getAttribute('data-s'));
  });
  return { get: () => value, set };
}

/**
 * Buchen-Dialog für einen Tag.
 * @param {HTMLElement} ed  Container
 * @param {{date, weekday, gapFull, gapLow}} day
 * @param {() => void} onDone  nach erfolgreicher Buchung
 */
export async function showBooking(ed, day, today, onDone, onClose) {
  const date = day ? day.date : today;
  const gap = day ? day.gapFull : 0;
  const defH = gap >= 5 / 60 ? roundStep(gap) : 0.5;
  ed.innerHTML = `<div class="editor booking">
    <div class="ed-h"><span><b>Zeiten ergänzen</b>${day ? ` – ${day.weekday} ${fmtDate(day.date)}` : ''}${gap >= 5 / 60 ? ` · offen ${fmtStep(gap * 3600)}` : ''}</span>
      <button type="button" class="close" aria-label="Schließen">×</button></div>
    <div class="bk-grid">
      <label>Datum<input type="date" class="bk-date" value="${esc(date)}" max="${esc(today)}"></label>
      <label>Start<input class="bk-start" value="08:00" size="5"></label>
      <label>Dauer (h:mm)<input class="bk-dur" value="${fmtH(defH)}" size="6"></label>
      <label class="bk-wide">Ticket<div class="bk-picker"></div></label>
      <label class="bk-wide">Beschreibung<input class="bk-desc" placeholder="optional"></label>
    </div>
    <div class="bk-actions"><button type="button" class="primary bk-save">Buchen</button> <span class="st"></span></div>
    <div class="bk-lists"><div class="muted small">Lade Vorschläge …</div></div>
  </div>`;
  ed.querySelector('.close').addEventListener('click', () => { if (onClose) onClose(); else ed.innerHTML = ''; });
  const picker = issuePicker(ed.querySelector('.bk-picker'));
  const st = ed.querySelector('.st');
  const lists = ed.querySelector('.bk-lists');

  async function loadContext() {
    const d = ed.querySelector('.bk-date').value;
    lists.innerHTML = '<div class="muted small">Lade Vorschläge …</div>';
    const r = await invoke('getBookingContext', { date: d });
    if (!r.ok) { lists.innerHTML = `<div class="err small">${esc(r.error)}</div>`; return; }
    ed.querySelector('.bk-start').value = r.startTime;
    const sug = r.suggestions.length
      ? `<table class="sugtbl"><thead><tr><th>Ticket</th><th>Laut Verlauf</th><th>Gebucht</th><th>Nicht erfasst</th></tr></thead><tbody>${
        r.suggestions.map((s) => `<tr class="sugrow${s.missingSeconds > 0 ? '' : ' done'}" data-k="${esc(s.issueKey)}" data-s="${esc(s.summary)}" data-d="${s.suggestedSeconds}" title="Übernehmen: Ticket und Dauer ins Formular">
          <td><b>${esc(s.issueKey)}</b> ${esc(s.summary)}</td>
          <td class="nowrap">${esc(s.first)}${s.last !== s.first ? `–${esc(s.last)}` : ''} <span class="muted small">· ${s.count} Aktion${s.count === 1 ? '' : 'en'}${s.comments ? `, ${s.comments} Komm.` : ''}${s.sessions > 1 ? `, ${s.sessions} Blöcke` : ''} ≈ ${fmtStep(s.estimatedSeconds)}</span></td>
          <td class="nowrap">${s.bookedSeconds > 0 ? fmtStep(s.bookedSeconds) : '–'}</td>
          <td class="nowrap miss">${s.missingSeconds > 0 ? `<b>${fmtStep(s.missingSeconds)}</b> zusätzlich erfassen` : '<span class="okc">✓ erfasst</span>'}</td>
        </tr>`).join('')}</tbody></table>`
      : '<div class="muted small">Keine eigene Jira-Aktivität an diesem Tag gefunden.</div>';
    const rec = r.recent.length
      ? r.recent.map((x) => `<button type="button" class="chip" data-k="${esc(x.issueKey)}" data-s="${esc(x.summary)}" title="${esc(x.summary)}">${esc(x.issueKey)}</button>`).join('')
      : '<span class="muted small">–</span>';
    lists.innerHTML = `<h4>Vorschläge aus deiner Jira-Aktivität <span class="muted small">(größte nicht erfasste Zeit zuerst · Zeile anklicken übernimmt Ticket und Dauer)</span></h4><div class="suglist">${sug}</div>
      <h4>Zuletzt gebucht</h4><div class="chips">${rec}</div>`;
  }

  lists.addEventListener('click', (e) => {
    const b = e.target.closest('[data-k]');
    if (!b) return;
    picker.set(b.getAttribute('data-k'), b.getAttribute('data-s'));
    const d = Number(b.getAttribute('data-d'));
    if (d) ed.querySelector('.bk-dur').value = fmtH(d / 3600);
  });
  ed.querySelector('.bk-date').addEventListener('change', loadContext);
  ed.querySelector('.bk-save').addEventListener('click', async (e) => {
    const btn = e.target;
    const issueKey = picker.get();
    const seconds = parseDuration(ed.querySelector('.bk-dur').value);
    const startTime = ed.querySelector('.bk-start').value.trim().padStart(5, '0');
    if (!issueKey) { st.className = 'st err'; st.textContent = 'Bitte ein Ticket wählen.'; return; }
    if (!seconds) { st.className = 'st err'; st.textContent = 'Ungültige Dauer.'; return; }
    btn.disabled = true;
    st.className = 'st';
    st.textContent = 'Buche …';
    const r = await invoke('createWorklog', {
      issueKey, seconds, startTime, date: ed.querySelector('.bk-date').value, description: ed.querySelector('.bk-desc').value,
    });
    btn.disabled = false;
    if (!r.ok) { st.className = 'st err'; st.textContent = r.error; return; }
    st.className = 'st okc';
    const msg = `Gebucht: ${fmtH(seconds / 3600)} h auf ${r.issueKey}`;
    st.textContent = msg;
    setTimeout(() => onDone(msg, ed.querySelector('.bk-date').value), 800);
  });
  loadContext();
}

const WEEKDAY_LONG = { Mo: 'Montag', Di: 'Dienstag', Mi: 'Mittwoch', Do: 'Donnerstag', Fr: 'Freitag', Sa: 'Samstag', So: 'Sonntag' };
const WD = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const dayName = (ymd) => {
  const [y, m, d] = ymd.split('-').map(Number);
  return `${WEEKDAY_LONG[WD[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]]} (${fmtDate(ymd)})`;
};

/**
 * Zeile im Editor: Verschieben auf anderes Datum/Ticket.
 * chartPick.start({sourceDate, onPick}) markiert im Diagramm die möglichen Ziel-Tage;
 * ein Klick auf einen Tag fragt direkt nach Bestätigung (Datumsauswahl optional).
 */
export function moveRow(tr, wl, seg, today, onDone, chartPick) {
  const box = document.createElement('tr');
  box.className = 'moverow';
  box.innerHTML = `<td colspan="5">
    <div class="mv-hint"><button type="button" class="mv-pick">Ziel-Tag im Diagramm wählen …</button> oder Datum unten eingeben.</div>
    <div class="mv-confirm"></div>
    <div class="bk-grid">
      <label>Neues Datum<input type="date" class="mv-date" value="${esc(wl.date)}" max="${esc(today)}"></label>
      <label class="bk-wide">Ticket (optional ändern)<div class="mv-picker"></div></label>
    </div>
    <div class="bk-actions"><button type="button" class="primary mv-save">Verschieben</button> <button type="button" class="mv-cancel">Abbrechen</button> <span class="st"></span></div></td>`;
  tr.after(box);
  const picker = issuePicker(box.querySelector('.mv-picker'), { issueKey: seg.issueKey, summary: seg.issueSummary });
  const st = box.querySelector('.st');
  const confirmBox = box.querySelector('.mv-confirm');
  const close = () => { if (chartPick) chartPick.stop(); box.remove(); };
  box.querySelector('.mv-cancel').addEventListener('click', close);

  async function doMove(date, btn) {
    const seconds = parseDuration(tr.querySelector('.dur').value) || wl.seconds;
    const issueKey = picker.get();
    if (!issueKey) { st.className = 'st err'; st.textContent = 'Bitte ein Ticket wählen.'; return; }
    if (btn) btn.disabled = true;
    st.className = 'st';
    st.textContent = 'Verschiebe …';
    const r = await invoke('updateWorklog', { id: wl.id, seconds, date, issueKey });
    if (btn) btn.disabled = false;
    if (!r.ok) { st.className = 'st err'; st.textContent = r.error; return; }
    if (chartPick) chartPick.stop();
    st.className = 'st okc';
    st.textContent = 'Verschoben.';
    setTimeout(onDone, 700);
  }

  box.querySelector('.mv-save').addEventListener('click', (e) => doMove(box.querySelector('.mv-date').value, e.target));

  const startPick = () => chartPick.start({
    sourceDate: wl.date,
    onPick: (date) => {
      box.querySelector('.mv-date').value = date;
      const seconds = parseDuration(tr.querySelector('.dur').value) || wl.seconds;
      const key = picker.get() || seg.issueKey;
      confirmBox.innerHTML = `<div class="confirm"><span><b>${fmtH(seconds / 3600)} h / ${esc(key)}</b> wird von ${esc(dayName(wl.date))} nach <b>${esc(dayName(date))}</b> verschoben – OK?</span>
        <span><button type="button" class="primary mv-ok">OK</button> <button type="button" class="mv-no">Abbrechen</button></span></div>`;
      confirmBox.querySelector('.mv-ok').addEventListener('click', (e) => doMove(date, e.target));
      confirmBox.querySelector('.mv-no').addEventListener('click', () => { confirmBox.innerHTML = ''; });
    },
  });
  if (chartPick) box.querySelector('.mv-pick').addEventListener('click', startPick);
  else box.querySelector('.mv-pick').remove();
}
