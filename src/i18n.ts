export type Language = "en" | "de";

/** Was ein Import endgültig löscht */
export interface Deletions {
  products: number;
  replaced: number;
  variants: number;
  images: number;
}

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
  presets: {
    title: "Preset",
    choose: "Choose a preset",
    none: "No presets yet",
    save: "Save as preset",
    saveTitle: "Save preset",
    saveShort: "Save",
    name: "Name",
    replaces: "Replaces the preset with this name.",
    saved: (name: string) => `Preset “${name}” saved`,
    blocked: "Your browser does not allow saving here",
    delete: "Delete preset",
    deleteTitle: (name: string) => `Delete the preset “${name}”?`,
    deleteText: "Only the preset is deleted. Nothing changes in your shop.",
  },
  filters: {
    title: "Filters",
    columnsTitle: "Columns",
    add: "Add filter",
    remove: "Remove filter",
    field: "Field",
    condition: "Condition",
    value: "Value",
    choose: "Please choose",
    several: "Separate several values with ;",
    days: "Number of days",
    variantHint: "A product is exported with all its variants as soon as one of them matches.",
    active: (count: number) => (count === 1 ? "1 filter" : `${count} filters`),
    incomplete: "A filter is incomplete",
    noMatch: "No product matches the filters",
    conditions: {
      is: "is",
      isNot: "is not",
      contains: "contains",
      containsNot: "does not contain",
      startsWith: "starts with",
      atLeast: "at least",
      atMost: "at most",
      since: "from",
      until: "until",
      lastDays: "in the last … days",
      yes: "yes",
      no: "no",
      empty: "is empty",
      filled: "is filled in",
    },
    statuses: { active: "Active", draft: "Draft", archived: "Archived", unlisted: "Unlisted" },
  },
  import: {
    title: "Import products",
    drop: "Drop an Excel or CSV file here",
    choose: "or choose a file",
    back: "Back",
    start: "Import",
    noWriteAccess: "Sheetport may only read this shop so far",
    importing: (done: number, total: number) => `Importing product ${done} of ${total} …`,
    remaining: (minutes: number) =>
      minutes < 1
        ? "less than a minute left"
        : `about ${minutes} ${minutes === 1 ? "minute" : "minutes"} left`,
    checking: "Checking the result in Shopify …",
    confirm: (count: number) =>
      count === 1
        ? "Really change 1 product?"
        : `Really change ${count.toLocaleString("en")} products?`,
    confirmText: "The values from the file are written to your shop. This cannot be undone.",
    cancel: "Cancel",
    deletes: ({ products, replaced, variants, images }: Deletions) =>
      [
        products && `${products.toLocaleString("en")} ${products === 1 ? "product" : "products"}`,
        replaced &&
          `${replaced.toLocaleString("en")} ${replaced === 1 ? "product" : "products"} (created again from the file)`,
        variants && `${variants.toLocaleString("en")} ${variants === 1 ? "variant" : "variants"}`,
        images && `${images.toLocaleString("en")} ${images === 1 ? "image" : "images"}`,
      ].filter((part) => typeof part === "string"),
    deletesTitle: "This will be deleted permanently:",
    deletesCheck: "Yes, delete permanently",
    startDeleting: "Import and delete",
    willDelete: "This product will be deleted permanently.",
    deleted: "Deleted",
    stillThere: "The product still exists",
    stop: "Stop",
    done: "Imported",
    failedShort: "Failed",
    notProcessed: "Not processed",
    resultFile: "Download result file",
    result: (done: number, failed: number, skipped: number) =>
      [
        `${done.toLocaleString("en")} imported`,
        failed && `${failed.toLocaleString("en")} failed`,
        skipped && `${skipped.toLocaleString("en")} not processed`,
      ]
        .filter(Boolean)
        .join(" · "),
    differs: (labels: string) => `Shopify stored something different: ${labels}`,
    partlySaved: "Some of the changes to this product may already be saved",
    checkFailed: "The result could not be checked",
    showAll: (count: number) => `Show all ${count}`,
    imageFailed: "Shopify could not load an image",
    imageSlow: "Shopify is still processing an image, the variant has no image yet",
    unexpectedVariant: "Shopify created an unexpected variant",
    pending: (products: number) =>
      products === 1
        ? "1 product will be changed"
        : `${products.toLocaleString("en")} products will be changed`,
    leftOut: (products: number) =>
      products === 1 ? "1 is skipped" : `${products.toLocaleString("en")} are skipped`,
    reading: "Reading file …",
    loadingShop: "Loading current data from Shopify …",
    failed: "The file could not be checked",
    fileSummary: (rows: number, products: number) =>
      `${rows.toLocaleString("en")} rows, ${products.toLocaleString("en")} products`,
    all: "All",
    actions: {
      error: "Error",
      delete: "Delete",
      replace: "Replace",
      create: "New",
      update: "Change",
      unchanged: "Unchanged",
      skip: "Skipped",
    },
    withWarnings: "With warnings",
    unknownColumns: "Unknown columns, will be ignored",
    fields: (count: number) => (count === 1 ? "1 field" : `${count} fields`),
    variants: (count: number) => (count === 1 ? "1 variant" : `${count} variants`),
    images: (count: number) => (count === 1 ? "1 image" : `${count} images`),
    rows: (rows: string) => `Row ${rows}`,
    row: (number: number) => `Row ${number}`,
    field: "Field",
    before: "In the shop",
    after: "From the file",
    empty: "empty",
    variant: "Variant",
    image: "Image",
    onlyVariant: "Only variant",
    more: (count: number) => `Show ${count} more`,
    nothingHere: "No changes",
    unreadable: "The file cannot be read. Please save it as .xlsx or .csv.",
    noProductSheet: "The file has several sheets, but none is called “Products”.",
    emptyFile: "The file contains no rows.",
    columnWithoutName: (number: number) => `Column ${number} contains values but has no name.`,
    duplicateColumn: (header: string) => `The column “${header}” appears twice.`,
    noIdentityColumn:
      "The file has no column that identifies products: ID, Handle, Title, Variant ID or Variant SKU.",
    unknownCommand: (header: string, value: string, row: number) =>
      `Row ${row}: “${value}” is not a valid value for “${header}”`,
    brokenId: (header: string, value: string) =>
      `“${value}” is not a valid ${header}. Excel may have shortened the number.`,
    idNotFound: (id: string) => `There is no product with ID ${id} in the shop`,
    titleNotUnique: (title: string, count: number) =>
      `The title “${title}” exists ${count} times in the shop. Please add the ID or handle.`,
    skuNotUnique: (sku: string) => `The SKU “${sku}” exists more than once`,
    noIdentity: "ID, handle and title are missing",
    rowsApart: (row: number) =>
      `Row ${row} belongs to this product but is separated from its other rows`,
    alreadyExists: "Already exists, NEW only creates new products",
    productNotFound: (command: string) => `Not in the shop, ${command} needs an existing product`,
    titleMissing: "A new product needs a title",
    replaceWarning:
      "The product is deleted and created again. Everything that is not in the file is lost, and its ID changes.",
    invalidValue: (label: string, value: string, row: number) =>
      `Row ${row}: “${value}” is not valid for “${label}”`,
    giftCardFixed: "“Gift Card” can only be set when a product is created",
    handleTaken: (handle: string, title: string) =>
      `The handle “${handle}” is already used by “${title}”`,
    smartCollection: (title: string) =>
      `“${title}” is a smart collection, products cannot be added by hand`,
    collectionNotFound: (name: string) => `The collection “${name}” does not exist and is skipped`,
    ignoredColumns: "Cannot be imported yet, changes in these columns are ignored",
    metafieldType: (label: string) => `The type of the metafield “${label}” is missing`,
    notAList: (label: string) => `“${label}” needs a list such as ["a", "b"]`,
    referenceNotFound: (name: string) => `“${name}” was not found in the shop`,
    notWhole: (label: string, value: string) => `“${value}” in “${label}” is not a whole number`,
    weightWithoutUnit: "A weight needs a unit (Variant Weight Unit)",
    incompleteDimensions: "Package dimensions need length, width, height and unit (cm or in)",
    incompleteUnitPrice: "A unit price needs total and base measure, each with value and unit",
    stockConflict: (location: string) => `The file contains two different stocks for “${location}”`,
    unknownTracker: (name: string) =>
      `Inventory tracker “${name}” is not supported, only “shopify”`,
    noImageLink: (source: string) => `“${source}” is not a link to an image`,
    lastVariant: "A product needs at least one variant, so not all of them can be deleted",
    notTracked: (variant: string) =>
      `“${variant}”: Shopify does not track this stock, add the column “Variant Inventory Tracker” with “shopify”`,
    shortNamespace: (label: string) =>
      `Metafield “${label}”: the part before the dot needs at least 3 characters`,
    unknownCountry: (code: string) => `“${code}” is not a country code such as DE or US`,
    titleTooLong: (length: number) => `The title has ${length} characters, Shopify allows 255`,
    adjustWithReplace:
      "“Adjust” columns do not work together with REPLACE, please use the stock itself",
    optionWithoutName: (column: number) =>
      `The name of option ${column} is missing (Option${column} Name)`,
    optionNames: (names: string) => `One option has several names in the file: ${names}`,
    optionNeedsAll: (name: string) =>
      `The option “${name}” is new, so the file must contain all variants of the product`,
    optionGone: (name: string) => `The option “${name}” no longer exists`,
    copyLeft: (handle: string) => `An unfinished copy is left in the shop: ${handle}`,
    optionIncomplete: (row: number) => `Row ${row}: option name or value is missing`,
    imageNotUnique: (name: string) => `Several images are called “${name}”`,
    imageNotFound: (name: string) => `The image “${name}” does not exist and cannot be deleted`,
    foreignVariant: (id: string) => `Variant ${id} belongs to another product`,
    variantNotFound: (name: string) => `The variant “${name}” does not exist`,
    variantTwice: (name: string) => `The variant “${name}” appears more than once in the file`,
    variantUnclear: (row: number) =>
      `Row ${row}: it is unclear which variant is meant. Please add variant ID, SKU or options.`,
    optionMissing: (option: string, row: number) =>
      `Row ${row}: no value for the option “${option}”`,
  },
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
  presets: {
    title: "Vorlage",
    choose: "Vorlage wählen",
    none: "Noch keine Vorlagen",
    save: "Als Vorlage speichern",
    saveTitle: "Vorlage speichern",
    saveShort: "Speichern",
    name: "Name",
    replaces: "Ersetzt die Vorlage mit diesem Namen.",
    saved: (name) => `Vorlage „${name}“ gespeichert`,
    blocked: "Dein Browser erlaubt das Speichern hier nicht",
    delete: "Vorlage löschen",
    deleteTitle: (name) => `Vorlage „${name}“ löschen?`,
    deleteText: "Gelöscht wird nur die Vorlage. In deinem Shop ändert sich nichts.",
  },
  filters: {
    title: "Filter",
    columnsTitle: "Spalten",
    add: "Filter hinzufügen",
    remove: "Filter entfernen",
    field: "Feld",
    condition: "Bedingung",
    value: "Wert",
    choose: "Bitte wählen",
    several: "Mehrere Werte mit ; trennen",
    days: "Anzahl Tage",
    variantHint: "Ein Produkt wird mit allen Varianten exportiert, sobald eine davon passt.",
    active: (count) => `${count} Filter`,
    incomplete: "Ein Filter ist unvollständig",
    noMatch: "Kein Produkt passt zu den Filtern",
    conditions: {
      is: "ist",
      isNot: "ist nicht",
      contains: "enthält",
      containsNot: "enthält nicht",
      startsWith: "beginnt mit",
      atLeast: "mindestens",
      atMost: "höchstens",
      since: "ab",
      until: "bis",
      lastDays: "in den letzten … Tagen",
      yes: "ja",
      no: "nein",
      empty: "ist leer",
      filled: "ist ausgefüllt",
    },
    statuses: {
      active: "Aktiv",
      draft: "Entwurf",
      archived: "Archiviert",
      unlisted: "Nicht gelistet",
    },
  },
  import: {
    title: "Produkte importieren",
    drop: "Excel- oder CSV-Datei hier ablegen",
    choose: "oder Datei auswählen",
    back: "Zurück",
    start: "Importieren",
    noWriteAccess: "Sheetport darf diesen Shop bisher nur lesen",
    importing: (done, total) => `Produkt ${done} von ${total} wird importiert …`,
    remaining: (minutes) =>
      minutes < 1
        ? "noch weniger als 1 Minute"
        : `noch etwa ${minutes} ${minutes === 1 ? "Minute" : "Minuten"}`,
    checking: "Ergebnis wird in Shopify geprüft …",
    confirm: (count) =>
      count === 1
        ? "Wirklich 1 Produkt ändern?"
        : `Wirklich ${count.toLocaleString("de")} Produkte ändern?`,
    confirmText:
      "Die Werte aus der Datei werden in deinen Shop geschrieben. Das lässt sich nicht rückgängig machen.",
    cancel: "Abbrechen",
    deletes: ({ products, replaced, variants, images }) =>
      [
        products && `${products.toLocaleString("de")} ${products === 1 ? "Produkt" : "Produkte"}`,
        replaced &&
          `${replaced.toLocaleString("de")} ${replaced === 1 ? "Produkt" : "Produkte"} (danach neu angelegt aus der Datei)`,
        variants && `${variants.toLocaleString("de")} ${variants === 1 ? "Variante" : "Varianten"}`,
        images && `${images.toLocaleString("de")} ${images === 1 ? "Bild" : "Bilder"}`,
      ].filter((part) => typeof part === "string"),
    deletesTitle: "Das wird endgültig gelöscht:",
    deletesCheck: "Ja, endgültig löschen",
    startDeleting: "Importieren und löschen",
    willDelete: "Dieses Produkt wird endgültig gelöscht.",
    deleted: "Gelöscht",
    stillThere: "Das Produkt gibt es noch",
    stop: "Anhalten",
    done: "Importiert",
    failedShort: "Fehlgeschlagen",
    notProcessed: "Nicht bearbeitet",
    resultFile: "Ergebnisdatei herunterladen",
    result: (done, failed, skipped) =>
      [
        `${done.toLocaleString("de")} importiert`,
        failed && `${failed.toLocaleString("de")} fehlgeschlagen`,
        skipped && `${skipped.toLocaleString("de")} nicht bearbeitet`,
      ]
        .filter(Boolean)
        .join(" · "),
    differs: (labels) => `Shopify hat etwas anderes gespeichert: ${labels}`,
    partlySaved: "Ein Teil der Änderungen an diesem Produkt kann schon gespeichert sein",
    checkFailed: "Das Ergebnis konnte nicht geprüft werden",
    showAll: (count) => `Alle ${count} anzeigen`,
    imageFailed: "Shopify konnte ein Bild nicht laden",
    imageSlow: "Shopify verarbeitet ein Bild noch, die Variante hat noch kein Bild",
    unexpectedVariant: "Shopify hat eine unerwartete Variante angelegt",
    pending: (products) =>
      products === 1
        ? "1 Produkt wird geändert"
        : `${products.toLocaleString("de")} Produkte werden geändert`,
    leftOut: (products) =>
      products === 1 ? "1 wird ausgelassen" : `${products.toLocaleString("de")} werden ausgelassen`,
    reading: "Datei wird gelesen …",
    loadingShop: "Aktueller Stand wird aus Shopify geladen …",
    failed: "Die Datei konnte nicht geprüft werden",
    fileSummary: (rows, products) =>
      `${rows.toLocaleString("de")} Zeilen, ${products.toLocaleString("de")} Produkte`,
    all: "Alle",
    actions: {
      error: "Fehler",
      delete: "Löschen",
      replace: "Ersetzen",
      create: "Neu",
      update: "Ändern",
      unchanged: "Unverändert",
      skip: "Übersprungen",
    },
    withWarnings: "Mit Warnung",
    unknownColumns: "Unbekannte Spalten, werden ignoriert",
    fields: (count) => (count === 1 ? "1 Feld" : `${count} Felder`),
    variants: (count) => (count === 1 ? "1 Variante" : `${count} Varianten`),
    images: (count) => (count === 1 ? "1 Bild" : `${count} Bilder`),
    rows: (rows) => `Zeile ${rows}`,
    row: (number) => `Zeile ${number}`,
    field: "Feld",
    before: "Im Shop",
    after: "Aus der Datei",
    empty: "leer",
    variant: "Variante",
    image: "Bild",
    onlyVariant: "Einzige Variante",
    more: (count) => `${count} weitere anzeigen`,
    nothingHere: "Keine Änderungen",
    unreadable: "Die Datei lässt sich nicht lesen. Bitte speichere sie als .xlsx oder .csv.",
    noProductSheet: "Die Datei hat mehrere Blätter, aber keines heißt „Products“.",
    emptyFile: "Die Datei enthält keine Zeilen.",
    columnWithoutName: (number) => `Spalte ${number} enthält Werte, hat aber keinen Namen.`,
    duplicateColumn: (header) => `Die Spalte „${header}“ kommt doppelt vor.`,
    noIdentityColumn:
      "In der Datei fehlt eine Spalte, an der sich Produkte erkennen lassen: ID, Handle, Title, Variant ID oder Variant SKU.",
    unknownCommand: (header, value, row) =>
      `Zeile ${row}: „${value}“ ist kein gültiger Wert für „${header}“`,
    brokenId: (header, value) =>
      `„${value}“ ist keine gültige ${header}. Vielleicht hat Excel die Zahl gekürzt.`,
    idNotFound: (id) => `Im Shop gibt es kein Produkt mit der ID ${id}`,
    titleNotUnique: (title, count) =>
      `Den Titel „${title}“ gibt es ${count}-mal im Shop. Bitte ergänze ID oder Handle.`,
    skuNotUnique: (sku) => `Die Artikelnummer „${sku}“ gibt es mehrmals`,
    noIdentity: "ID, Handle und Titel fehlen",
    rowsApart: (row) =>
      `Zeile ${row} gehört zu diesem Produkt, steht aber getrennt von den anderen Zeilen`,
    alreadyExists: "Gibt es schon, NEW legt nur neue Produkte an",
    productNotFound: (command) =>
      `Nicht im Shop gefunden, ${command} braucht ein vorhandenes Produkt`,
    titleMissing: "Ein neues Produkt braucht einen Titel",
    replaceWarning:
      "Das Produkt wird gelöscht und neu angelegt. Alles, was nicht in der Datei steht, geht verloren, und die ID ändert sich.",
    invalidValue: (label, value, row) => `Zeile ${row}: „${value}“ ist für „${label}“ nicht gültig`,
    giftCardFixed: "„Gutschein“ lässt sich nur beim Anlegen eines Produkts festlegen",
    handleTaken: (handle, title) => `Der Handle „${handle}“ gehört schon zu „${title}“`,
    smartCollection: (title) =>
      `„${title}“ ist eine automatische Kollektion, dort lassen sich keine Produkte von Hand hinzufügen`,
    collectionNotFound: (name) => `Die Kollektion „${name}“ gibt es nicht, sie wird ausgelassen`,
    ignoredColumns: "Noch nicht importierbar, Änderungen in diesen Spalten werden ignoriert",
    metafieldType: (label) => `Beim Metafeld „${label}“ fehlt der Typ`,
    notAList: (label) => `„${label}“ braucht eine Liste wie ["a", "b"]`,
    referenceNotFound: (name) => `„${name}“ wurde im Shop nicht gefunden`,
    notWhole: (label, value) => `„${value}“ bei „${label}“ ist keine ganze Zahl`,
    weightWithoutUnit: "Zum Gewicht fehlt die Einheit (Variant Weight Unit)",
    incompleteDimensions: "Paketmaße brauchen Länge, Breite, Höhe und Einheit (cm oder in)",
    incompleteUnitPrice:
      "Ein Grundpreis braucht Inhalt und Bezugsmenge, jeweils mit Wert und Einheit",
    stockConflict: (location) => `In der Datei stehen zwei verschiedene Bestände für „${location}“`,
    unknownTracker: (name) => `Bestandsverfolgung „${name}“ geht nicht, nur „shopify“`,
    noImageLink: (source) => `„${source}“ ist kein Link zu einem Bild`,
    lastVariant: "Ein Produkt braucht mindestens eine Variante, es lassen sich nicht alle löschen",
    notTracked: (variant) =>
      `„${variant}“: Diesen Bestand zählt Shopify nicht mit, ergänze die Spalte „Variant Inventory Tracker“ mit „shopify“`,
    shortNamespace: (label) =>
      `Metafeld „${label}“: Der Teil vor dem Punkt braucht mindestens 3 Zeichen`,
    unknownCountry: (code) => `„${code}“ ist kein Ländercode wie DE oder US`,
    titleTooLong: (length) => `Der Titel hat ${length} Zeichen, Shopify erlaubt 255`,
    adjustWithReplace:
      "„Adjust“-Spalten gehen nicht zusammen mit REPLACE, bitte den Bestand selbst eintragen",
    optionWithoutName: (column) => `Der Name von Option ${column} fehlt (Option${column} Name)`,
    optionNames: (names) => `Eine Option hat in der Datei mehrere Namen: ${names}`,
    optionNeedsAll: (name) =>
      `Die Option „${name}“ ist neu, dafür müssen alle Varianten des Produkts in der Datei stehen`,
    optionGone: (name) => `Die Option „${name}“ gibt es nicht mehr`,
    copyLeft: (handle) => `Im Shop liegt noch eine unfertige Kopie: ${handle}`,
    optionIncomplete: (row) => `Zeile ${row}: Name oder Wert einer Option fehlt`,
    imageNotUnique: (name) => `Mehrere Bilder heißen „${name}“`,
    imageNotFound: (name) => `Das Bild „${name}“ gibt es nicht, es kann also nicht gelöscht werden`,
    foreignVariant: (id) => `Die Variante ${id} gehört zu einem anderen Produkt`,
    variantNotFound: (name) => `Die Variante „${name}“ gibt es nicht`,
    variantTwice: (name) => `Die Variante „${name}“ kommt in der Datei mehrmals vor`,
    variantUnclear: (row) =>
      `Zeile ${row}: Es ist nicht klar, welche Variante gemeint ist. Bitte ergänze Varianten-ID, SKU oder Optionen.`,
    optionMissing: (option, row) => `Zeile ${row}: Für die Option „${option}“ fehlt der Wert`,
  },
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
