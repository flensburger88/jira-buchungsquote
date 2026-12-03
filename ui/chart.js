// Reine Darstellung: Daten -> HTML/SVG-String (ohne Forge-Abhängigkeit, lokal testbar)

const PALETTE = ['#1868DB', '#22A06B', '#E56910', '#8F7EE7', '#CF4E9B', '#2898BD',
  '#B38600', '#6A9A23', '#5E4DB2', '#0B8378', '#A54800', '#943D73',
  '#85B8FF', '#4BCE97', '#FEA362', '#B8ACF6', '#F797D2', '#6CC3E0', '#D3A000', '#82B536'];
const OTHER = '#8590A2';

export const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function fmtH(h) {
  const m = Math.round(h * 60);
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
}

/** Sekunden -> "35 min" bzw. "1:15 h", auf 5 Minuten gerundet */
export function fmtStep(seconds) {
  const m = Math.round(seconds / 300) * 5;
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')} h`;
}

export const fmtDate = (ymd) => `${ymd.slice(8, 10)}.${ymd.slice(5, 7)}.`;

const RANGE_LABEL = { last7: 'letzte 7 Tage', week: 'aktuelle Woche', month: 'aktueller Monat' };
const WEEKEND_LABEL = { skip: ' · ohne Wochenenden', skipEmpty: ' · leere Wochenenden ausgeblendet', all: '' };

export function rangeLabel(data) {
  const r = data.mode === 'flex' ? `letzte ${data.flexDays} Tage` : RANGE_LABEL[data.mode] || '';
  return `${r}${WEEKEND_LABEL[data.weekends] || ''}`;
}

/** Farbe je Projekt oder Ticket, stabil nach Gesamtstunden sortiert. */
export function buildGroups(days, colorBy) {
  const totals = new Map();
  for (const d of days) {
    for (const s of d.segments) {
      const key = colorBy === 'ticket' ? s.issueKey : s.projectKey;
      const label = colorBy === 'ticket' ? `${s.issueKey} ${s.issueSummary}` : `${s.projectKey} – ${s.projectName}`;
      const g = totals.get(key) || { key, label, hours: 0 };
      g.hours += s.hours;
      totals.set(key, g);
    }
  }
  const sorted = [...totals.values()].sort((a, b) => b.hours - a.hours);
  const limit = PALETTE.length - 1;
  sorted.forEach((g, i) => {
    if (sorted.length > PALETTE.length && i >= limit) { g.color = OTHER; g.other = true; } else g.color = PALETTE[i];
  });
  return new Map(sorted.map((g) => [g.key, g]));
}

function niceStep(max, ticks) {
  const raw = max / ticks;
  const pow = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw) || raw;
}

/** Fehlende Stunden bis zur unteren Schwelle über den ganzen Zeitraum */
export function totalGapLow(data) {
  const t = data.totals;
  return Math.max(0, (t.tbHours * data.thresholds.low) / 100 - t.jiraHours);
}

/** Heute mit laufender Stempeluhr: Differenz Timebutler ↔ Jira „jetzt“ */
export function liveLine(data) {
  const l = data.live;
  if (!l) return '';
  const diff = l.tbHours - l.jiraHours;
  const clock = l.state === 'PAUSED' ? `Stempeluhr pausiert (seit ${esc(l.since)} gestartet)` : `Stempeluhr läuft seit ${esc(l.since)}`;
  let d;
  if (Math.abs(diff) < 5 / 60) d = '<span class="okc">alles gebucht</span>';
  else if (diff > 0) d = `<b class="q-low-t">${fmtStep(diff * 3600)}</b> noch nicht in Jira`;
  else d = `<b class="warn-t">${fmtStep(-diff * 3600)}</b> mehr in Jira als gestempelt`;
  return `<div class="live"><span class="dot${l.state === 'PAUSED' ? ' paused' : ''}"></span><b>Heute jetzt:</b> ${clock} · Timebutler ${fmtH(l.tbHours)} h · Jira ${fmtH(l.jiraHours)} h · ${d}</div>`;
}

function header(data, meta, kind) {
  const th = data.thresholds;
  const q = data.totals.quota;
  const cls = q === null ? '' : q < th.low ? 'low' : q > th.high ? 'high' : 'ok';
  let h = '<div class="head"><div class="kpi">';
  if (q === null) h += '<b class="big">–</b> keine Timebutler-Zeit im Zeitraum';
  else {
    h += `<b class="big ${cls}">${q} %</b>`;
    const gap = totalGapLow(data);
    if (q < th.low && gap >= 5 / 60) {
      h += `<b class="gapchip" title="So viel Zeit fehlt in Jira, damit die Quote im Zeitraum ${th.low} % erreicht">−${fmtStep(gap * 3600)}</b> `;
    }
    h += 'der Timebutler-Stunden sind in Jira gebucht';
  }
  h += `<div class="muted">${esc(rangeLabel(data))} · Jira ${fmtH(data.totals.jiraHours)} h von ${fmtH(data.totals.tbHours)} h Timebutler</div>`;
  h += `${liveLine(data)}</div>`;
  h += `<div class="actions"><span class="muted">${esc(meta || '')}</span>`;
  if (kind === 'hours') h += '<button id="book" type="button" class="primary" title="Offene Zeit in Tempo nachtragen">Zeiten ergänzen</button>';
  h += '<button id="refresh" type="button">Aktualisieren</button></div></div>';
  return h;
}

/** X-Beschriftung: bei vielen Tagen kompakt */
function xLabels(d, cx, yBase, compact, second) {
  if (compact) {
    return `<text x="${cx}" y="${yBase + 14}" text-anchor="middle" font-size="10">${d.date.slice(8, 10)}</text>`
      + `<text class="muted" x="${cx}" y="${yBase + 26}" text-anchor="middle" font-size="9">${d.weekday}</text>`;
  }
  return `<text x="${cx}" y="${yBase + 16}" text-anchor="middle" font-weight="600">${d.weekday} ${fmtDate(d.date)}</text>`
    + (second ? `<text class="muted" x="${cx}" y="${yBase + 31}" text-anchor="middle">${second}</text>` : '');
}

function absenceLabel(d) {
  return d.absence ? `${d.absence.label}${d.absence.half ? ' (½)' : ''}` : '';
}

function absenceText(d, cx, yy, compact) {
  const full = absenceLabel(d);
  const txt = compact && full.length > 6 ? `${full.slice(0, 5)}.` : full;
  return `<text class="${d.absence.kind === 'work' ? 'work-t' : 'absent-t'}" x="${cx}" y="${yy}" text-anchor="middle" font-size="${compact ? 9 : 11}"><title>${esc(full)}</title>${esc(txt)}</text>`;
}

/** Stunden-Diagramm: Timebutler-Balken hinten, Jira gestapelt davor, rote Linie bei low % */
export function hoursChart(data, colorBy, groups, width) {
  const days = data.days;
  const th = data.thresholds;
  const W = Math.max(320, width); const H = 280; const L = 40; const R = 8; const T = 26; const B = 40;
  const pw = W - L - R; const ph = H - T - B;
  const compact = pw / Math.max(days.length, 1) < 78;
  const maxV = Math.max(8, ...days.map((d) => Math.max(d.tbHours, d.jiraHours)));
  const step = niceStep(maxV * 1.08, 5);
  const yMax = Math.ceil((maxV * 1.08) / step) * step;
  const y = (v) => T + ph - (v / yMax) * ph;
  const cw = pw / Math.max(days.length, 1);
  const tbw = Math.min(cw * 0.8, 110);
  const jw = Math.min(cw * 0.44, 60);
  let s = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Stunden je Tag">`;
  s += '<defs><pattern id="liveHatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" class="live-bg"/><line x1="0" y1="0" x2="0" y2="6" class="live-ln"/></pattern></defs>';
  days.forEach((d, i) => {
    const isAbsent = d.absence && d.absence.kind !== 'work';
    if (d.status === 'low' || d.status === 'high' || isAbsent) {
      s += `<rect class="hl-${d.status === 'low' || d.status === 'high' ? d.status : 'absent'}" x="${L + i * cw + 1}" y="${T - 22}" width="${cw - 2}" height="${ph + 22}" rx="4"/>`;
    }
    // unsichtbare Klickfläche je Tag (Zeit buchen)
    s += `<rect class="dayhit" data-day="${i}" x="${L + i * cw}" y="${T}" width="${cw}" height="${ph}" fill="transparent"/>`;
  });
  for (let v = 0; v <= yMax + 1e-9; v += step) {
    s += `<line class="grid" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/>`;
    s += `<text class="muted" x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${v}h</text>`;
  }
  days.forEach((d, i) => {
    const x0 = L + i * cw;
    if (d.tbHours > 0) {
      s += `<rect class="tbbar" x="${x0 + (cw - tbw) / 2}" y="${y(d.tbHours)}" width="${tbw}" height="${y(0) - y(d.tbHours)}" rx="2" data-tb="${i}"/>`;
      if (d.tbLiveHours > 0) {
        // laufende Stempeluhr: oberster Teil des Balkens schraffiert
        const ly0 = y(d.tbHours);
        const lh = y(d.tbHours - d.tbLiveHours) - ly0;
        s += `<rect class="tblive" x="${x0 + (cw - tbw) / 2}" y="${ly0}" width="${tbw}" height="${lh}" rx="2" data-tb="${i}" fill="url(#liveHatch)"><title>Stempeluhr läuft: ${fmtH(d.tbLiveHours)} h bisher</title></rect>`;
      }
    }
    let acc = 0;
    d.segments.forEach((seg, j) => {
      const key = colorBy === 'ticket' ? seg.issueKey : seg.projectKey;
      const g = groups.get(key);
      const y1 = y(acc + seg.hours);
      const hgt = y(acc) - y1;
      s += `<rect class="seg" data-seg="${i}:${j}" data-issue="${esc(seg.issueKey)}" data-group="${esc(key)}" x="${x0 + (cw - jw) / 2}" y="${y1}" width="${jw}" height="${Math.max(hgt, 1)}" fill="${g.color}"/>`;
      acc += seg.hours;
    });
    if (d.tbHours > 0) {
      const ly = y((d.tbHours * th.low) / 100);
      s += `<line class="${d.status === 'low' ? 'thr' : 'thr-soft'}" x1="${x0 + (cw - tbw) / 2 - 4}" x2="${x0 + (cw + tbw) / 2 + 4}" y1="${ly}" y2="${ly}"/>`;
    }
    if (d.quota !== null) {
      s += `<text class="q-${d.status}" x="${x0 + cw / 2}" y="${T - 8}" text-anchor="middle" font-weight="600" font-size="${compact ? 9 : 11}">${d.quota}${compact ? '' : ' %'}</text>`;
    } else if (d.absence) {
      s += absenceText(d, x0 + cw / 2, T - 8, compact);
    }
    s += xLabels(d, x0 + cw / 2, H - B, compact, `${fmtH(d.jiraHours)} / ${fmtH(d.tbHours)}`);
    if (d.quota !== null && d.absence && d.absence.kind === 'work' && !compact) {
      s += `<text class="work-t" x="${x0 + cw / 2}" y="${T + 6}" text-anchor="middle" font-size="10">${esc(absenceLabel(d))}</text>`;
    }
  });
  return `${s}</svg>`;
}

export function legend(data, groups) {
  const th = data.thresholds;
  let h = '<div class="legend">';
  h += '<span><span class="sw" style="background:var(--tb-light);border:1px solid var(--tb)"></span>Timebutler</span>';
  const anyLow = data.days.some((d) => d.status === 'low');
  h += `<span><span class="sw" style="background:${anyLow ? 'var(--danger)' : 'var(--muted)'};height:${anyLow ? 3 : 1}px;vertical-align:3px"></span>${th.low} % der Timebutler-Zeit${anyLow ? ' (rot = darunter)' : ''}</span>`;
  if (data.days.some((d) => d.tbLiveHours > 0)) h += '<span><span class="sw" style="background-image:repeating-linear-gradient(45deg,var(--tb) 0 1px,var(--tb-light) 1px 4px);border:1px solid var(--tb)"></span>Stempeluhr läuft</span>';
  // nur die 5 größten Posten im gewählten Zeitraum; Details zeigt der Tooltip
  const all = [...groups.values()];
  all.slice(0, 5).forEach((g) => {
    h += `<span class="item" data-key="${esc(g.key)}" title="${esc(g.label)}"><span class="sw" style="background:${g.color}"></span>${esc(g.label)} (${fmtH(g.hours)})</span>`;
  });
  if (all.length > 5) {
    const rest = all.slice(5).reduce((x, g) => x + g.hours, 0);
    h += `<span class="item muted">+ ${all.length - 5} weitere (${fmtH(rest)})</span>`;
  }
  return `${h}</div>`;
}

/** Quoten-Diagramm mit durchgehender roter Linie (untere Schwelle) und gestrichelter oberer Schwelle */
export function quotaChart(data, width) {
  const days = data.days;
  const th = data.thresholds;
  const W = Math.max(320, width); const H = 190; const L = 40; const R = 8; const T = 18; const B = 32;
  const pw = W - L - R; const ph = H - T - B;
  const compact = pw / Math.max(days.length, 1) < 78;
  const maxQ = Math.max(th.high + 20, ...days.map((d) => d.quota || 0));
  const yMax = Math.ceil(maxQ / 50) * 50;
  const y = (v) => T + ph - (Math.min(v, yMax) / yMax) * ph;
  const cw = pw / Math.max(days.length, 1);
  const qw = Math.min(cw * 0.44, 56);
  let s = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Quote je Tag">`;
  days.forEach((d, i) => {
    const isAbsent = d.absence && d.absence.kind !== 'work';
    if (d.status === 'low' || d.status === 'high' || isAbsent) {
      s += `<rect class="hl-${d.status === 'low' || d.status === 'high' ? d.status : 'absent'}" x="${L + i * cw + 1}" y="${T - 14}" width="${cw - 2}" height="${ph + 14}" rx="4"/>`;
    }
  });
  for (let v = 0; v <= yMax; v += 50) {
    s += `<line class="grid" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/>`;
    s += `<text class="muted" x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${v}%</text>`;
  }
  days.forEach((d, i) => {
    const x0 = L + i * cw;
    if (d.quota !== null) {
      s += `<rect class="qbar-${d.status}" x="${x0 + (cw - qw) / 2}" y="${y(d.quota)}" width="${qw}" height="${y(0) - y(d.quota)}" rx="2"><title>${d.weekday} ${fmtDate(d.date)}: ${d.quota} % (Jira ${fmtH(d.jiraHours)} / Timebutler ${fmtH(d.tbHours)})</title></rect>`;
      s += `<text class="q-${d.status}" x="${x0 + cw / 2}" y="${y(d.quota) - 4}" text-anchor="middle" font-size="${compact ? 9 : 11}" font-weight="600">${d.quota}</text>`;
    } else if (d.absence) {
      s += absenceText(d, x0 + cw / 2, y(0) - 6, compact);
    } else {
      s += `<text class="muted" x="${x0 + cw / 2}" y="${y(0) - 4}" text-anchor="middle">–</text>`;
    }
    s += xLabels(d, x0 + cw / 2, H - B, compact, null);
  });
  s += `<line class="thr-high" x1="${L}" x2="${W - R}" y1="${y(th.high)}" y2="${y(th.high)}"/>`;
  s += `<text class="q-high" x="${W - R - 2}" y="${y(th.high) - 4}" text-anchor="end">${th.high} %</text>`;
  const anyLow = days.some((d) => d.status === 'low');
  s += `<line class="${anyLow ? 'thr-main' : 'thr-soft'}" x1="${L}" x2="${W - R}" y1="${y(th.low)}" y2="${y(th.low)}"/>`;
  s += `<text class="${anyLow ? 'q-low' : 'muted'}" x="${W - R - 2}" y="${y(th.low) - 4}" text-anchor="end">${th.low} %</text>`;
  return `${s}</svg>`;
}

export function quotaTable(data) {
  const q = data.totals.quota;
  const th = data.thresholds;
  let h = `<table><thead><tr><th>Tag</th><th>Timebutler</th><th>Jira</th><th>Fehlt bis ${th.low} %</th><th>Quote</th></tr></thead><tbody>`;
  let gapSum = 0;
  for (const d of data.days) {
    const info = d.absence ? esc(absenceLabel(d)) : '';
    const note = d.quota !== null ? `${info && d.absence.kind === 'work' ? `<span class="work-n">${info}</span> · ` : ''}${d.quota} %` : info || (d.status === 'nobase' ? 'ohne TB' : '–');
    gapSum += d.gapLow || 0;
    h += `<tr class="${d.status}"><td>${d.weekday} ${fmtDate(d.date)}</td><td>${fmtH(d.tbHours)}</td><td>${fmtH(d.jiraHours)}</td><td class="gap">${d.gapLow >= 5 / 60 ? fmtStep(d.gapLow * 3600) : ''}</td><td class="q">${note}</td></tr>`;
  }
  h += `<tr class="sum"><td>Summe</td><td>${fmtH(data.totals.tbHours)}</td><td>${fmtH(data.totals.jiraHours)}</td><td class="gap">${gapSum >= 5 / 60 ? fmtStep(gapSum * 3600) : ''}</td><td class="q">${q === null ? '–' : `${q} %`}</td></tr>`;
  return `${h}</tbody></table>`;
}

/** Tage mit offener Zeit (ab 0:15) – Auswahl oben im „Zeiten ergänzen“-Overlay */
export function gapDays(data) {
  return data.days.map((d, i) => ({ d, i })).filter(({ d }) => d.gapFull >= 0.25);
}

export function gapChips(data, activeDate) {
  const th = data.thresholds;
  const rows = gapDays(data);
  if (!rows.length) return '<div class="muted small">Alle Timebutler-Stunden im Zeitraum sind gebucht.</div>';
  return `<div class="chips daychips">${rows.map(({ d, i }) => `<button type="button" class="chip daychip ${d.status}${d.date === activeDate ? ' active' : ''}" data-i="${i}"
    title="${fmtStep(d.gapFull * 3600)} fehlen bis 100 %${d.gapLow >= 5 / 60 ? `, ${fmtStep(d.gapLow * 3600)} bis ${th.low} %` : ''}">${d.weekday} ${fmtDate(d.date)} · <b>${fmtStep(d.gapFull * 3600)}</b></button>`).join('')}</div>`;
}

/** Komplettes Gadget. kind: "hours" | "quota" */
export function renderReport(kind, data, cfg, meta, width) {
  let h = header(data, meta, kind);
  if (kind === 'quota') {
    const display = cfg.display || 'both';
    if (display !== 'numbers') h += quotaChart(data, width);
    if (display !== 'bars') h += quotaTable(data);
  } else {
    const colorBy = cfg.colorBy === 'ticket' ? 'ticket' : 'project';
    const groups = buildGroups(data.days, colorBy);
    h += '<div class="chartwrap">';
    h += hoursChart(data, colorBy, groups, width);
    h += '</div>';
    if (!cfg.hideLegend) {
      h += legend(data, groups);
      h += '<p class="muted small">Tipp: Mauszeiger auf einen Abschnitt zeigt Details · Klick öffnet das Ticket · Rechtsklick: Gebuchte Zeit anpassen · Klick auf einen Tag: Zeit ergänzen</p>';
    }
  }
  return h;
}
