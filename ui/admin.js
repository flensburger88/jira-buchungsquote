import { invoke, view } from '@forge/bridge';

const app = document.getElementById('app');
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let state = { settings: null, tbUsers: [], mapping: {}, names: {}, sources: { system: [], custom: [], attributes: [] }, dims: [], yearly: { enabled: false, criteria: [] } };

function msg(text, kind = 'ok') {
  const el = document.getElementById('msg');
  el.className = kind;
  el.textContent = text;
}

function mappingRows() {
  const entries = Object.entries(state.mapping);
  if (!entries.length) return '<tr><td colspan="3" class="muted">Keine manuelle Zuordnung – es wird automatisch über E-Mail bzw. Namen zugeordnet.</td></tr>';
  return entries.map(([acc, tb]) => {
    const tbu = state.tbUsers.find((u) => u.id === tb);
    return `<tr><td>${esc(state.names[acc] || acc)}<div class="muted small">${esc(acc)}</div></td><td>${esc(tbu ? tbu.name : tb)}</td>
      <td><button type="button" data-del="${esc(acc)}">Entfernen</button></td></tr>`;
  }).join('');
}

// ---------- Gruppierungs-Dimensionen ----------

const TEMPO_SOURCES = [
  ['tempo:billable', 'Tempo: abrechenbar / nicht abrechenbar'],
  ['tempo:customer', 'Tempo: Kunde des Accounts'],
  ['tempo:account', 'Tempo: Account'],
];

/** Auswahlliste aller Quellen; unbekannte (gespeicherte) Quelle bleibt sichtbar */
function sourceOptions(current) {
  const opt = (v, label) => `<option value="${esc(v)}" ${v === current ? 'selected' : ''}>${esc(label)}</option>`;
  const src = state.sources;
  const groups = [
    ['Tempo', TEMPO_SOURCES.map(([v, l]) => opt(v, l))],
    ['Tempo-Arbeitsattribute', src.attributes.map((a) => opt(`tempo:attr:${a.key}`, a.name))],
    ['Jira', [opt('project:category', 'Projektkategorie'), ...src.system.map((f) => opt(`jira:${f.id}`, f.name))]],
    ['Jira-Felder (benutzerdefiniert)', src.custom.map((f) => opt(`jira:${f.id}`, `${f.name} (${f.id})`))],
  ];
  const known = groups.some(([, o]) => o.some((x) => x.includes(`value="${esc(current)}"`)));
  let h = current && !known ? opt(current, current) : '';
  if (!current) h += '<option value="" selected disabled>– Quelle wählen –</option>';
  for (const [label, o] of groups) if (o.length) h += `<optgroup label="${esc(label)}">${o.join('')}</optgroup>`;
  return h;
}

function dimRows() {
  const fixed = '<tr class="muted"><td>Projekt</td><td>Jira-Projekt</td><td>immer</td></tr><tr class="muted"><td>Ticket (Story)</td><td>Jira-Ticket</td><td>immer</td></tr>';
  return fixed + state.dims.map((d, i) => `<tr data-i="${i}">
    <td><input class="dlabel" value="${esc(d.label)}" maxlength="40" placeholder="z. B. Kunde"></td>
    <td><select class="dsource">${sourceOptions(d.source)}</select></td>
    <td><button type="button" class="ddel">Entfernen</button></td></tr>`).join('');
}

function wireDims() {
  const tb = document.getElementById('dimrows');
  tb.innerHTML = dimRows();
  tb.querySelectorAll('tr[data-i]').forEach((tr) => {
    const d = state.dims[Number(tr.getAttribute('data-i'))];
    tr.querySelector('.dlabel').addEventListener('input', (e) => { d.label = e.target.value; });
    tr.querySelector('.dsource').addEventListener('change', (e) => {
      d.source = e.target.value;
      // Bezeichnung vorbelegen und mitziehen, solange keine eigene eingegeben wurde
      if (!d.label || d.label === d.autoLabel) {
        d.label = e.target.selectedOptions[0].textContent.replace(/^Tempo: /, '').replace(/ \(customfield_\d+\)$/, '');
        d.autoLabel = d.label;
        tr.querySelector('.dlabel').value = d.label;
      }
    });
    tr.querySelector('.ddel').addEventListener('click', () => { state.dims.splice(state.dims.indexOf(d), 1); wireDims(); });
  });
  document.getElementById('adddim').disabled = state.dims.length >= 12;
}

// ---------- Jahresauswertung: JQL-Kriterien ----------

function critRows() {
  if (!state.yearly.criteria.length) return '<tr><td colspan="3" class="muted">Noch kein Kriterium – ohne Kriterium zeigt das Gadget nur einen Hinweis.</td></tr>';
  return state.yearly.criteria.map((c, i) => `<tr data-i="${i}">
    <td><input class="clabel" value="${esc(c.label)}" maxlength="60" placeholder="z. B. Bezahlte Kundentickets"></td>
    <td><textarea class="cjql" rows="2" placeholder='z. B. project in (AO, VB) AND "Abrechenbar" = Ja'>${esc(c.jql)}</textarea>
      <div class="small cres"></div></td>
    <td class="nowrap"><button type="button" class="ctest">JQL prüfen</button> <button type="button" class="cdel">Entfernen</button></td></tr>`).join('');
}

function wireCriteria() {
  const tb = document.getElementById('critrows');
  tb.innerHTML = critRows();
  tb.querySelectorAll('tr[data-i]').forEach((tr) => {
    const c = state.yearly.criteria[Number(tr.getAttribute('data-i'))];
    tr.querySelector('.clabel').addEventListener('input', (e) => { c.label = e.target.value; });
    tr.querySelector('.cjql').addEventListener('input', (e) => { c.jql = e.target.value; });
    tr.querySelector('.cdel').addEventListener('click', () => { state.yearly.criteria.splice(state.yearly.criteria.indexOf(c), 1); wireCriteria(); });
    tr.querySelector('.ctest').addEventListener('click', async () => {
      const out = tr.querySelector('.cres');
      out.className = 'small cres muted';
      out.textContent = 'Prüfe …';
      const r = await invoke('testJql', { jql: c.jql });
      out.className = `small cres ${r.ok ? 'okc' : 'err'}`;
      out.textContent = r.ok ? `Gültig – ca. ${r.count} Tickets` : r.error;
    });
  });
  document.getElementById('addcrit').disabled = state.yearly.criteria.length >= 10;
}

function render() {
  const s = state.settings;
  app.innerHTML = `
  <div id="msg"></div>
  <form id="f">
    <section>
      <h3>Zugangsdaten</h3>
      <p class="muted">Die Werte werden verschlüsselt im Forge-Speicher der App abgelegt und nie an den Browser zurückgegeben. Feld leer lassen = bisherigen Wert behalten.</p>
      <label>Tempo-API-Token <span class="muted">(${s.tempoToken ? `gesetzt ${esc(s.tempoToken)}` : 'nicht gesetzt'})</span>
        <input type="password" name="tempoToken" autocomplete="off" placeholder="Neuen Token eingeben …"></label>
      <label>Timebutler-API-Key (Admin-API v1) <span class="muted">(${s.tbApiKey ? `gesetzt ${esc(s.tbApiKey)}` : 'nicht gesetzt'})</span>
        <input type="password" name="tbApiKey" autocomplete="off" placeholder="Neuen Key eingeben …"></label>
    </section>
    <section>
      <h3>Schwellen und Cache</h3>
      <div class="row">
        <label>Untere Schwelle (rote Linie) %<input type="number" name="low" min="1" max="999" value="${s.low}"></label>
        <label>Obere Schwelle (Überschreitung) %<input type="number" name="high" min="1" max="999" value="${s.high}"></label>
        <label>Cache je Nutzer (Minuten, 0 = aus)<input type="number" name="cacheMinutes" min="0" max="60" value="${s.cacheMinutes}"></label>
      </div>
    </section>
    <section>
      <h3>Gruppierungen im Stunden-Gadget</h3>
      <p class="muted">Nach diesen Dimensionen können Nutzer die Jira-Balken in ihrem Gadget farbig aufteilen. Projekt und Ticket gibt es immer; weitere kommen aus einem beliebigen Jira-Feld, der Projektkategorie oder aus Tempo. Buchungen ohne Wert erscheinen grau als „ohne …“.</p>
      <table class="dims"><thead><tr><th>Bezeichnung</th><th>Quelle</th><th></th></tr></thead><tbody id="dimrows"></tbody></table>
      <div class="buttons"><button type="button" id="adddim">Dimension hinzufügen</button></div>
    </section>
    <section>
      <h3>Jahresauswertung</h3>
      <p class="muted">Gadget „Buchungsquote – Jahresauswertung“: Arbeitszeit aus Timebutler gegen die Jira-Stunden in Tickets, die ein JQL-Kriterium erfüllen (z. B. bezahlte Kundentickets), je Monat oder Quartal über ein Jahr. Jeder Nutzer sieht nur seine eigenen Zahlen.</p>
      <label class="inline"><input type="checkbox" id="yenabled" ${state.yearly.enabled ? 'checked' : ''}> Gadget freischalten</label>
      <table class="dims"><thead><tr><th>Bezeichnung</th><th>JQL-Kriterium</th><th></th></tr></thead><tbody id="critrows"></tbody></table>
      <div class="buttons"><button type="button" id="addcrit">Kriterium hinzufügen</button></div>
    </section>
    <section>
      <h3>Manuelle Nutzerzuordnung (optional)</h3>
      <p class="muted">Nur nötig, wenn E-Mail-Adresse und Name in Jira und Timebutler nicht übereinstimmen.</p>
      <table><thead><tr><th>Jira-Nutzer</th><th>Timebutler-Nutzer</th><th></th></tr></thead><tbody id="maprows">${mappingRows()}</tbody></table>
      <div class="row">
        <label>Jira-Nutzer suchen<input id="jq" placeholder="Name …"></label>
        <label>Treffer<select id="jsel"><option value="">–</option></select></label>
        <label>Timebutler-Nutzer<select id="tsel"><option value="">–</option>${state.tbUsers.map((u) => `<option value="${esc(u.id)}">${esc(u.name)}</option>`).join('')}</select></label>
        <label>&nbsp;<button type="button" id="addmap">Hinzufügen</button></label>
      </div>
    </section>
    <div class="buttons">
      <button class="primary" type="submit">Speichern</button>
      <button type="button" id="test">Verbindung testen</button>
    </div>
  </form>`;

  document.getElementById('f').addEventListener('submit', save);
  wireDims();
  wireCriteria();
  document.getElementById('yenabled').addEventListener('change', (e) => { state.yearly.enabled = e.target.checked; });
  document.getElementById('addcrit').addEventListener('click', () => { state.yearly.criteria.push({ id: '', label: '', jql: '' }); wireCriteria(); });
  document.getElementById('adddim').addEventListener('click', () => { state.dims.push({ id: '', label: '', source: '' }); wireDims(); });
  document.getElementById('test').addEventListener('click', test);
  document.getElementById('maprows').addEventListener('click', (e) => {
    const acc = e.target.getAttribute('data-del');
    if (acc) { delete state.mapping[acc]; document.getElementById('maprows').innerHTML = mappingRows(); }
  });
  let timer;
  document.getElementById('jq').addEventListener('input', (e) => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const r = await invoke('findJiraUser', { query: e.target.value });
      const sel = document.getElementById('jsel');
      sel.innerHTML = (r.users || []).map((u) => `<option value="${esc(u.accountId)}">${esc(u.name)}</option>`).join('') || '<option value="">–</option>';
      for (const u of r.users || []) state.names[u.accountId] = u.name;
    }, 350);
  });
  document.getElementById('addmap').addEventListener('click', () => {
    const acc = document.getElementById('jsel').value;
    const tb = document.getElementById('tsel').value;
    if (!acc || !tb) return msg('Bitte Jira- und Timebutler-Nutzer wählen.', 'error');
    state.mapping[acc] = tb;
    document.getElementById('maprows').innerHTML = mappingRows();
    msg('Zuordnung hinzugefügt – zum Übernehmen „Speichern“ klicken.', 'info');
  });
}

async function save(e) {
  e.preventDefault();
  const f = new FormData(e.target);
  const payload = {
    tempoToken: f.get('tempoToken'), tbApiKey: f.get('tbApiKey'),
    low: f.get('low'), high: f.get('high'), cacheMinutes: f.get('cacheMinutes'), mapping: state.mapping,
    dimensions: state.dims.map((d) => ({ id: d.id, label: d.label.trim(), source: d.source })),
    yearly: { enabled: state.yearly.enabled, criteria: state.yearly.criteria.map((c) => ({ id: c.id, label: c.label.trim(), jql: c.jql.trim() })) },
  };
  const bad = payload.dimensions.find((d) => !d.label || !d.source);
  if (bad) return msg('Jede Gruppierung braucht eine Bezeichnung und eine Quelle.', 'error');
  if (payload.yearly.criteria.some((c) => !c.label || !c.jql)) return msg('Jedes Kriterium braucht eine Bezeichnung und eine JQL.', 'error');
  const r = await invoke('saveSettings', payload);
  if (!r.ok) return msg(r.error, 'error');
  await init('Gespeichert. Alle Nutzer-Caches wurden verworfen.');
}

async function test() {
  msg('Teste …', 'info');
  const r = await invoke('testConnection');
  if (!r.ok) return msg(r.error, 'error');
  msg(`Tempo: ${r.result.tempo} · Timebutler: ${r.result.timebutler}`, r.result.tempo === 'OK' && r.result.timebutler.startsWith('OK') ? 'ok' : 'error');
}

async function init(message) {
  const r = await invoke('getSettings');
  if (!r.ok) { app.innerHTML = `<div class="error">${esc(r.error)}</div>`; return; }
  state.settings = r.settings;
  state.mapping = { ...(r.settings.mapping || {}) };
  state.dims = (r.settings.dimensions || []).map((d) => ({ ...d }));
  const y = r.settings.yearly || {};
  state.yearly = { enabled: Boolean(y.enabled), criteria: (y.criteria || []).map((c) => ({ ...c })) };
  const [u, src] = await Promise.all([invoke('listTbUsers'), invoke('listDimensionSources').catch(() => ({ ok: false }))]);
  state.tbUsers = u.ok ? u.users : [];
  if (src.ok) state.sources = { system: src.system, custom: src.custom, attributes: src.attributes };
  render();
  if (message) msg(message, 'ok');
}

(async () => {
  try { await view.theme.enable(); } catch (e) { /* ignore */ }
  init().catch((e) => { app.innerHTML = `<div class="error">${esc(e.message || e)}</div>`; });
})();
