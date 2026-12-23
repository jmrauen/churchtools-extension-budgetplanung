# ChurchTools Extension „Budgetplanung"

Budgetverantwortliche sehen die Budgets ihrer Kostenstellen und planen das Budget für das kommende Jahr.
Zu jeder Planung lassen sich Notizen erfassen.

## Screenshots

Aufgenommen im Demo-Modus (`npm run dev:demo`), alle Daten sind erfunden.

| Meine Kostenstellen | Übersicht für das Finanz-Team |
| --- | --- |
| ![Meine Kostenstellen](docs/screenshots/1-meine-kostenstellen.png) | ![Übersicht](docs/screenshots/2-uebersicht.png) |
| **Kostenstelle aus der Übersicht geöffnet** | **Budgetverantwortliche** |
| ![Kostenstelle](docs/screenshots/3-kostenstelle-detail.png) | ![Verantwortliche](docs/screenshots/4-verantwortliche.png) |

<img alt="Smartphone-Ansicht" src="docs/screenshots/5-smartphone.png" width="260">

## Wer ist budgetverantwortlich?

Kostenstellen werden in ChurchTools (Finanzen → Kostenstellen) mit einer Gruppe verknüpft. Maßgeblich ist die
Gruppe der **neuesten Buchungsperiode**. Budgetverantwortlich ist, wer in dieser Gruppe beim Gruppenmitgliedsfeld **„Budgetverantwortung“** (Checkbox) einen Haken hat. Das
Feld wird am Namen erkannt, weil es in jeder Gruppe eine eigene Feld-ID hat. Gruppen ohne dieses Feld haben keine
Budgetverantwortlichen. In der Übersicht (Spalte „Budgetverantwortliche“) kann das Finanz-Team das Feld
direkt anlegen (Checkbox, Sicherheitsstufe 3, nicht im Anmeldeformular) und die Budgetverantwortlichen auswählen;
die Leiter der Gruppe werden dabei zuerst angeboten. Dafür nötig: Recht, Gruppenmitgliedsfelder zu bearbeiten.

Damit die Budgetdaten angezeigt werden, muss die Person die Kostenstelle in ChurchTools außerdem sehen dürfen
(gruppeninterne Finanzrechte), und sie braucht das Recht, ihr eigenes Mitgliedsfeld zu sehen.

| Zweck                                   | Endpunkt                                         |
| --------------------------------------- | ------------------------------------------------ |
| Eigene Mitgliedschaften inkl. Feldwerte | `GET /persons/{id}/groups`                       |
| Mitglieder einer Gruppe inkl. Feldwerte | `GET /groups/{id}/members`                       |
| Wer darf die Extension öffnen           | `GET /permissions/global/auths/{authId}/persons` |
| Kostenstellen inkl. Budget und Gruppe   | `GET /finance/costcenters`                       |
| Buchungsperioden (Jahre)                | `GET /finance/accountingperiods`                 |
| Finanz-Team (Übersicht)                 | `GET /permissions/global`                        |
| Feld anlegen                            | `POST /groups/{id}/memberfields/group`           |
| Rollen (Leiter erkennen)                | `GET /groups/{id}/roles`                         |
| Budgetverantwortung setzen              | `PATCH /groups/{id}/members/{personId}`          |
| Gruppen suchen                          | `GET /groups?query=…`                            |
| Gruppe einer Kostenstelle zuordnen      | `GET`/`PUT /finance/costcenters/{id}`            |

Kostenstellen werden über alle Perioden hinweg anhand ihrer Nummer zusammengeführt („4.000" und „4000" gelten
als dieselbe Nummer). Als Vergleichswert dient das jüngste vorhandene Budgetjahr vor dem Planungsjahr.

## Funktionen

- Liste der eigenen Kostenstellen mit Status (Offen / Entwurf / Eingereicht)
- Budgetverlauf je Kostenstelle: Budget, Ausgaben, Rest und Ausschöpfung pro Jahr
- Planung für das kommende Jahr (wählbar: aktuelles Jahr bis +2) mit Positionen, Beträgen und Begründungen
- „Budget übernehmen" als Startwert, Summe und Veränderung zum Vergleichsjahr
- Planung einreichen; eingereichte Planungen sind für Budgetverantwortliche gesperrt
- Entscheidungen des Leitungsteams: In der Übersicht öffnet das Finanz-Team eine eingereichte Kostenstelle und trägt je
  Position den bewilligten Betrag sowie eine Begründung ein. Der Wunsch bleibt unverändert. Alle übrigen Planungen lassen
  sich gesammelt „wie beantragt“ bewilligen. Budgetverantwortliche sehen Entscheidungen erst nach „veröffentlichen“ in der
  Übersicht; spätere Änderungen sehen sie sofort. Übersicht und Excel-Export zeigen beantragt, bewilligt und Differenz.
- Eingereichte Wünsche ändert das Finanz-Team nur in der Übersicht über „Wunsch selbst ändern“ und nur, solange es keine
  Entscheidung gibt
- Notizen zur Planung mit Autor und Zeitpunkt; eigene Notizen können gelöscht werden
- Überall erscheinen nur Kostenstellen, die es im Jahr vor dem Planungsjahr gibt (für 2027 also die aus 2026).
  Fehlt diese Periode noch, gilt das jüngste frühere Jahr.
- Pro Kostenstelle festlegen, ob sie zu planen ist (Übersicht oder Detailansicht). Ohne Festlegung gilt eine
  Kostenstelle als zu planen, wenn sie mit einer Gruppe verknüpft ist oder schon einmal ein Budget hatte.
  Budgetverantwortliche sehen nur zu planende Kostenstellen. Die Einstellung liegt in der eigenen Kategorie
  „Budgetplanung – Einstellungen“ (`shorty: budgetsettings`), die beim ersten Speichern durch das Finanz-Team
  angelegt wird. Eine ältere Einstellung aus der Planungs-Kategorie wird dabei übernommen und dort entfernt.
  **Alle Nutzer brauchen „Daten sehen“ auf diese Kategorie**, sonst gilt für sie nur die Automatik. Ein Merker
  (`kind: settings-moved`) in der Planungs-Kategorie erkennt das; dann erscheint ein Warnhinweis.
- Übersicht mit Spalte „Budgetverantwortliche“ (Haken im Feld „Budgetverantwortung“ in der verknüpften Gruppe;
  Personen ohne „Budgetplanung“ sehen sind grau mit „kein Zugriff“, „Feld fehlt“ bzw. „niemand“ als Hinweis).
  Bei „Feld fehlt“ bzw. „niemand“ öffnet „Feld anlegen“ bzw. „Zuordnen“ einen Dialog, der das Feld anlegt und die
  Verantwortlichen auswählen lässt.
- Übersicht: Gibt es für das Planungsjahr schon Budgets in den ChurchTools-Finanzen, aber noch keine Planung,
  bietet „Budgets übernehmen …“ an, sie als eingereichte Planung (eine Position „Budget aus ChurchTools“) anzulegen.
  Vorhandene Planungen bleiben unverändert.
- Übersicht aller Kostenstellen mit Filtern (Suche, zu planen, Status, Gruppe, Abweichung über 10 %); ein Klick
  auf eine Zeile öffnet die Kostenstelle, mit Vorherige/Nächste durch die gefilterte Liste
- Ansicht „Verantwortliche“: alle Budgetverantwortlichen der zu planenden Kostenstellen, die die Extension öffnen
  dürfen („Budgetplanung“ sehen), mit Planungsstand,
  Auswahl und E-Mail-Versand über ChurchTools. Jede Person bekommt eine eigene Mail; Platzhalter `{vorname}`,
  `{name}`, `{kostenstellen}`, `{entscheidungen}`, `{jahr}` und `{link}` werden pro Person ersetzt. Es gibt Vorlagen für
  den Planungsstart und die Entscheidungen; mit `{entscheidungen}` geht die Mail nur an Personen mit veröffentlichter
  Entscheidung. Nur mit dem globalen Recht
  „Personen administrieren“ lässt sich prüfen, wer „Budgetplanung“ sehen darf. Fehlt es, zeigen Übersicht und
  „Verantwortliche“ alle mit Haken und einen Hinweis statt eines Fehlers.
- Gruppen zu Kostenstellen zuordnen (Stift neben der Gruppe in der Übersicht und in der geöffneten Kostenstelle),
  für alle mit dem globalen Recht „Finanz-Stammdaten bearbeiten“. Geändert wird die Kostenstelle der neuesten
  Periode; sie muss offen sein. Weil `PUT` die ganze Kostenstelle ersetzt, lädt die App vorher den aktuellen Stand
  und schickt Name, Anmerkung und Budget unverändert mit. Hat die neueste Periode keine Gruppe, schlägt die App
  die Gruppe aus der jüngsten früheren Periode vor; ein Klick darauf führt direkt zur Rückfrage.
- Smartphone-tauglich: Unter 700 px Breite erscheint erst die Liste der Kostenstellen, nach dem Antippen nur die
  gewählte Kostenstelle mit „← Alle Kostenstellen“. Übersicht und „Verantwortliche“ zeigen Karten statt Tabellen,
  Eingabefelder haben 16 px Schrift (kein Zoomen unter iOS), Tippflächen sind bei Touch-Bedienung größer.
- Für das Finanz-Team (nur wer das globale Recht „Finanzen: Stammdaten bearbeiten“ hat):
  Ansicht aller Kostenstellen, Übersicht mit Summen, Zurücksetzen auf Entwurf, Löschen von Planungen
  (Entwürfe und eingereichte, jeweils mit Rückfrage) sowie Export als Excel oder CSV, wahlweise
  je Position oder zusammengefasst je Kostenstelle

## Datenspeicherung

Planungen werden im Custom Module der Extension gespeichert, in der Kategorie **„Budgetplanungen"**
(`shorty: budgetplans`), ein Datensatz pro Kostenstelle und Jahr. Beträge werden in Cent gespeichert.
Die Kategorie wird beim ersten Aufruf automatisch angelegt, sofern der Benutzer dazu berechtigt ist.
Andernfalls legt ein Administrator die Extension einmal selbst auf.

Beim Speichern wird der aktuelle Stand jeweils frisch geladen. Notizen verschiedener Personen werden
zusammengeführt. Haben zwei Personen gleichzeitig die Positionen geändert, erscheint ein Konflikthinweis
und der aktuelle Stand wird geladen.

Entscheidungen liegen in der Kategorie „Budgetplanung – Einstellungen“ (`kind: decision`), je Kostenstelle und Jahr ein
Datensatz. So können Budgetverantwortliche sie nicht ändern. Noch nicht veröffentlichte Entscheidungen blendet die App
aus; mit dem Leserecht auf die Kategorie sind sie über die API technisch aber abrufbar.

## Berechtigungen einrichten

1. Extension als ZIP unter Admin → Erweiterungen hochladen (Key `budgetplanung`).
2. Budgetverantwortliche: „Budgetplanung“ sehen; in der Kategorie „Budgetplanungen“ Daten sehen, anlegen und
   bearbeiten; in der Kategorie „Budgetplanung – Einstellungen“ **nur** Daten sehen.
3. Finanz-Team: zusätzlich in „Budgetplanung – Einstellungen“ Daten anlegen und bearbeiten sowie Kategorien
   anlegen (für das erstmalige Anlegen der Kategorie).

Nur so ist sichergestellt, dass Budgetverantwortliche nicht ändern können, welche Kostenstellen zu planen sind:
Die App blendet den Schalter für sie zwar aus, verbindlich sind aber nur die ChurchTools-Rechte.

**Hinweis zum Datenschutz:** Die Rechte des Custom Modules gelten pro Kategorie, nicht pro Kostenstelle. Die
Extension zeigt jedem Budgetverantwortlichen nur seine eigenen Kostenstellen. Wer jedoch Leserechte auf die
Kategorie hat, könnte die Planungsdaten anderer Kostenstellen technisch über die API abrufen. Budgets und
Ausgaben aus der Finanzbuchhaltung sind davon nicht betroffen; sie liefert ChurchTools nur gemäß den
Finanzrechten aus.

## Entwicklung

Voraussetzung: Node.js 22.12+ oder 24.

```sh
npm install          # .npmrc setzt legacy-peer-deps
cp .env-example .env # Instanz-URL und optional Zugangsdaten eintragen
npm run dev
```

Die Instanz muss CORS für den lokalen Vite-Ursprung erlauben.

Ohne ChurchTools-Zugang lässt sich die Oberfläche mit erfundenen Beispieldaten ausprobieren:

```sh
npm run dev:demo
```

Der Demo-Modus ersetzt den ChurchTools-Client durch `dev/mockClient.ts`. Änderungen bleiben nur bis zum Neuladen erhalten.

```sh
npm run check   # Typecheck, Lint, Tests, Build
npm run deploy  # erstellt releases/churchtools-extension-budgetplanung-v<version>-<hash>.zip
```

### Aufbau

- `src/domain.ts`: Fachlogik ohne API (Verantwortung, Zusammenführen der Kostenstellen, Beträge, CSV)
- `src/xlsx.ts`: Excel-Datei (.xlsx) ohne externe Bibliothek
- `src/pageTitle.ts`: Titel des Browserfensters
- `src/api.ts`: ChurchTools-API und Speicherung im Custom Module
- `src/App.vue`: Layout, Kostenstellenliste, Ansichten
- `src/components/DecisionEditor.vue`, `DecisionPanel.vue`, `DecisionResult.vue`: Entscheidung erfassen, gesammelt
  bewilligen und veröffentlichen, Ergebnis für Budgetverantwortliche
- `src/components/PlanEditor.vue`: Budgetverlauf, Planungspositionen, Notizen
- `src/components/Overview.vue`: Übersicht und Excel/CSV-Export für das Finanz-Team
- `tests/domain.test.ts`: Tests der Fachlogik
