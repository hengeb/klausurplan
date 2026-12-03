# Klausurplan – Projektanweisungen für Claude Code

Klausurtermine und Anwesenheit für die Oberstufe eines deutschen Gymnasiums. Läuft als
**LTI-1.3-Tool in Moodle** (Login nur über Moodle), PHP + MariaDB, Vanilla-JS-Frontend,
DSGVO-konform (kein CDN, keine Analytics). Installation/Update für Menschen: [README.md](README.md).

## Randbedingungen (nicht verhandelbar)

- **PHP 8.5**, `declare(strict_types=1)` überall, Rückgabe-/Parametertypen konsequent.
- **MariaDB**, PDO mit **Prepared Statements immer** (nie Strings konkatenieren). SQL soll auch auf MySQL 8 laufen.
- **Kein CDN, keine externen Requests aus dem Browser.** Alle Assets liegen lokal in `public/assets/`.
- **Server: kein SSH, keine CLI, kein Docker.** Alles Administrative läuft über Web-Seiten
  (`public/setup.php`) oder wird manuell hochgeladen (`vendor/` wird lokal gebaut, Migrationen
  per phpMyAdmin). Nichts entwerfen, das Shell-Zugriff auf dem Server voraussetzt.
- `.env` liegt **oberhalb von `public/`**, wird manuell angelegt, nie committet; phpdotenv lädt sie
  bedingungslos (`createImmutable()->load()`). Wichtig: Immutable → echte Umgebungsvariablen haben Vorrang.
- Kommentare auf Deutsch. **Anrede im ganzen Projekt „du“** (UI, E-Mails, Fehlermeldungen, README) – nie „Sie“/„Ihr“.
  **UI-Texte gendergerecht** („Schüler*innen“, „Teilnehmende“, „Lehrkraft“,
  „Administrator*in“); in PHP-Code und DB-Bezeichnern nicht nötig.
- Fehler: Exceptions → JSON `{"fehler": "..."}` mit HTTP-Status. Handler setzen 403/404/409/422 selbst
  (`http_response_code()`) und werfen dann `RuntimeException`; der Router behält diesen Status (sonst 400).
  Unerwartete Fehler → 500 ohne Details (nur im Error-Log).

## Arbeitsweise & Tests

**Nach jeder Änderung zuerst die Unit-Tests, dann erst Integrationstests im Wegwerf-Container:**

| Befehl | Zweck | Dauer |
|---|---|---|
| `vendor/bin/phpunit --testsuite Unit` (`composer test`) | PHP-Unit-Tests mit `FakePdo`, ohne DB | < 1 s |
| `node --test tests/js/*.test.js` (`npm test`) | Frontend-Tests (jsdom); Node 22 braucht das Datei-Muster statt des Verzeichnisses | ~3 s |
| `vendor/bin/phpunit --testsuite Integration` | lädt nur die Integrationsklassen (ohne DB alle „skipped“) – fängt Syntax-/Ladefehler | < 1 s |
| `bin/test-integration.sh` | Integrationstests gegen Wegwerf-MariaDB in Docker | ~40 s |
| `bin/test-integration.sh --coverage` | dito, Unit + Integration mit Coverage (pcov, Bericht in `coverage/`) | ~40 s |
| `DB_IMAGE=mysql:8.4 bin/test-integration.sh` | dasselbe gegen MySQL | ~45 s |

- Lokal fehlt `pdo_mysql`; deshalb Docker (`tests/docker/Dockerfile`, PHP 8.5 + pcov). Es wird nur das
  Projektverzeichnis eingebunden. **Die echte lokale `.env`, `SchuelerLeistungsdaten.dat` und `private.key`
  nie lesen, ausgeben oder in Tests verwenden.**
- **Neuer/geänderter Code bekommt Tests.** Unit-Tests prüfen Logik und *welche* Statements gesendet werden;
  ob das SQL stimmt, prüfen nur die Integrationstests → SQL-Änderungen immer dort absichern.
- Stand: 381 PHP-Unit-, 104 Integrations-, 56 JS-Tests. Zeilenabdeckung von `src/`: Unit allein ≈ 99,0 %, Unit + Integration
  ≈ 99,85 % (offen nur `exit`, private Konstruktoren). Nicht abgedeckt: `public/*.php`-Einstiegsskripte, `setup.php`, `bin/`.
- Test-Nahtstellen im Produktivcode (nicht entfernen): `Support\Prozess::beenden()` statt `exit`,
  `Database::setInstance()`, `Router::jsonBody($roh)`, `MoodleApi::alleNutzer()/get()` (protected).
- Stolpersteine in Tests: `proc_open` verwirft **leere** Umgebungsvariablen (deshalb `SMTP_ENCRYPTION=none`);
  DB-relative Zeiten (`NOW()`) laufen in UTC → in Tests `gmdate()`; PHPUnit fängt `error_log()` als
  Testausgabe ab (`expectOutputRegex`); `fputcsv()` braucht den `escape`-Parameter (PHP 8.4+ Deprecation).
- Für Frontend-Änderungen zusätzlich `node --check public/assets/app.js`.

## Verzeichnisstruktur

```
public/                    Document Root
  index.php                Einstieg: Token-Seiten (ohne Login) und Layout je Rolle
  api.php                  REST-Einstieg, alle Routen (Router), Rollen je Route
  lti-launch.php           LTI-1.3-Launch (Moodle → Tool)
  lti-jwks.php             öffentlicher Schlüssel (JWKS) für Moodle
  setup.php                Setup-Assistent im Browser (SETUP_TOKEN in .env), danach Token entfernen
  .htaccess                Rewrites (/api/* → api.php), CSP + nosniff (mod_headers)
  assets/app.js            gesamtes Frontend (Views, Dialoge, apiFetch), assets/app.css
  templates/               layout.php (Shell, setzt window.KLAUSURPLAN_ROLLEN / _ME_ID), Hinweisseiten
src/
  Api/                     Router, AdminApi, StufenleitungApi, LehrkraftApi, AnwesenheitApi, SchuelerApi, MeController
  Auth/                    LtiHandler (Launch, Nutzer-Sync), Session (Rollenprüfung), MoodleApi (REST-Nutzerimport)
  Import/                  GomsthImporter, KlausurPasteParser
  Mail/                    Mailer (PHPMailer/SMTP), EmailTemplates
  Models/                  Database (PDO-Singleton), Zuordnung (dauerhafte Zuordnungen + Matching), Migrationen (Update-Runner)
  Support/Prozess.php      zentrales Beenden der Anfrage (Test-Nahtstelle für exit)
  Cron/cron_script.php   CLI-Cronjob (stündlich)
migrations/                001_schema.sql = vollständiges aktuelles Schema; 00N_*.sql = Deltas für bestehende Installationen
bin/                       test-integration.sh; generate-lti-key.php / register-platform.php (CLI-Alternativen zu setup.php)
tests/                     Unit/, Integration/, js/, Support/ (FakePdo, Fixtures, SmtpSenke, MoodleAttrappe), docker/
```

Die statischen `*Api`-Klassen enthalten die Fachlogik je Rolle (`Session::requireRolle(...)` am Anfang jeder Methode).
Es gibt keine globalen Variablen außer dem DB-Singleton.

## Rollen & Rechte

Rollen (`rollen`-Tabelle, mehrere je Person möglich): `admin`, `stufenleitung`, `lehrkraft`, `schueler`.
Sie stehen in der PHP-Session (Änderung wirkt erst nach neuem Login). Wer in Moodle Systemadministrator*in oder
**Manager** ist, bekommt bei **jedem** Login automatisch die Rolle `admin` im Tool (`LtiHandler::onLaunch`,
`isAdmin() || isManager()`) – das synchronisiert nur hinzu, nie weg: eine manuell (über die Benutzerverwaltung)
vergebene oder entzogene Admin-Rolle für Personen ohne diese Moodle-Rolle bleibt unangetastet. Neue Nutzer*innen
starten als `schueler`.

| Aktion | admin | stufenleitung | lehrkraft | schueler |
|---|:---:|:---:|:---:|:---:|
| Rollen zuweisen, Fächer pflegen, Moodle-Sync | ✓ | – | – | – |
| GOMSTH importieren, Zuordnungen, externe Lehrkräfte | ✓ | ✓ (alle Stufen) | – | – |
| Halbjahre/Kurse anlegen, Klausuren anlegen/ändern/löschen, Nachschreibtermine | ✓ | ✓ (**alle** Stufen) | – | – |
| Anwesenheit eintragen | ✓ | ✓ | nur eigene Kurse | – |
| Entschuldigen | ✓ | ✓ | – | – |
| Anwesenheits-Mail manuell auslösen (✉️) | ✓ | UI nur für eigene Stufen | – | – |
| Eigene Klausuren sehen | ✓ | ✓ | ✓ | ✓ (nur eigene Termine) |

**Zuständigkeit der Stufenleitung** (`stufenleitungen`): Wer die Rolle hat, verwaltet selbst, für welche Stufen
sie/er zuständig ist („Meine Stufen“, `GET/PUT/DELETE /api/stufenleitung/meine-stufen[/{id}]`) – nie der Admin.
Es kann keine Stufe zugewiesen sein. Beim GOMSTH-Import wird man automatisch für die importierten Stufen
zuständig (Antwort `stufenleitung_neu`, im UI per Klick abgebbar; Admin ohne SL-Rolle: nicht). Eine neue
Stufe erbt die Zuständigen der Vorgängerstufe (EF←Q2, Q1←EF, Q2←Q1 des Vorjahres). Die Zuständigkeit steuert:
1. die Standard-Klausurliste (`GET /api/klausuren`; `?alle=1` zeigt alle Stufen; eine Liste je Stufe/Halbjahr),
   (Admin und Stufenleitung können in der Übersicht auf „Nur meine Kurse“ filtern – rein im Frontend über
   `lehrer_id`; dann erscheinen auch „Meine Nachschreibtermine“),
2. Vorauswahl von Stufe/Halbjahr beim Anlegen und im Excel-Import,
3. den ✉️-Button (nur für eigene Stufen sichtbar).
Entzug der Rolle `stufenleitung` löscht die Zuordnungen. Als vorhanden gelten nur Stufen **mit Halbjahr**
(„Meine Stufen“, Halbjahr-Vorschlag, Admin-Stufenliste); mit dem letzten Halbjahr wird die Stufe gelöscht und per
`ON DELETE CASCADE` auch ihre `stufenleitungen`-Zuordnungen (Altlasten räumt Migration 004 auf).

## Datenmodell (Details: `migrations/001_schema.sql`)

Namen deutsch, snake_case, Tabellen im Plural.
- `benutzer` (`moodle_id` eindeutig, `kuerzel`, `email`, `stufe`, `extern`), `rollen`.
- `stufen` (name + schuljahr) → `halbjahre` (stufe, abschnitt 1/2) → `kurse` (kurs_kuerzel eindeutig **je Halbjahr**,
  kursart `LK|GK`, `lehrer_kuerzel`, `lehrer_id`, `anzeigename`) → `kurs_schueler` (`name_roh` = „Nachname|Vorname“,
  `schueler_id`, GOMSTH-`kursart`) und `klausuren` (klausur_nr, termin_datum/-uhrzeit, dauer_minuten, `quartal` 1–4 im
  Schuljahr – 1/2 im 1., 3/4 im 2. Halbjahr, serverseitig geprüft; alles außer Kurs nullable).
- `anwesenheiten` (status `anwesend|fehlend|ausstehend`, `entschuldigt` NULL=offen/1/0), `nachschreibtermine`,
  `nachschreib_zuordnungen` (M:N Klausur↔Termin), `nachschreib_anwesenheiten`.
- `email_benachrichtigungen` (Token, typ `erstmeldung|erinnerung`, `beantwortet_am`; pro Klausur beliebig viele
  `erinnerung`-Zeilen, da täglich erinnert wird).
- `schueler_zuordnungen` / `lehrer_zuordnungen`: **dauerhafte** Zuordnung GOMSTH-Name/Kürzel → Konto (siehe unten).
- `fach_bezeichnungen` (Kürzel → Name, vom Admin pflegbar), `lti2_*` (LTI-Bibliothek).
- `moodle_sync_status` (eine Zeile, `id=1`): Zeitpunkt der letzten Moodle-Synchronisierung, für die
  Einmal-täglich-Bremse des Cronjobs (siehe Moodle unten).
- Kein Raum-Feld (bewusst entfernt).

**Migrationen:** `001_schema.sql` ist immer der vollständige Endstand (Neuinstallation). Jede Änderung zusätzlich als
neues, möglichst idempotentes Delta `00N_beschreibung.sql` (MariaDB **und** MySQL: kein `ADD COLUMN IF NOT EXISTS`,
stattdessen `information_schema`-Prüfung + `PREPARE`). Neue Migration **auch in die Tabelle im README (Abschnitt „Update“)
eintragen**. Tests: `SchemaMigrationTest`.
Admins sehen bei ausstehenden Deltas einen Hinweisbalken mit Button (`pruefeDatenbankUpdate()` im Frontend,
`GET/POST /api/admin/migrationen`); `Models/Migrationen` spielt alle noch nicht in
`schema_migrationen` vermerkten Deltas ab 002 ein (Anweisung für Anweisung, Abbruch beim ersten Fehler). Weil die Tabelle bei
bestehenden Installationen anfangs leer ist, **müssen neue Deltas mehrfach ausführbar sein**; nur 002 hat eine Bedingung
(`Migrationen::BEDINGUNGEN`: Spalte `raum` noch da). Trenner in der SQL-Datei: `;` am Zeilenende, Kommentare nur als eigene `--`-Zeilen.

## Kernlogik

**GOMSTH-Import** (`Import/GomsthImporter`): Im UI heißt er nur „Import“ (das Wort GOMSTH taucht im Frontend nicht auf), die Datei heißt `SchuelerLeistungsdaten.dat`. Pipe-getrennt, UTF-8 mit BOM, CRLF. Spalten `Nachname, Vorname, Fach,
Fachlehrer, Kursart, Kurs, Jahrgang, Abschnitt, Jahr`. Nur `GKS, LK1, LK2, AB3, AB4` (GKM/ZK übersprungen).
Legt Stufe/Halbjahr/Kurs/Prüflinge an bzw. aktualisiert; Prüflinge, die nicht mehr in der Datei stehen, werden
entfernt, **außer** es gibt Anwesenheitsdaten. Anzeigename: „Q2 Sport GK 1 SZ“ aus Kurskürzel + `fach_bezeichnungen`.

**Zuordnung** (`Models/Zuordnung`, UI „Zuordnungen“): Reihenfolge beim Import/Hinzufügen: (1) gespeicherte
Zuordnung, (2) automatisches Matching (Nachname exakt; Vorname exakt oder erster Vorname; case-insensitive;
Lehrkräfte über `benutzer.kuerzel`, Moodle-Konten vor externen). Manuelle Zuordnungen gelten **personenbezogen für alle
Kurse** und überleben das Löschen von Kursen/Halbjahren. `benutzer_id = NULL` = „bewusst aufgehoben“ → kein
Auto-Matching mehr. Alles (auch Automatisches) ist im UI änder- und aufhebbar.
**Ausnahme je Kurs** (`kurse.lehrer_manuell`, Migration 007; z.B. gleiches Kürzel an einer Kooperationsschule): im
Dialog „Klausur bearbeiten“ und in der Kursliste („Halbjahre & Kurse“, ✏️ bei der Lehrkraft) wählbar – „Automatisch“, „Keine Lehrkraft“ (`lehrer_id` NULL) oder eine bestimmte Lehrkraft
(`PUT /api/stufenleitung/kurse/{id}/lehrkraft`, `modus` auto|keine|konto). Bei `lehrer_manuell = 1` fassen Import
(`ordneLehrerZu`) und Kürzel-Zuordnung (`speichereLehrerZuordnung`) `lehrer_id` nicht an; solche Kurse erscheinen nicht
in den Zuordnungs-Listen der Kürzel.

**Externe Lehrkräfte** (`benutzer.extern = 1`, `moodle_id = 'extern:…'`, Rolle `lehrkraft`): Lehrkräfte ohne
Moodle-Konto (z.B. Klausur an anderer Schule). Pflicht ist nur der Nachname und ein eindeutiges Kürzel (nach dem
Anlegen nicht mehr änderbar); Vorname und E-Mail sind optional (ohne Vorname kein Komma in der Anzeige „Nachname,
Vorname“; ohne E-Mail bekommt sie keine Anwesenheits-Mails, erscheint aber korrekt in den Listen). Verwaltbar von
**jeder** Stufenleitung und Admin, unabhängig von Stufen. Können sich nicht anmelden, erhalten aber die
Mail-Token-Links, sofern eine E-Mail hinterlegt ist. Der Moodle-Sync löscht sie nicht und lässt ihr Kürzel
unangetastet. Zwei verschiedene Kürzel derselben Person (z.B. altes und neues) sind unproblematisch – beide können
unabhängig voneinander per Zuordnung auf dasselbe Konto zeigen; `lehrer_zuordnungen` hat keine Eindeutigkeit auf
`benutzer_id`. Lehrkräfte ohne E-Mail sind in den Zuordnungs-Listen mit einem Hinweis („✉️ fehlt“) markiert.

**Klausuren:** Einzeln anlegen (Stufe → Kurs, mehrere Klausuren je Kurs) oder Excel-Paste: Spalten `Kurs, Datum
(TT.MM.JJJJ), Uhrzeit, Dauer, Quartal` (Kopfzeile Pflicht, Reihenfolge egal; `Anzeigename`/`TN` ignoriert). Die CSV-Vorlage
(`GET /api/klausuren/vorlage?halbjahr_id=`) und der Import (`POST …/paste-import?halbjahr_id=`) beziehen sich auf ein
gewähltes Halbjahr, weil Kurskürzel nur je Halbjahr eindeutig sind. Import-Priorität: gleicher Kurs+Datum → aktualisieren;
Klausur ohne Datum → füllen; sonst neu. Undatierte Klausuren stehen unter den datierten. Nach dem Excel-Import
wechselt „Zur Übersicht“ per Button auf den Übersicht-Tab (kein `#klausuren`-Link – gleicher Hash löst kein Routing aus).
Anwesenheitsspalte der Übersicht (`renderAnwesenheitStatus(k)`, API liefert `anwesenheit_erfasst` und
`anwesenheit_fehlend`): „–“ (noch nicht fällig, gleiche 12-Uhr-Regel wie der Cron) · „⏳ Rückmeldung fehlt“ ·
„⏳ x von n offen“ · „✓ alle anwesend“ · „✗ x von n gefehlt“; für Admin/Stufenleitung darunter klein
„❔ x Entschuldigung(en) offen“ (`entschuldigung_offen` = fehlend mit `entschuldigt IS NULL`). Bei den
Nachschreibterminen sind die Kurs-Tags für Admin/Stufenleitung Buttons, die denselben Anwesenheitsdialog der
ursprünglichen Klausur öffnen (`zeigeAnwesenheitDialog(k, nachSpeichern)`; die API liefert dafür je Klausur
`termin_datum` der Originalklausur); nach dem Speichern wird die Liste neu geladen.
Jeder Nachschreibtermin zeigt die Zahl seiner Nachschreiber*innen (Personen in mehreren Klausuren einmal gezählt, `zaehleNachschreiber`);
„Klausuren verknüpfen“ ist ein Dialog (`zeigeKlausurVerknuepfungDialog`): Filter nach Quartal (Schuljahr+Quartal) und
„bereits mit anderen Terminen verknüpfte ausblenden“, beides in `localStorage` gemerkt (`ladeEinstellung`, im iframe evtl.
gesperrt → try/catch); mit anderen Terminen verknüpfte Klausuren sind ausgegraut (API: `nachschreibtermine` je Klausur bei
`?nachschreiber=1`); angehakte Klausuren bleiben trotz Filter sichtbar. „Export (.csv)“ je Termin
(`GET /api/nachschreibtermine/{id}/export`): Kurs, Lehrkraft, Schüler*in, Dauer der Originalklausur.
**Quartal** setzen: Dialog „Klausur bearbeiten“, Einzelanlage, Excel-Import (optionale Spalte `Quartal`, „3“/„3. Quartal“;
leer = vorhandenes behalten). `PUT /klausuren/{id}` ohne Schlüssel `quartal` lässt es unverändert.

**E-Mail** (`Cron/cron_script.php`, stündlich; `Mail/`): Erstmeldung an die Fachlehrkraft, sobald der
Klausurtermin (Datum+Uhrzeit; **ohne Uhrzeit gilt 12 Uhr**, ohne Datum nie) vergangen ist; solange danach keine Anwesenheit erfasst ist (egal ob per Mail-Link
oder direkt im Tool), **täglich** eine Erinnerung – kein einmaliges Erinnern nach 7 Tagen mehr. Die Stufenleitung
bekommt **keine** eigene Erinnerung (bewusst entfernte Funktion, siehe Migration 005). Token
(`random_bytes(32)`, kein Ablauf) – **ohne Login**, Token = Authentifizierung. Die Mail enthält **genau einen** Link:
`GET /anwesenheit/eingabe?token=` → Seite mit „Ja, alle waren anwesend“ (`POST /anwesenheit/alle-da`) und darunter
der Einzeleingabe (`POST /anwesenheit/token-eintrag`, vorhandene Einträge vorausgefüllt). **Kein GET speichert etwas**,
weil Link-Scanner von Mail-Sicherheitsfiltern (z.B. Defender Safe Links) Links automatisch aufrufen – sonst stünde
fälschlich „alle anwesend“ im Tool und die Erinnerungen blieben aus. `GET /anwesenheit/alle-da?token=` (alte Mails)
zeigt dieselbe Eingabeseite. Manuell auslösen (immer als
`erstmeldung`): `POST /api/stufenleitung/email-ausloesen/{klausur_id}`. Mail-HTML ist **Outlook-tauglich** gebaut
(Tabellen-Layout, `bgcolor`, nur px, Buttons als Tabellenzellen; kein `rem`/`max-width`/`border-radius`/`inline-block`
– Test `testLayoutIstOutlookTauglich`). Die Textfassung (`Mailer::alsText`) behält Links als „Text: URL“.

**Moodle** (`Auth/MoodleApi`): `core_user_get_users` für `auth=ldap` und `manual` (`{MOODLE_URL}/webservice/rest/server.php`).
Lehrkraft = Custom-Field `klasse == "Lehrkraft"`; Kürzel aus dem Nachnamen (`Gebauer (SZ)` → `SZ`); E-Mail nur für
Lehrkräfte; Stufe aus `klasse` (enthält es „Koop“ = Gäste anderer Schulen, wird
immer `Koop` gespeichert und die Person bei jeder Stufe zur Zuordnung angeboten, `matchesStufe`). Nicht mehr vorhandene, unreferenzierte, nicht-externe Konten werden gelöscht.
Ausgelöst wird `MoodleApi::sync()` auf zwei Wegen: manuell über `POST /api/admin/moodle-sync` (jederzeit, ohne
Einschränkung) und automatisch als erster Schritt von `Cron/cron_script.php` – dort aber höchstens einmal
täglich (`moodle_sync_status`, Tabelle mit einer Zeile `id=1`; `MoodleApi::wurdeHeuteSynchronisiert()` prüft
`DATE(zuletzt_am) = CURDATE()` **in SQL**, um Zeitzonen-Differenzen zwischen PHP und der Datenbank zu vermeiden).
Ein manueller Sync setzt denselben Zeitstempel, sodass der Cronjob am selben Tag nicht doppelt synchronisiert.
Schlägt der automatische Sync fehl (z.B. `MOODLE_URL`/`MOODLE_API_TOKEN` nicht gesetzt), wird das geloggt, aber
der Rest des Cronjobs (Anwesenheits-Mails) läuft trotzdem weiter; der nächste stündliche Lauf versucht es erneut.

## API (`public/api.php`)

`GET /api/me` · Admin: `/admin/benutzer[/{id}/rollen]`, `/admin/moodle-sync`, `/admin/migrationen`, `/admin/faecher[/{k}]`, `/admin/stufen`,
`/admin/benutzer/{id}/stufenleitungen` · Stufenleitung: `/stufenleitung/gomsth-import`, `…/zuordnungen` (GET/POST),
`…/moodle-schueler`, `…/externe-lehrkraefte[/{id}]`, `…/meine-stufen[/{id}]`, `…/lehrkraefte`, `…/halbjahre[/{id}/kurse]`,
`…/halbjahr-vorschlag`, `…/kurse/{id}[/schueler|/lehrkraft|/zusatz-schueler[/{ks}]]`, `…/entschuldigung/{id}`,
`…/email-ausloesen/{klausur}`, `…/daten/{halbjahr}` (löschen) · Klausuren: `/klausuren[/{id}]`, `/klausuren/vorlage`,
`/klausuren/paste-import`, `/klausuren/meine-nachschreibtermine`, `/kurse` · `/nachschreibtermine[/{id}[/klausuren|/export]]` ·
`/anwesenheit/{klausur}`, `/nachschreib-anwesenheit/{id}` · Schüler: `/schueler/meine-klausuren`, `…/meine-nachschreibtermine`.
Feste Routen stehen **vor** Routen mit `{id}`. Die Rollen je Route stehen am Ende der Registrierung in `api.php`.

## Frontend (`public/assets/app.js`)

Eine Datei, Hash-Routing (`VIEWS`), `apiFetch('/pfad')` (JSON, wirft `Error` mit der Servermeldung), Dialoge als
`.dialog-overlay` (`schliessbar()`), Rollen über `hatRolle()`. **Immer `escHtml()`** für Daten in `innerHTML`.
Zuordnungs-Ansicht lädt nach jeder Änderung neu (`ladeZuordnungen`) und behält Tab/Filter (`zuordnungenZustand`).
CSS in `app.css` (funktional, eigenes Design, keine Frameworks).
`/me`-Daten (Name, Rollen, eigene Stufen) bettet `layout.php` als `window.KLAUSURPLAN_ME` ein; das Frontend holt sie
über `holeMe()` (Zwischenspeicher `meCache`, jede nicht-GET-Anfrage in `apiFetch` verwirft ihn) – spart beim
Seitenaufbau eine Anfrage. Jede API-Antwort trägt einen `Server-Timing`-Header (gesamt / db-verbindung / handler),
sichtbar in den Browser-Entwicklertools (Netzwerk → Timing) – zur Diagnose von Ladezeiten auf dem Server.

## Sicherheit & Datenschutz

- Prepared Statements; Ausgaben escapen (HTML-Token-Seiten mit `htmlspecialchars`, JSON im Frontend mit `escHtml`).
- Session: PHP-Sessions (`klausurplan_session`, httponly, SameSite=Lax), `session_regenerate_id()` nach Login.
  `api.php`/`index.php` starten sie mit `Session::start(nurLesen: true)` (= `session_start()` + sofort
  `session_write_close()`), damit parallele API-Anfragen nicht an der Session-Sperre hintereinander warten; bewusst
  nicht `read_and_close`, weil sonst der Zeitstempel nicht erneuert wird und die GC aktive Sitzungen löscht. Nur
  `lti-launch.php` schreibt in die Session (normaler Start). **Neue API-Routen dürfen nichts in `$_SESSION` schreiben.**
- Schüler*innen sehen nur eigene Daten (`SchuelerApi` fragt ausschließlich mit der eigenen ID ab).
- CSP über `.htaccess`/`api.php`/`index.php` (nur `'self'`, Frame-Ancestors Moodle). Kein Zugriffs-Log, aber PHP-Error-Log aktiv.
- Halbjahre samt Klausuren löschbar (CASCADE). `.env`, `*.key`, `vendor/` nie committen (`.gitignore`).
- Bekannt/offen: kein CSRF-Token (SameSite=Lax + JSON-Content-Type); transitive Composer-Abhängigkeiten
  (guzzle, commonmark) haben Advisories (`composer audit`) – bei Gelegenheit `composer update` prüfen.
