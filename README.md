# Buchungsquote – Tempo vs. Timebutler (Jira-Forge-App)

[![CI](https://github.com/flensburger88/jira-buchungsquote/actions/workflows/ci.yml/badge.svg)](https://github.com/flensburger88/jira-buchungsquote/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

> **English summary:** Atlassian Forge app for **Jira Cloud** with two dashboard gadgets that compare each
> user's own working time recorded in **Timebutler** with the hours logged in Jira via **Tempo Timesheets**
> (daily booking ratio, thresholds, gap list, booking/moving own worklogs, suggestions from Jira activity).
> UI and docs are in German.

Zwei Jira-Cloud-Dashboard-Gadgets, die jedem Nutzer **nur seine eigenen** Arbeitszeiten zeigen:
erfasste Zeit aus [Timebutler](https://timebutler.de) gegenüber den in Jira gebuchten Stunden aus
[Tempo](https://www.tempo.io), mit Quote je Tag und Gesamtfaktor.

- **Buchungsquote – Stunden**: Timebutler-Balken je Tag, davor die Jira-Buchungen gestapelt und
  farbig aufgeteilt nach Projekt, Ticket (Story) oder einer vom Admin freigegebenen Gruppierung
  (Auswahl in der Gadget-Konfiguration), rote Linie bei der unteren Schwelle (Standard 80 %).
  - Tooltip je Abschnitt (Stunden, Ticket, einzelne Buchungen); dasselbe Ticket wird an allen Tagen hervorgehoben
  - Klick öffnet das Ticket in einem neuen Tab, Rechtsklick: Zeit anpassen, verschieben, weitere Zeit buchen
  - Verschieben per Klick auf den Ziel-Tag im Diagramm (mit Rückfrage)
  - „Offene Zeit“ je Tag und Buchen-Dialog mit Vorschlägen aus der eigenen Jira-Aktivität des Tages
- **Buchungsquote – Jahresauswertung** (muss ein Admin freischalten): eigene Arbeitszeit aus Timebutler gegen
  die Jira-Stunden in Tickets, die ein vom Admin definiertes JQL-Kriterium erfüllen (z. B. bezahlte
  Kundentickets), je Monat oder Quartal; Zeitraum letzte 365 Tage oder laufendes Kalenderjahr, mit Blättern
  in frühere Jahre. Kopfzahl: Anteil des Kriteriums an der Arbeitszeit.
- **Buchungsquote – Quote**: Quote je Tag als Balken, Tabelle oder beides; Tage unter der unteren
  bzw. über der oberen Schwelle (Standard 120 %) sind hervorgehoben.
- Zeiträume: letzte 7 Tage, aktuelle Woche, aktueller Monat, flexibel 1–62 Tage; Wochenenden
  anzeigen / leere auslassen / immer auslassen.
- Blättern: Pfeile links/rechts neben dem Diagramm (oder Tasten ← / →) verschieben den Zeitraum um seine
  eigene Länge in die Vergangenheit (Woche → Vorwoche, Monat → ganzer Vormonat); „Heute“ springt zurück.
- Abwesenheiten aus Timebutler und Feiertage aus Tempo werden **datensparsam** angezeigt
  (Urlaub, Frei, Feiertag; Krankheit und Unbekanntes nur als „Abwesend“; Dienstreise, Messe,
  Fortbildung als Arbeitszeit-Hinweis). Kommentare und Attest-Angaben werden nie gelesen.

## Sicherheit und Datenschutz

- Die Jira-`accountId` kommt ausschließlich aus dem Forge-Kontext, nie aus Parametern des Browsers.
  Wer das Gadget öffnet, sieht nur die eigenen Daten.
- Buchen, Ändern und Verschieben geht nur für eigene Tempo-Buchungen und nur auf Tickets, auf denen
  der Nutzer Zeit buchen darf (serverseitig geprüft).
- Tempo-Token und Timebutler-API-Key liegen verschlüsselt im Forge-Speicher der App
  (`kvs.setSecret`) und werden nie an den Browser zurückgegeben.
- Die Einstellungsseite ist nur für Jira-Administratoren erreichbar.

## Voraussetzungen

- Jira Cloud mit Tempo Timesheets, Admin-Rechte zur App-Installation
- Tempo-API-Token (Tempo → Einstellungen → API-Integration), Rechte zum Lesen und Schreiben von Worklogs
- Timebutler-**Admin**-API-Key (API v1). Die Timebutler-API v2 liefert nur die eigenen Zeiten des Token-Inhabers
  und reicht deshalb nicht.
- Node.js 22, [Forge CLI](https://developer.atlassian.com/platform/forge/getting-started/) (`npm install -g @forge/cli`)

## Installation

```bash
npm install
npm test
forge login                    # oder FORGE_EMAIL / FORGE_API_TOKEN setzen
forge register                 # eigene App-ID erzeugen (überschreibt app.id im manifest.yml)
npm run build
forge deploy -e production
forge install -e production --product jira --site <your-site>.atlassian.net
```

Danach in Jira unter **Einstellungen → Apps → „Buchungsquote – Einstellungen“** den Tempo-Token und den
Timebutler-API-Key eintragen und „Verbindung testen“ klicken. Die Gadgets „Buchungsquote – Stunden“ und
„Buchungsquote – Quote“ lassen sich dann auf jedes Dashboard setzen.

Unter **„Gruppierungen im Stunden-Gadget“** legt ein Admin fest, nach welchen Dimensionen Nutzer die
Jira-Balken zusätzlich zu Projekt und Ticket aufteilen dürfen – je Dimension eine Bezeichnung und eine Quelle:

| Quelle | Beispiel |
|---|---|
| beliebiges Jira-Feld (System- oder benutzerdefiniertes Feld) | Status, Priorität, Labels, Komponenten, eine Auswahlliste „Kunde“ |
| Jira-Projektkategorie | Kunde je Projekt |
| Tempo: abrechenbar / nicht abrechenbar | teilt eine Buchung nach abrechenbarer Zeit |
| Tempo: Account bzw. Kunde des Accounts | |
| Tempo-Arbeitsattribut | Kostenstelle, Leistungsart |

Voreingestellt sind „Abrechenbarkeit“ (Tempo) und „Ticket-Status“. Buchungen ohne Wert erscheinen grau als
„ohne …“. Wird eine Dimension entfernt, zeigen Gadgets, die sie nutzen, wieder nach Projekt.

Unter **„Jahresauswertung“** schaltet ein Admin das gleichnamige Gadget frei und legt ein oder mehrere
JQL-Kriterien an (Bezeichnung + JQL, „JQL prüfen“ zeigt die ungefähre Trefferzahl). Nutzer wählen das
Kriterium in der Gadget-Konfiguration. Gezählt werden nur die eigenen Buchungen; die JQL entscheidet nur,
welche der eigenen gebuchten Tickets dazuzählen.

Die Zuordnung Jira-Nutzer → Timebutler-Nutzer läuft automatisch über die E-Mail-Adresse, sonst über den
Anzeigenamen. Abweichungen lassen sich auf der Einstellungsseite manuell zuordnen.

## Release-Paket

Jeder Release auf GitHub enthält `buchungsquote-<version>.zip`: die fertig gebaute App (Manifest, Backend,
gebaute UI) zum direkten Deployen ohne eigenen Build:

```bash
unzip buchungsquote-v1.0.0.zip -d buchungsquote && cd buchungsquote
npm ci --omit=dev
forge register        # eigene App-ID
forge deploy -e production && forge install -e production --product jira --site <your-site>.atlassian.net
```

Releases entstehen automatisch per GitHub Actions, sobald ein Tag `v*` gepusht wird
(`git tag v1.0.1 && git push origin v1.0.1`). Bei jedem Push und Pull Request laufen Tests und Build (CI).

## Entwicklung

```bash
npm test             # Unit-Tests (Berechnung, Zeiträume, Abwesenheiten, Vorschläge)
npm run preview      # lokale Vorschau mit fiktiven Daten: dev/gadget.html über einen lokalen Webserver öffnen
npm run build        # UI-Bundles nach static/*/ (mit Cache-Busting)
forge tunnel         # Backend lokal gegen die installierte Dev-Umgebung
```

Optional lassen sich echte Daten lokal ohne Forge abrufen: `.env.example` nach `.env` kopieren und
ausfüllen, dann `node dev/localdata.js last7` bzw. `node dev/suggest.js 2026-12-01`.
`.env` und die erzeugten `dev/data-*.json` sind per `.gitignore` ausgeschlossen.

### Aufbau

| Pfad | Inhalt |
|---|---|
| `manifest.yml` | Forge-Module: 2 Dashboard-Gadgets, Admin-Seite, Resolver |
| `src/index.js` | Resolver (Daten laden, Cache, Buchen/Ändern/Verschieben, Vorschläge, Admin) |
| `src/lib/` | Tempo- und Timebutler-Clients, Berechnung, Abwesenheiten, Vorschlagslogik |
| `ui/` | Custom UI (Vanilla JS, esbuild): Diagramme, Buchen-Dialog, Admin-Seite |
| `static/` | gebaute UI-Ressourcen |
| `dev/` | lokale Vorschau mit Bridge-Attrappe, fiktive Fixtures, Dev-Skripte |
| `test/` | Unit-Tests (`node --test`) |

### Vorschläge aus der Jira-Aktivität

Tempo bietet seine eigenen Zeitvorschläge nicht über die öffentliche API an. Die App ermittelt deshalb
per JQL `issue in updatedBy(<accountId>, <tag>, <tag+1>)` die eigenen Änderungen und Kommentare
des Tages. Aktionen mit weniger als 30 Minuten Abstand bilden einen Arbeitsblock (Dauer + 10 min Nachlauf,
mindestens 15 min). Die Differenz zur bereits gebuchten Zeit ergibt „nicht erfasst“, gerundet auf 5 Minuten.

## Lizenz

[MIT](LICENSE) © flensburger88. Privates Projekt, nicht mit Atlassian, Tempo oder Timebutler verbunden.
