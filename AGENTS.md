# Hinweise für Agenten

Für alle, die am Code arbeiten. Was die App kann und wie man sie einrichtet, steht in der
[README](README.md).

Sheetport exportiert Produkte und Kollektionen aus Shopify als Excel oder CSV und importiert
geänderte Dateien wieder.

## Regeln

- **Nie zuerst im echten Shop importieren.** Der Import ändert und löscht echte Daten. Neues
  Verhalten erst in einem Shopify-Testshop ausprobieren. Im echten Shop nur lesen, außer der
  Besitzer sagt ausdrücklich etwas anderes.
- **Das Repository ist öffentlich.** Keine Exportdateien, Namen, Adressen oder Kennungen aus
  einem echten Shop in Code, Tests, Screenshots oder Commits, keine privaten E-Mail-Adressen.
- **Jede Änderung ist vor dem Import sichtbar.** Was geschrieben wird, muss in der Vorschau
  stehen. Was Sheetport nicht schreiben kann, meldet die Vorschau, statt es zu verschweigen.
- **Keine laufenden Kosten.** Kein Server, keine Datenbank, keine bezahlten Dienste.
- **Ein Push auf `main` geht sofort online**, auch in den echten Shop. Vorher das OK des
  Besitzers holen.
- Texte in der App gibt es auf Deutsch und Englisch, beide in `src/i18n.ts`. Einfache Wörter
  benutzen.
- Kommentare und Commit-Nachrichten sind auf Deutsch.

## Aufbau

Reine Browser-App aus TypeScript und Vite, ohne Framework. Sie läuft eingebettet im
Shopify-Admin. App Bridge meldet die Anfragen an die Admin-API an, darum gibt es kein Token.
Die Version der API steht in `src/admin.ts`, außerdem in `vite.config.ts` und in
`shopify.app.toml` samt Vorlage.

`src/area.ts` ist der gemeinsame Einstieg für beide Bereiche. Die Oberfläche kennt nur diese
Schnittstelle.

| Aufgabe                          | Produkte     | Kollektionen                                  |
| -------------------------------- | ------------ | --------------------------------------------- |
| Daten laden                      | `load.ts`    | `collection-data.ts`                          |
| Spalten und ihre Werte           | `columns.ts` | `collection-columns.ts`                       |
| Tabelle bauen                    | `table.ts`   | `area.ts`                                     |
| Datei mit dem Shop vergleichen   | `preview.ts` | `collection-preview.ts`, dazu `conditions.ts` |
| Änderungen in Befehle übersetzen | `plan.ts`    | `collection-plan.ts`                          |
| Schreiben                        | `write.ts`   | `collection-write.ts`                         |

Für beide Bereiche:

- `admin.ts`: Anfragen an Shopify, Drosselung, Wiederholungen
- `shop.ts`: Kanäle, Standorte, Metafelder und Kollektionen des Shops
- `values.ts`: wann zwei Zellen als gleich gelten
- `file.ts`, `read-file.ts`, `result-file.ts`: Excel und CSV schreiben, lesen, Ergebnisdatei
- `filter.ts`, `storage.ts`: Filter, gemerkte Auswahl und Vorlagen
- `main.ts`, `import-view.ts`, `filter-view.ts`, `picker.ts`, `presets.ts`, `dom.ts`: Oberfläche

**Export:** Jede Spalte nennt in `parts`, welche Daten sie braucht. Geladen wird nur das.

**Import:** Die Vorschau vergleicht jede Zelle mit dem Wert, den der Export dafür schreiben
würde. Daraus entsteht je Eintrag ein Plan, und erst der wird geschrieben. Danach lädt
`verify` den Shop neu und vergleicht noch einmal. Wer am Format einer Spalte etwas ändert,
ändert also Export und Import zugleich.

## Was man über Shopify wissen muss

Alles hier ist im Testshop oder an echten Dateien aufgefallen und steht zum Teil nicht in der
Dokumentation.

- **Übersetzte Namen:** Shopify liefert Kanäle und Kategorien in der Sprache des Admins,
  „Onlineshop“ statt „Online Store“. In der Datei stehen die englischen Kanalnamen, übersetzte
  werden beim Import auch erkannt. Bei Kategorien zählt die ID.
- **SEO:** Wer nur Titel oder nur Beschreibung schickt, leert das andere Feld. Darum immer
  beide mitschicken.
- **Entwürfe und archivierte Produkte:** `publishedOnPublication` verneint dort jeden Kanal. Die
  Zuweisung steht nur in `resourcePublicationsV2`.
- **Bestand ohne Verfolgung:** Shopify speichert trotzdem Zahlen, sie sagen nichts aus. In der
  Datei steht dann `Stocked` beim verfügbaren Bestand, die übrigen Spalten sind leer. Der
  Import vergleicht mit der gespeicherten Zahl (`forImport`).
- **Automatische Kollektionen:** `ruleSet` fehlt bei allem, was die früheren Regeln nicht
  ausdrücken können. Darum zählen auch die Bedingungen in `sources`.
- **Quellen von Kollektionen:** Quellen, die Sheetport anlegt, tragen die Kennung von Sheetport
  als `app`. Nur Quellen mit einer anderen App sind gesperrt.
- **Bedingungen von Kollektionen:** „Ist gleich“, „beginnt mit“ und „endet mit“ gehen nur mit
  `OR`, „ist nicht gleich“ und „enthält nicht“ nur mit `AND`. „Enthält“ braucht mindestens drei
  Zeichen. Ausgeschlossene Kollektionen müssen in einer Quelle allein stehen. Tags und
  Metafelder erlauben beides.
- **Drosselung:** Abfragen kosten Punkte. Ist eine Seite zu teuer, halbiert `pages` sie.
- **Schreiben nach einem Verbindungsfehler:** Ob der Befehl ankam, ist offen. Darum wiederholt
  `adminMutation` ihn nicht.

## Dateiformat

- Eine Zeile gehört immer zu einem Eintrag. Bei Produkten teilen sich das n-te Bild und die n-te
  Variante eine Zeile. Bei Kollektionen hat jede Bedingung und jedes gewählte Produkt eine eigene.
- `ID` und `Handle` stehen in jeder Zeile, damit sich die Datei beim Import sicher zuordnen lässt.
  Lange Produktangaben wie Beschreibung, SEO und Metafelder stehen nur in der ersten.
- Spaltennamen sind immer englisch, auch wenn die App auf Deutsch läuft. So passt eine Datei
  unabhängig von der Sprache. Übersetzt ist nur die Auswahl in der App.
- Spalten je Kanal, Standort oder Katalog tragen dessen Namen, zum Beispiel
  `Inventory Available: Lager`. Kanäle stehen alphabetisch.
- `Command` sagt, was mit dem Eintrag passieren soll. Der Export schreibt `MERGE` hinein.
- Produkte sind nach ID sortiert, damit zwei Exporte vergleichbar bleiben.
- Verweise in Metafeldern stehen als Handle oder Dateiname da, nicht als Shopify-ID.
- Ohne Kategorie steht immer `Uncategorized`, sonst der Name in der Sprache des Shops.

Spaltennamen, Reihenfolge und Werte nicht ohne Grund ändern: Gespeicherte Dateien und Vorlagen
hängen daran, und Dateien lassen sich so auch mit anderen Tabellen-Apps für Shopify austauschen.

Beim Import fehlen noch: Katalogpreise und alle Bestandsarten außer dem verfügbaren Bestand.

## Prüfen

```sh
npm test
npm run build
npx prettier@3.10.3 --print-width 100 --write <geänderte Dateien in src>
```

`src/write.test.ts` und `src/collections.test.ts` bauen einen Shop nach und prüfen, ob nach dem
Import wirklich das im Shop steht, was die Vorschau angekündigt hat. Neues Verhalten beim
Schreiben gehört dort hinein.

Die Tests kennen nur, was wir über Shopify annehmen. Neue Abfragen und Schreibbefehle darum
zusätzlich im Testshop ausführen:

```sh
npx @shopify/cli app execute -s <testshop>.myshopify.com --version 2027-01 --query-file abfrage.graphql
```

Die wichtigste Probe nach jeder Änderung am Export: alle Spalten exportieren und die Datei
unverändert in die Vorschau geben. Sie darf keine Änderung, keinen Fehler und keine unbekannte
Spalte zeigen.

Nach abgebrochenen Läufen nachsehen, ob Node-Prozesse der Shopify-CLI hängen geblieben sind.
Sie können viel Speicher belegen. Nur die eigenen beenden.

## Online stellen

Ein Push auf `main` startet den Workflow **Pages**: Tests, Build, GitHub Pages. Danach prüfen,
ob die Seite das neue Skript ausliefert. Im Shopify-Admin muss man die App einmal neu laden.

`npx @shopify/cli app deploy` ist nur nötig, wenn sich `shopify.app.toml` ändert, zum Beispiel
bei neuen Rechten. Die Datei liegt nur lokal; `app config link` holt sie auf einem neuen Rechner
wieder.
