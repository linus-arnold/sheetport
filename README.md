<img src="assets/sheetport-logo.svg" alt="" width="80" />

# Sheetport

Sheetport ist eine Shopify-App, die Produkte und Kollektionen als Excel- oder
CSV-Datei exportiert und geänderte Dateien wieder importiert. Sie läuft direkt im
Shopify-Admin und braucht keinen eigenen Server.

## Export

![Spaltenauswahl für den Export](assets/screenshot-export.png)

Produkte oder Kollektionen und die Spalten auswählen, Excel oder CSV wählen, exportieren. Zur Auswahl stehen unter
anderem Preise, Bestände je Standort, Bilder, SEO, Vertriebskanäle, Kataloge und
Metafelder.

Mit Filtern exportierst du nur einen Teil der Produkte, zum Beispiel alle ohne
SEO-Beschreibung oder alle eines Herstellers. Filtern lässt sich nach fast jeder
Spalte, mehrere Filter müssen alle zutreffen.

Sheetport merkt sich die letzte Auswahl. Wiederkehrende Exporte lassen sich als
Vorlage speichern. Beides liegt nur im Browser, nicht in Shopify, und gilt darum je
Gerät.

## Import

![Vorschau eines Imports](assets/screenshot-import.png)

Datei ablegen, Änderungen prüfen, importieren. Die Vorschau zeigt für jeden
Eintrag den alten und den neuen Wert. Geschrieben wird erst nach einem Klick auf
**Importieren**. Danach vergleicht Sheetport die Datei noch einmal mit dem Shop
und zeigt, was nicht geklappt hat. Das Ergebnis gibt es auch als Datei: deine Tabelle
mit den zusätzlichen Spalten `Import Result` und `Import Comment`.

- Jede Spalte hat einen festen englischen Namen. Daran erkennt Sheetport, welches
  Feld gemeint ist. Die Reihenfolge der Spalten ist egal.
- Auch Produktdateien aus Matrixify lassen sich einlesen.
- Fehlt eine Spalte in der Datei, bleibt das Feld im Shop unverändert. Eine leere
  Zelle leert das Feld, außer bei Pflichtangaben wie Titel, Preis und Bestand.
- In der Spalte `Command` steht, was mit einem Eintrag passieren soll, zum Beispiel
  `MERGE`, `UPDATE`, `REPLACE` oder `DELETE`. Ohne Befehl gilt `MERGE`.
- `REPLACE` in der Spalte `Command` löscht den Eintrag und legt ihn aus der Datei neu an. Was
  nicht in der Datei steht, geht dabei verloren. Bevor etwas gelöscht wird, fragt
  Sheetport noch einmal extra nach.
- Katalogpreise lassen sich noch nicht importieren. Die Vorschau weist darauf hin.

Der Import ist neu und in einem Shopify-Testshop mit rund 170 Produkten auf einmal
ausprobiert. Probiere ihn zuerst mit einem einzelnen Produkt aus.

## Kollektionen

Eine Kollektion bekommt ihre Produkte aus Quellen. Eine Quelle hat Bedingungen, von
Hand gewählte Produkte oder andere Kollektionen. In der Datei steht jede Bedingung
und jedes Produkt in einer eigenen Zeile:

| Handle | Title  | Condition: Field | Condition: Relation | Condition: Value | Condition: Match |
| ------ | ------ | ---------------- | ------------------- | ---------------- | ---------------- |
| winter | Winter | Tag              | Includes            | Winter, Schnee   | OR               |
| winter |        | Price            | Greater than        | 200              |                  |
| winter |        | Manual Selection |                     | mein-snowboard   |                  |

- Normalerweise kommen die Zeilen aus der Datei dazu. Was schon da ist, bleibt. Mit
  `DELETE` bei `Condition: Command` fällt eine Zeile weg.
- Mit `REPLACE` bei `Source: Command` bleibt nur übrig, was in der Datei steht. Das
  brauchst du auch, wenn du den Wert einer Bedingung änderst.
- `Sort: Position` sortiert die Produkte. Das geht nur, wenn bei `Sort Order` der
  Wert `Manual` steht.
- Quellen, die andere Apps verwalten, bleiben unverändert.
- Das Blatt heißt `Collections`. Dateien mit den Blättern `Smart Collections` oder
  `Custom Collections` liest Sheetport nicht.

## Einrichten

Du brauchst einen Shopify-Shop, einen GitHub-Account und Node.js 24.

1. Dieses Repository forken und klonen. Im Fork unter **Settings → Pages** als
   Quelle **GitHub Actions** wählen.
2. `shopify.app.example.toml` nach `shopify.app.toml` kopieren und die App anlegen:

   ```sh
   npx @shopify/cli app config link
   ```

3. In `shopify.app.toml` die Adresse der GitHub-Pages-Seite bei `application_url`
   und `redirect_urls` eintragen, zum Beispiel `https://name.github.io/sheetport/`.
   Die Abschnitte `[access_scopes]` und `[access.admin]` müssen so aussehen wie in
   der Vorlage.
4. Im Fork unter **Settings → Secrets and variables → Actions → Variables** die
   Variable `VITE_SHOPIFY_CLIENT_ID` mit der `client_id` aus `shopify.app.toml`
   anlegen. Danach unter **Actions** den Workflow **Pages** starten.
5. Die Einstellungen an Shopify übertragen:

   ```sh
   npx @shopify/cli app deploy
   ```

6. Im Shopify Dev Dashboard die App öffnen und unter **Installs** im Shop
   installieren. Sie steht dann im Admin unter **Apps**. Gehört die App zu einem
   Partner-Konto, gibt es stattdessen unter **Distribution** einen Installationslink.

Wer nur exportieren möchte, lässt bei `scopes` alle Einträge mit `write_` weg. Der
Import-Knopf bleibt dann gesperrt.

## Entwickeln

```sh
npm ci
npm run dev     # läuft mit dem Demo-Shop der Shopify-Dokumentation, nur lesend
npm test
npm run build
```

Wie der Code aufgebaut ist und worauf man achten muss, steht in [AGENTS.md](AGENTS.md).
