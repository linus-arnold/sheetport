export type Language = "en" | "de";

const en = {
  loadingShop: "Loading shop data",
  openInShopifyTitle: "Please open in Shopify",
  openInShopify: "Sheetport runs inside the Shopify admin. You will find it there under “Apps”.",
  noConnection: "Could not connect to the shop",
  missingAreas: "Some areas could not be loaded, their columns are missing",
  shopSize: (products: number, variants: number) =>
    `${products.toLocaleString("en")} products, ${variants.toLocaleString("en")} variants`,
  language: "Language",
  exportProducts: "Export products",
  fileHeadersHint: "",
  selectAll: "Select all",
  clearSelection: "Clear selection",
  searchColumns: "Search columns",
  columnsSelected: (count: number, total: number) => `${count} of ${total} columns selected`,
  count: (count: number, total: number) => `${count} of ${total}`,
  expand: (title: string) => `Expand ${title}`,
  collapse: (title: string) => `Collapse ${title}`,
  format: "File format",
  export: "Export",
  loading: "Loading data from Shopify …",
  loadingPrices: "Loading catalog prices …",
  creatingFile: "Creating file …",
  exportDone: "Export finished",
  exportSummary: (products: number, rows: number, seconds: number) =>
    `${products.toLocaleString("en")} products in ${rows.toLocaleString("en")} rows, ${seconds} s`,
  exportFailed: "Export failed",
  noProducts: "The shop has no products",
  otherMetafields: "All other metafields without a definition",
  httpError: (status: number) => `Shopify responded with HTTP ${status}`,
  overloaded:
    "Shopify is overloaded and not accepting any requests right now. Please try again in a few minutes.",
  noData: "Shopify returned no data",
  variantsMissing: (title: string, expected: number, actual: number) =>
    `“${title}” has ${expected} variants, but Shopify returned ${actual}. Please export again in a few minutes.`,
  textTooLong: (header: string) =>
    `A text in the column “${header}” is longer than an Excel cell allows. Please export as CSV or without this column.`,
  tooManyRows: "That is more rows than Excel allows. Please export as CSV.",
  areas: {
    channels: "Sales channels",
    catalogs: "Catalogs",
    locations: "Locations",
    metafields: "Metafields",
    variantMetafields: "Variant metafields",
  },
  groups: {
    basic: "Basic columns",
    seo: "SEO",
    channels: "Sales channels",
    category: "Category",
    collections: "Collections",
    media: "Media",
    variants: "Inventory / Variants",
    variantChannels: "Variant sales channels",
    cost: "Variant cost",
    shipping: "Shipping",
    customs: "Customs information",
    levels: "Inventory by location",
    catalogs: "Pricing by catalog",
    unitPrice: "Unit price",
    metafields: "Metafields",
    variantMetafields: "Variant metafields",
  },
};

export type Messages = typeof en;
export type GroupKey = keyof Messages["groups"];

const de: Messages = {
  loadingShop: "Shopdaten werden geladen",
  openInShopifyTitle: "Bitte in Shopify öffnen",
  openInShopify: "Sheetport läuft im Shopify-Admin. Dort findest du es unter „Apps“.",
  noConnection: "Keine Verbindung zum Shop",
  missingAreas: "Einige Bereiche konnten nicht geladen werden, ihre Spalten fehlen",
  shopSize: (products, variants) =>
    `${products.toLocaleString("de")} Produkte, ${variants.toLocaleString("de")} Varianten`,
  language: "Sprache",
  exportProducts: "Produkte exportieren",
  fileHeadersHint:
    "In der Datei bleiben die Spaltennamen englisch, damit sie zu Matrixify-Dateien passt.",
  selectAll: "Alle auswählen",
  clearSelection: "Auswahl aufheben",
  searchColumns: "Spalten durchsuchen",
  columnsSelected: (count, total) => `${count} von ${total} Spalten ausgewählt`,
  count: (count, total) => `${count} von ${total}`,
  expand: (title) => `${title} aufklappen`,
  collapse: (title) => `${title} zuklappen`,
  format: "Dateiformat",
  export: "Exportieren",
  loading: "Daten werden aus Shopify geladen …",
  loadingPrices: "Katalogpreise werden geladen …",
  creatingFile: "Datei wird erstellt …",
  exportDone: "Export fertig",
  exportSummary: (products, rows, seconds) =>
    `${products.toLocaleString("de")} Produkte in ${rows.toLocaleString("de")} Zeilen, ${seconds} s`,
  exportFailed: "Export fehlgeschlagen",
  noProducts: "Der Shop hat keine Produkte",
  otherMetafields: "Alle weiteren Metafelder ohne Definition",
  httpError: (status) => `Shopify antwortet mit HTTP ${status}`,
  overloaded:
    "Shopify ist gerade überlastet und nimmt keine Abfragen an. Bitte versuche es in ein paar Minuten noch einmal.",
  noData: "Shopify hat keine Daten geliefert",
  variantsMissing: (title, expected, actual) =>
    `„${title}“ hat ${expected} Varianten, Shopify hat aber ${actual} geliefert. Bitte exportiere in ein paar Minuten noch einmal.`,
  textTooLong: (header) =>
    `Ein Text in der Spalte „${header}“ ist länger, als eine Excel-Zelle erlaubt. Bitte exportiere als CSV oder ohne diese Spalte.`,
  tooManyRows: "Das sind mehr Zeilen, als Excel erlaubt. Bitte exportiere als CSV.",
  areas: {
    channels: "Vertriebskanäle",
    catalogs: "Kataloge",
    locations: "Standorte",
    metafields: "Metafelder",
    variantMetafields: "Varianten-Metafelder",
  },
  groups: {
    basic: "Grunddaten",
    seo: "SEO",
    channels: "Vertriebskanäle",
    category: "Kategorie",
    collections: "Kollektionen",
    media: "Bilder und Medien",
    variants: "Bestand und Varianten",
    variantChannels: "Vertriebskanäle der Varianten",
    cost: "Einkaufspreis",
    shipping: "Versand",
    customs: "Zollangaben",
    levels: "Bestand je Standort",
    catalogs: "Preise je Katalog",
    unitPrice: "Grundpreis",
    metafields: "Metafelder",
    variantMetafields: "Metafelder der Varianten",
  },
};

const MESSAGES: Record<Language, Messages> = { en, de };
const STORAGE_KEY = "sheetport.language";

/** Deutsche Namen der Spalten. Bei `X: Name` und `X / Name` zählt nur der Teil davor. */
const GERMAN_COLUMNS: Record<string, string> = {
  Handle: "Handle (URL-Name)",
  Command: "Befehl",
  Title: "Titel",
  "Body HTML": "Beschreibung (HTML)",
  Vendor: "Hersteller",
  Type: "Produkttyp",
  "Tags Command": "Befehl für Tags",
  "Created At": "Erstellt am",
  "Updated At": "Geändert am",
  "Template Suffix": "Theme-Vorlage",
  "Gift Card": "Gutschein",
  URL: "Adresse im Shop",
  "Total Inventory Qty": "Gesamtbestand",
  "Row #": "Zeilennummer",
  "Top Row": "Erste Zeile des Produkts",
  "SEO Title": "SEO-Titel",
  "SEO Description": "SEO-Beschreibung",
  Published: "Veröffentlicht",
  "Published At": "Veröffentlicht am",
  "Category: ID": "Kategorie: ID",
  "Category: Name": "Kategorie: Name",
  Category: "Kategorie",
  Collections: "Alle Kollektionen",
  "Custom Collections": "Manuelle Kollektionen",
  "Smart Collections": "Automatische Kollektionen",
  "Image Type": "Medientyp",
  "Image Src": "Bildadresse",
  "Image Command": "Befehl für Bilder",
  "Image Position": "Bildposition",
  "Image Width": "Bildbreite",
  "Image Height": "Bildhöhe",
  "Image Alt Text": "Alternativtext",
  "Variant Inventory Item ID": "Bestandsartikel-ID",
  "Variant ID": "Varianten-ID",
  "Variant Command": "Befehl für Varianten",
  "Option1 Name": "Option 1: Name",
  "Option1 Value": "Option 1: Wert",
  "Option2 Name": "Option 2: Name",
  "Option2 Value": "Option 2: Wert",
  "Option3 Name": "Option 3: Name",
  "Option3 Value": "Option 3: Wert",
  "Variant Position": "Position der Variante",
  "Variant SKU": "Artikelnummer (SKU)",
  "Variant Barcodes": "Barcodes",
  "Variant Barcodes Command": "Befehl für Barcodes",
  "Variant Image": "Bild der Variante",
  "Variant Price": "Preis",
  "Variant Compare At Price": "Vergleichspreis",
  "Variant Taxable": "Steuerpflichtig",
  "Variant Inventory Tracker": "Bestandsverfolgung",
  "Variant Inventory Policy": "Verkauf ohne Bestand",
  "Variant Fulfillment Service": "Versanddienstleister",
  "Variant Inventory Qty": "Bestand",
  "Variant Inventory Adjust": "Bestand anpassen",
  "Variant Published": "Variante veröffentlicht",
  "Variant Published At": "Variante veröffentlicht am",
  "Variant Cost": "Einkaufspreis",
  "Variant Requires Shipping": "Muss versendet werden",
  "Variant Packed Length": "Paketlänge",
  "Variant Packed Width": "Paketbreite",
  "Variant Packed Height": "Pakethöhe",
  "Variant Packed Dimension Unit": "Einheit der Paketmaße",
  "Variant Weight": "Gewicht",
  "Variant Weight Unit": "Gewichtseinheit",
  "Variant Country of Origin": "Ursprungsland",
  "Variant Province of Origin": "Ursprungsregion",
  "Variant HS Code": "Zolltarifnummer",
  "Variant HS Codes By Country": "Zolltarifnummern je Land",
  "Inventory Available": "Verfügbar",
  "Inventory Available Adjust": "Verfügbar anpassen",
  "Inventory On Hand": "Vorrätig",
  "Inventory On Hand Adjust": "Vorrätig anpassen",
  "Inventory Committed": "Zugesagt",
  "Inventory Reserved": "Reserviert",
  "Inventory Damaged": "Beschädigt",
  "Inventory Damaged Adjust": "Beschädigt anpassen",
  "Inventory Safety Stock": "Sicherheitsbestand",
  "Inventory Safety Stock Adjust": "Sicherheitsbestand anpassen",
  "Inventory Quality Control": "Qualitätskontrolle",
  "Inventory Quality Control Adjust": "Qualitätskontrolle anpassen",
  "Inventory Incoming": "Eingehend",
  Included: "Enthalten",
  Price: "Preis",
  "Compare At Price": "Vergleichspreis",
  "Variant Unit Price": "Grundpreis",
  "Variant Unit Price: Total Measure Value": "Inhalt: Menge",
  "Variant Unit Price: Total Measure Unit": "Inhalt: Einheit",
  "Variant Unit Price: Base Measure Value": "Bezugsmenge: Wert",
  "Variant Unit Price: Base Measure Unit": "Bezugsmenge: Einheit",
};

function initialLanguage(): Language {
  let saved: string | null = null;
  try {
    saved = localStorage.getItem(STORAGE_KEY);
  } catch {
    // Browser kann Speicher in eingebetteten Seiten sperren.
  }
  // Shopify übergibt die Sprache des Admins in der Adresse.
  const wanted =
    saved ?? new URLSearchParams(globalThis.location?.search).get("locale") ?? navigator.language;
  return wanted.startsWith("de") ? "de" : "en";
}

let language = initialLanguage();

export const currentLanguage = (): Language => language;

/** Texte in der gewählten Sprache */
export const t = (): Messages => MESSAGES[language];

export function setLanguage(next: Language): void {
  language = next;
  try {
    localStorage.setItem(STORAGE_KEY, next);
  } catch {
    // Dann gilt die Wahl nur bis zum nächsten Laden.
  }
}

/** Name einer Spalte in der Auswahl; in der Datei steht immer der englische Name. */
export function columnName(name: string): string {
  if (language === "en") return name;
  const exact = GERMAN_COLUMNS[name];
  if (exact) return exact;
  const [, prefix, rest] = /^(.+?)((?:: | \/ ).+)$/.exec(name) ?? [];
  return prefix && GERMAN_COLUMNS[prefix] ? GERMAN_COLUMNS[prefix] + rest : name;
}
