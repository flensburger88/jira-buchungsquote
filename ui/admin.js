import { invoke, view } from '@forge/bridge';

const app = document.getElementById('app');
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let state = { settings: null, tbUsers: [], mapping: {}, names: {} };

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
  };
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
  const u = await invoke('listTbUsers');
  state.tbUsers = u.ok ? u.users : [];
  render();
  if (message) msg(message, 'ok');
}

(async () => {
  try { await view.theme.enable(); } catch (e) { /* ignore */ }
  init().catch((e) => { app.innerHTML = `<div class="error">${esc(e.message || e)}</div>`; });
})();
