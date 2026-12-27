<img src="assets/sheetport-logo.svg" alt="" width="96" />

# Sheetport

Eigene Shopify-App für Export und Import von Shop-Daten als Tabelle. Sie öffnet
sich eingebettet im Shopify-Admin.

**Stand:** Der Produkt-Export ist fertig, der Import fehlt noch.

## Produkt-Export

- Excel oder CSV mit frei wählbaren Spalten: Grunddaten, SEO, Vertriebskanäle, Kategorie,
  Kollektionen, Medien, Varianten, Einkaufspreis, Versand, Zoll, Bestand je Standort,
  Katalogpreise, Grundpreis und Metafelder.
- Filter nach Status, Hersteller, Produkttyp, Tag und Kollektion.
- Vorlagen für Spalten, Filter und Format. Sie liegen nur im eigenen Browser.
- Spaltennamen und Zeilenaufbau folgen dem Format von Matrixify: Bilder und Varianten eines
  Produkts teilen sich die Zeilen, Produktdaten wiederholen sich.
- `Adjust`-Spalten sind immer leer, sie sind zum Ausfüllen für einen Import gedacht.
- Metafelder mit Verweisen zeigen Handle oder Dateiname. Verweise auf Metaobjekte und Seiten
  bleiben als Shopify-ID stehen, Textlisten als JSON.

## Aufbau

- Reine Browser-App (Vite, TypeScript, Polaris-Webkomponenten), kein eigener Server.
- Die Admin-API wird über App Bridge direkt aus dem Browser abgefragt
  (`embedded_app_direct_api_access`). Es gibt kein Token und kein Secret im Code.
- Zum Betrieb reicht ein statischer Hoster mit HTTPS, hier GitHub Pages.

## Entwickeln

```
npm install
npm test
npm run dev
```

`npm run dev` läuft im normalen Browser und zeigt den öffentlichen Demo-Shop der Shopify-Doku.

## In den eigenen Shop einbinden

Jeder Shop braucht eine eigene App im Shopify Dev Dashboard, weil
Custom-Apps nicht in fremden Shops installiert werden können.

1. Dieses Repository forken und unter Settings → Pages als Quelle „GitHub Actions“ wählen.
2. `shopify.app.example.toml` nach `shopify.app.toml` kopieren, dann
   `npx @shopify/cli app config link` ausführen und eine neue App anlegen.
3. Die Client-ID aus `shopify.app.toml` im Repository als Actions-Variable
   `VITE_SHOPIFY_CLIENT_ID` eintragen und den Workflow „Pages“ starten.
4. In `shopify.app.toml` die Adresse der Seite sowie die Abschnitte `[access_scopes]`
   und `[access.admin]` aus der Vorlage übernehmen.
5. `npx @shopify/cli app deploy` ausführen.
6. Im Dev Dashboard die benutzerdefinierte Verteilung für den Shop wählen und die App installieren.
