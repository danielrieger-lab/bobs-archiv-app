# Bobs Archiv über AltStore: automatisch neu signieren und aktualisieren

Mit einer kostenlosen Apple-ID ist eine selbst installierte App nur **7 Tage** gültig. AltStore signiert sie
vorher automatisch neu („Refresh“), und über die AltStore-Quelle dieses Repos kommen neue Builds als Update
aufs iPhone, ohne dass du die .ipa selbst herunterlädst.

## Wie es zusammenspielt

1. Du startest auf GitHub den Workflow **Build iOS sideload IPA** auf `main`.
2. Der Workflow baut die .ipa und legt ein Release `build-<Nummer>` mit `BobsArchiv.ipa` und `source.json` an.
3. AltStore liest die Quelle unter dieser festen Adresse und zeigt neue Builds als Update an:

   ```
   https://github.com/danielrieger-lab/bobs-archiv-app/releases/latest/download/source.json
   ```

4. AltServer auf dem PC signiert die App alle paar Tage im Hintergrund neu, solange iPhone und PC im selben
   WLAN sind.

Läufe auf anderen Branches erzeugen nur das ZIP unter „Artifacts“, kein Release. AltStore bekommt also nur
Builds von `main`.

## Einmalig einrichten (Windows)

1. **iTunes und iCloud direkt von apple.com installieren**, nicht aus dem Microsoft Store. AltServer braucht
   die Apple-Versionen.
2. **AltServer** von [altstore.io](https://altstore.io) installieren und starten. Es sitzt dann im Infobereich
   der Taskleiste.
3. iPhone per USB anschließen, in iTunes einmal „Diesem Computer vertrauen“ bestätigen und in iTunes beim
   iPhone **„Mit diesem iPhone über WLAN synchronisieren“** aktivieren. Ohne das klappt der Refresh nur per Kabel.
4. Im AltServer-Symbol **Install AltStore → dein iPhone** wählen und mit deiner Apple-ID anmelden.
5. Auf dem iPhone: **Einstellungen → Allgemein → VPN & Geräteverwaltung** → deine Apple-ID → Vertrauen.
   Ab iOS 16 außerdem **Einstellungen → Datenschutz & Sicherheit → Entwicklermodus** einschalten.
6. In AltStore: **Browse → Sources → +** und die Quell-Adresse von oben eintragen.
7. In der Quelle „Bobs Archiv“ antippen und installieren (Knopf „FREE“).

War die App vorher schon über eine heruntergeladene .ipa installiert: einmal löschen und über die Quelle neu
installieren, damit AltStore sie als Quell-App führt und Updates anbietet. Eigene Bewertungen liegen auf dem
Server und gehen dabei nicht verloren; nur noch nicht hochgeladene Offline-Änderungen vorher hochladen lassen.

## Damit das automatische Neusignieren klappt

- **AltServer muss auf dem PC laufen** (am besten in den Autostart legen) und der PC darf nicht schlafen, wenn
  der Refresh fällig ist.
- iPhone und PC im **selben WLAN**.
- In AltStore unter **Settings → Background Refresh** eingeschaltet lassen. iOS startet den Refresh im
  Hintergrund, am zuverlässigsten nachts beim Laden.
- In AltStore unter **My Apps** steht, wie viele Tage die App noch gültig ist. Wird es knapp, dort
  **Refresh All** tippen (PC an, AltServer läuft).

Läuft die Frist ab, startet die App nicht mehr. Dann reicht ein Refresh in AltStore; Daten gehen nicht verloren.

## Update auf einen neuen Build

1. Workflow auf GitHub auf `main` starten (Actions → Build iOS sideload IPA → Run workflow).
2. Nach etwa 20 Minuten erscheint das Update in AltStore unter **My Apps** (zum Neuladen nach unten ziehen).
3. **Update** tippen.

## Grenzen einer kostenlosen Apple-ID

- Höchstens **3 selbst signierte Apps** gleichzeitig (AltStore selbst zählt mit).
- Gültigkeit 7 Tage, dann Refresh nötig (siehe oben).
- Pro Woche höchstens 10 neue App-IDs. Bobs Archiv braucht nur eine.
