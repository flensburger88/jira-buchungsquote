// Jahresauswertung: Darstellung (Daten -> HTML/SVG-String, ohne Forge-Abhängigkeit, lokal testbar)
import { esc, fmtH, fmtDate, navButton, NAV_W } from './chart.js';

const CRIT = '#1868DB'; // Stunden im Kriterium
const OTHER_JIRA = '#85B8FF'; // übrige Jira-Stunden

/** Zeitraum in Worten */
export function yearPeriodLabel(data) {
  const y = data.from.slice(0, 4);
  if (data.mode === 'calendar') return data.offset ? `Kalenderjahr ${y}` : `laufendes Kalenderjahr ${y} (bis heute)`;
  if (!data.offset) return 'letzte 365 Tage';
  return `${fmtDate(data.from)}${data.from.slice(0, 4)}–${fmtDate(data.to)}${data.to.slice(0, 4)}`;
}

function header(data, meta) {
  const t = data.totals;
  const label = esc(data.criterion.label);
  let h = '<div class="head"><div class="kpi">';
  if (t.critShare === null) h += '<b class="big">–</b> keine Timebutler-Zeit im Zeitraum';
  else h += `<b class="big crit">${t.critShare} %</b> der Arbeitszeit in „${label}“`;
  h += `<div class="muted">${esc(yearPeriodLabel(data))} · ${label} ${fmtH(t.critHours)} h von ${fmtH(t.tbHours)} h Timebutler`;
  h += ` · Jira gesamt ${fmtH(t.jiraHours)} h${t.jiraShare === null ? '' : ` (${t.jiraShare} %)`}</div></div>`;
  h += `<div class="actions"><span class="muted">${esc(meta || '')}</span>`;
  if (data.offset) h += '<button id="navtoday" type="button" title="Zurück zum aktuellen Zeitraum">Heute</button>';
  h += '<button id="refresh" type="button">Aktualisieren</button></div></div>';
  return h;
}

function niceStep(max, ticks) {
  const raw = max / ticks;
  const pow = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw) || raw;
}

/** Balken je Monat/Quartal: Timebutler hinten, davor Jira gestapelt (Kriterium unten, übrige Jira-Zeit oben) */
export function yearChart(data, width) {
  const bs = data.buckets;
  const W = Math.max(320, width); const H = 260; const L = 46; const R = 8; const T = 24; const B = 38;
  const pw = W - L - R; const ph = H - T - B;
  const maxV = Math.max(10, ...bs.map((b) => Math.max(b.tbHours, b.jiraHours)));
  const step = niceStep(maxV * 1.08, 5);
  const yMax = Math.ceil((maxV * 1.08) / step) * step;
  const y = (v) => T + ph - (v / yMax) * ph;
  const cw = pw / Math.max(bs.length, 1);
  const tbw = Math.min(cw * 0.8, 120);
  const jw = Math.min(cw * 0.46, 64);
  const compact = cw < 58;
  let s = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Stunden je Abschnitt">`;
  for (let v = 0; v <= yMax + 1e-9; v += step) {
    s += `<line class="grid" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/>`;
    s += `<text class="muted" x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${v}h</text>`;
  }
  bs.forEach((b, i) => {
    const x0 = L + i * cw;
    const cx = x0 + cw / 2;
    const tip = `${b.label}${b.partial ? ` (${fmtDate(b.from)}–${fmtDate(b.to)})` : ''}: Timebutler ${fmtH(b.tbHours)} h · ${data.criterion.label} ${fmtH(b.critHours)} h · Jira gesamt ${fmtH(b.jiraHours)} h`;
    s += `<g><title>${esc(tip)}</title>`;
    if (b.tbHours > 0) s += `<rect class="tbbar" x="${x0 + (cw - tbw) / 2}" y="${y(b.tbHours)}" width="${tbw}" height="${y(0) - y(b.tbHours)}" rx="2"/>`;
    const other = Math.max(0, b.jiraHours - b.critHours);
    if (b.critHours > 0) s += `<rect x="${x0 + (cw - jw) / 2}" y="${y(b.critHours)}" width="${jw}" height="${Math.max(y(0) - y(b.critHours), 1)}" fill="${CRIT}"/>`;
    if (other > 0) s += `<rect x="${x0 + (cw - jw) / 2}" y="${y(b.jiraHours)}" width="${jw}" height="${Math.max(y(b.critHours) - y(b.jiraHours), 1)}" fill="${OTHER_JIRA}"/>`;
    s += '</g>';
    if (b.critShare !== null) s += `<text class="crit-t" x="${cx}" y="${T - 8}" text-anchor="middle" font-weight="600" font-size="${compact ? 9 : 11}">${b.critShare}${compact ? '' : ' %'}</text>`;
    s += `<text x="${cx}" y="${H - B + 15}" text-anchor="middle" font-weight="600" font-size="${compact ? 9 : 11}">${esc(b.label)}${b.partial ? '*' : ''}</text>`;
    // zweite Zeile nur, wenn „123:45 / 150:00“ hineinpasst
    if (cw >= 92) s += `<text class="muted" x="${cx}" y="${H - B + 30}" text-anchor="middle">${fmtH(b.critHours)} / ${fmtH(b.tbHours)}</text>`;
  });
  return `${s}</svg>`;
}

export function yearLegend(data) {
  const partial = data.buckets.some((b) => b.partial);
  return `<div class="legend">
    <span><span class="sw" style="background:var(--tb-light);border:1px solid var(--tb)"></span>Arbeitszeit (Timebutler)</span>
    <span><span class="sw" style="background:${CRIT}"></span>${esc(data.criterion.label)}</span>
    <span><span class="sw" style="background:${OTHER_JIRA}"></span>übrige Jira-Zeit</span>
    <span class="muted">Zahl oben: Anteil „${esc(data.criterion.label)}“ an der Arbeitszeit${partial ? ' · * angeschnittener Abschnitt' : ''}</span>
  </div>`;
}

export function yearTable(data) {
  const label = esc(data.criterion.label);
  const p = (v) => (v === null ? '–' : `${v} %`);
  let h = `<table><thead><tr><th>Zeitraum</th><th>Arbeitszeit</th><th>Jira gesamt</th><th>${label}</th><th>Anteil an Arbeitszeit</th><th>Anteil an Jira</th></tr></thead><tbody>`;
  for (const b of data.buckets) {
    h += `<tr><td>${esc(b.label)}${b.partial ? ` <span class="muted small">(${fmtDate(b.from)}–${fmtDate(b.to)})</span>` : ''}</td><td>${fmtH(b.tbHours)}</td><td>${fmtH(b.jiraHours)}</td><td>${fmtH(b.critHours)}</td><td class="q">${p(b.critShare)}</td><td>${p(b.critOfJira)}</td></tr>`;
  }
  const t = data.totals;
  h += `<tr class="sum"><td>Summe</td><td>${fmtH(t.tbHours)}</td><td>${fmtH(t.jiraHours)}</td><td>${fmtH(t.critHours)}</td><td class="q">${p(t.critShare)}</td><td>${p(t.critOfJira)}</td></tr>`;
  return `${h}</tbody></table>`;
}

export function yearChartHtml(data, width) {
  return yearChart(data, width - 2 * NAV_W);
}

export function renderYear(data, cfg, meta, width, loading = false) {
  const display = cfg.display || 'both';
  let h = header(data, meta);
  if (display !== 'numbers') {
    h += `<div class="chartwrap">${navButton('prev', data, loading)}<div class="chartbox">${yearChartHtml(data, width)}</div>${navButton('next', data, loading)}</div>`;
    h += yearLegend(data);
  } else {
    h += `<div class="navrow">${navButton('prev', data, loading)}<span class="muted">${esc(yearPeriodLabel(data))}</span>${navButton('next', data, loading)}</div>`;
  }
  if (display !== 'bars') h += yearTable(data);
  return h;
}
