<img src="assets/sheetport-logo.svg" alt="" width="80" />

# Sheetport

Sheetport exportiert Shopify-Produkte als Excel- oder CSV-Datei. Du wählst die
Spalten für deinen Export selbst aus. So kannst du aus demselben Katalog eine
kompakte Preisliste oder eine Bestandsübersicht für mehrere Standorte erstellen.

## Produkte exportieren

Öffne **Apps → Sheetport** im Shopify-Admin. Über die Suche findest du einzelne
Spalten. Du kannst auch ganze Gruppen auswählen. Wähle anschließend **Excel**
oder **CSV** und starte den **Export**.

| Für diese Aufgabe | Nützliche Spalten |
| --- | --- |
| Verkaufspreise prüfen | Produkttitel, Varianten-SKU, Verkaufspreis, Vergleichspreis |
| Bestände abgleichen | Varianten-SKU, verfügbarer und reservierter Bestand je Standort |
| Produktseiten überarbeiten | Handle, Beschreibung, SEO-Titel, Meta-Beschreibung, Bild-URLs |

Weitere Spalten decken unter anderem Kollektionen, Vertriebskanäle, Katalogpreise,
Einkaufspreise, Versand, Zoll und Metafelder ab.

Sheetport liest die Produktdaten aus Shopify und erstellt die Datei im Browser.
Der Import von Änderungen in den Shop ist noch in Entwicklung.

## Import-Vorschau

Lege eine Excel- oder CSV-Datei in der App ab. Sheetport vergleicht sie mit dem
Shop und zeigt je Produkt den alten und den neuen Wert, dazu Fehler und
Warnungen. Dabei wird nichts in Shopify geschrieben. Dateien aus Matrixify
funktionieren ebenfalls.

## Aufbau der Datei

Die Spaltennamen und der Zeilenaufbau orientieren sich an Matrixify. Die
Oberfläche lässt sich zwischen Deutsch und Englisch umschalten. Die Spaltennamen
in der Datei bleiben auf Englisch. `ID` und `Handle` sind in jedem Export enthalten.

**Wie viele Zeilen hat ein Produkt?** Wenn du Varianten und Bilder exportierst,
teilen sie sich die Zeilen. Ein T-Shirt mit drei Größen und zwei Bildern ergibt
zum Beispiel drei Zeilen. Der folgende Ausschnitt zeigt drei ausgewählte Spalten.

| Title | Variant SKU | Image Src |
| --- | --- | --- |
| T-Shirt | TEE-S | https://example.com/front.jpg |
| T-Shirt | TEE-M | https://example.com/back.jpg |
| T-Shirt | TEE-L | |

Die Reihenfolge allein sagt nichts darüber aus, welches Bild zu welcher Variante
gehört.

- **Bestände** – Spalten mit `Adjust` im Namen bleiben beim Export leer. Sie
  sind für spätere Bestandskorrekturen vorgesehen.
- **Metafelder** – Bei Verweisen enthält die Datei je nach Typ den Handle oder
  den Dateinamen. Für Metaobjekte und Seiten bleibt die Shopify-ID erhalten.
  Textlisten erscheinen als JSON.

## Lokal entwickeln

Der Entwicklungsserver nutzt den öffentlichen Demo-Shop der Shopify-Dokumentation.
Für den ersten Export brauchst du daher keinen eigenen Shop. Der
[Pages-Workflow](.github/workflows/pages.yml) verwendet Node.js 24.

```sh
npm ci
npm run dev
```

Öffne die von Vite ausgegebene Adresse im Browser. Mit `npm test` führst du
die Tests aus. `npm run build` prüft die TypeScript-Typen und erstellt die
statische Website in `dist/`.

## Im eigenen Shop installieren

Sheetport nutzt Polaris-Webkomponenten und greift über App Bridge direkt auf
die Shopify Admin GraphQL API zu. Ein eigener Backend-Server ist dafür nicht
erforderlich. Die folgenden Schritte verwenden GitHub Pages für das Hosting.

1. **GitHub Pages aktivieren.** Erstelle einen Fork, klone ihn lokal und wähle
   im Fork unter **Settings → Pages** die Quelle **GitHub Actions**.
2. **Shopify-App verknüpfen.** Kopiere die [Konfigurationsvorlage](shopify.app.example.toml)
   nach `shopify.app.toml`. Führe im Projektverzeichnis
   `npx @shopify/cli app config link` aus und lege eine neue App an.
3. **Website veröffentlichen.** Hinterlege die `client_id` aus `shopify.app.toml`
   als GitHub-Actions-Variable `VITE_SHOPIFY_CLIENT_ID`. Verwende dafür nur die
   öffentliche Client-ID. Starte unter **Actions** den Workflow **Pages**.
4. **Shopify konfigurieren.** Trage die veröffentlichte Pages-URL einschließlich
   des Repository-Pfads in `shopify.app.toml` bei `application_url` und unter
   `[auth]` bei `redirect_urls` ein. Übernimm die Abschnitte `[access_scopes]`
   und `[access.admin]` aus der Vorlage.
5. **App installieren.** Veröffentliche die Konfiguration mit
   `npx @shopify/cli app deploy`. Wähle im Shopify Dev Dashboard die
   benutzerdefinierte Verteilung für den Shop und installiere die App.
