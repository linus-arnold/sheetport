import { type GroupKey, columnName, currentLanguage, t } from "./i18n";
import { type Cell, amount, dateFormatter, numericId } from "./format";
import type {
  ExportData,
  InventoryLevel,
  Media,
  Metafield,
  Part,
  Product,
  PublicationEntry,
  Variant,
} from "./load";
import type { MetafieldDefinition, Shop } from "./shop";
import { STOCKED, metafieldOf } from "./values";

/** Eine Tabellenzeile: n-tes Bild und n-te Variante eines Produkts teilen sich die Zeile. */
export interface Row {
  product: Product;
  media: Media | undefined;
  mediaIndex: number;
  variant: Variant | undefined;
  isTopRow: boolean;
  number: number;
  data: ExportData;
  /** Der Import vergleicht mit der gespeicherten Zahl, auch wenn der Bestand nicht zählt. */
  forImport?: true;
}

/** Was Auswahl und Filter von einer Spalte wissen müssen, egal aus welchem Bereich */
export interface ColumnInfo {
  header: string;
  /** Name in der Auswahl in der gewählten Sprache */
  label: string;
  parts: readonly string[];
}

export interface Column extends ColumnInfo {
  parts: Part[];
  value: (row: Row) => Cell;
}

export interface ColumnGroup<C extends ColumnInfo = Column> {
  key: GroupKey;
  columns: C[];
}

/** Ohne ID und Handle lässt sich eine Datei später nicht sicher zuordnen. */
export const REQUIRED_HEADERS: ReadonlySet<string> = new Set(["ID", "Handle"]);

/** Platzhalter für alle Metafelder, die im Shop keine Definition haben. */
export const OTHER_METAFIELDS = "Metafield: *";
export const OTHER_VARIANT_METAFIELDS = "Variant Metafield: *";

const STATUS: Record<string, string> = {
  ACTIVE: "Active",
  ARCHIVED: "Archived",
  DRAFT: "Draft",
  UNLISTED: "Unlisted",
};

const WEIGHT_UNIT: Record<string, string> = {
  GRAMS: "g",
  KILOGRAMS: "kg",
  OUNCES: "oz",
  POUNDS: "lb",
};

const DIMENSION_UNIT: Record<string, string> = { CENTIMETERS: "cm", INCHES: "in" };

const productColumn = (
  header: string,
  value: (product: Product, row: Row) => Cell,
  ...parts: Part[]
): Column => ({
  header,
  label: columnName(header),
  parts,
  value: (row) => value(row.product, row),
});

const mediaColumn = (header: string, value: (media: Media, row: Row) => Cell): Column => ({
  header,
  label: columnName(header),
  parts: ["media"],
  value: (row) => (row.media ? value(row.media, row) : null),
});

const variantColumn = (
  header: string,
  value: (variant: Variant, row: Row) => Cell,
  ...parts: Part[]
): Column => ({
  header,
  label: columnName(header),
  parts: ["variants", ...parts],
  value: (row) => (row.variant ? value(row.variant, row) : null),
});

function mediaUrl(media: Media | undefined): string | null {
  return media?.image?.url ?? media?.originalSource?.url ?? media?.originUrl ?? null;
}

const escapeBarcode = (value: string) => value.replace(/[\\;:]/g, "\\$&");

const barcodes = (variant: Variant) =>
  (variant.barcodes?.nodes ?? [])
    .map(({ type, value }) => (type ? `${type.toLowerCase()}:` : "") + escapeBarcode(value))
    .join("; ") || null;

/** Shopify liefert den Dienstleister nur noch über den Standort, der die Variante führt. */
const fulfillmentService = (variant: Variant) =>
  variant.inventoryItem.inventoryLevels?.nodes.find((level) => level.location.fulfillmentService)
    ?.location.fulfillmentService?.handle ?? "manual";

/** Shopify übersetzt Kategorien; „ohne Kategorie“ steht wie bei Matrixify auf Englisch in der Datei. */
const categoryText = (category: Product["category"], field: "name" | "fullName") =>
  category && (numericId(category.id) === "na" ? "Uncategorized" : category[field]);

const collectionHandles = (product: Product, { data }: Row, smart?: boolean) =>
  (product.collections?.nodes ?? [])
    .filter(({ handle }) => smart === undefined || data.smartCollections.has(handle) === smart)
    .map(({ handle }) => handle)
    .join(", ") || null;

const packedSize = (variant: Variant, side: "length" | "width" | "height") =>
  // Shopify meldet nicht gesetzte Maße als 0.
  variant.inventoryItem.measurement.packedDimensions[side] || null;

const unit = (value: string | null | undefined) => value?.toLowerCase() ?? null;

/** Ohne Grundpreis meldet Shopify die Mengen als 0. */
const unitMeasure = ({ unitPriceMeasurement }: Variant) =>
  unitPriceMeasurement?.quantityUnit ? unitPriceMeasurement : null;

function channelColumns(shop: Shop): Column[] {
  const date = dateFormatter(shop.timeZone);
  return shop.channels.flatMap(({ id, name }, index) => [
    productColumn(`Published: ${name}`, (product) => product[`p${index}`] ?? null, "channels"),
    productColumn(
      `Published At: ${name}`,
      (product) => date(publishDate(product.resourcePublicationsV2?.nodes, id)),
      "channelDates",
    ),
  ]);
}

function variantChannelColumns(shop: Shop): Column[] {
  const date = dateFormatter(shop.timeZone);
  return shop.channels.flatMap(({ id, name }, index) => [
    variantColumn(
      `Variant Published: ${name}`,
      (variant) => variant[`p${index}`] ?? null,
      "variantChannels",
    ),
    variantColumn(
      `Variant Published At: ${name}`,
      (variant) => date(publishDate(variant.resourcePublicationsV2?.nodes, id)),
      "variantChannelDates",
    ),
  ]);
}

export const publishDate = (entries: PublicationEntry[] | undefined, channelId: string) =>
  entries?.find((entry) => entry.publication.id === channelId)?.publishDate ?? null;

/** Bestandsarten; ohne `adjustable` kennt die Tabelle keine Korrekturspalte. */
const QUANTITIES = [
  { header: "Available", name: "available", adjustable: true },
  { header: "On Hand", name: "on_hand", adjustable: true },
  { header: "Committed", name: "committed", adjustable: false },
  { header: "Reserved", name: "reserved", adjustable: false },
  { header: "Damaged", name: "damaged", adjustable: true },
  { header: "Safety Stock", name: "safety_stock", adjustable: true },
  { header: "Quality Control", name: "quality_control", adjustable: true },
  { header: "Incoming", name: "incoming", adjustable: false },
];

const quantity = (levels: InventoryLevel[], locationId: string, name: string) =>
  levels
    .find((level) => level.location.id === locationId)
    ?.quantities.find((entry) => entry.name === name)?.quantity ?? null;

/**
 * Ohne Bestandsverfolgung sagen die gespeicherten Zahlen nichts aus. In der Datei steht dann nur,
 * an welchen Standorten es die Variante gibt.
 */
function stockCell(variant: Variant, row: Row, locationId: string, name: string): Cell {
  const count = quantity(variant.inventoryItem.inventoryLevels?.nodes ?? [], locationId, name);
  if (variant.inventoryItem.tracked) return count;
  if (name !== "available") return null;
  return row.forImport || count === null ? count : STOCKED;
}

const inventoryColumns = (shop: Shop): Column[] =>
  shop.locations.flatMap((location) =>
    QUANTITIES.flatMap(({ header, name, adjustable }) => [
      variantColumn(
        `Inventory ${header}: ${location.name}`,
        (variant, row) => stockCell(variant, row, location.id, name),
        "levels",
      ),
      // Korrekturspalten füllt man erst für den Import aus.
      ...(adjustable
        ? [variantColumn(`Inventory ${header} Adjust: ${location.name}`, () => null)]
        : []),
    ]),
  );

const catalogColumns = (shop: Shop): Column[] =>
  shop.catalogs.flatMap((catalog, index) => {
    const price = (variant: Variant, row: Row) =>
      catalog.priceListId ? row.data.prices.get(catalog.priceListId)?.get(variant.id) : undefined;
    return [
      productColumn(
        `Included / ${catalog.name}`,
        (product, row) => (row.isTopRow ? (product[`c${index}`] ?? null) : null),
        "catalogs",
      ),
      variantColumn(
        `Price / ${catalog.name}`,
        (variant, row) => amount(price(variant, row)?.price),
        "prices",
      ),
      variantColumn(
        `Compare At Price / ${catalog.name}`,
        (variant, row) => amount(price(variant, row)?.compareAtPrice),
        "prices",
      ),
    ];
  });

export const metafieldId = ({ namespace, key }: { namespace: string; key: string }) =>
  `${namespace}\n${key}`;

const escapeDots = (value: string) => value.replaceAll(".", "\\.");

export function metafieldHeader(prefix: string, field: Omit<Metafield, "value">): string {
  const namespace = field.namespace === "global" ? "" : `${escapeDots(field.namespace)}.`;
  return `${prefix}Metafield: ${namespace}${escapeDots(field.key)} [${field.type}]`;
}

/** Verweise stehen als Handle oder Dateiname in der Tabelle, nicht als Shopify-ID. */
export function metafieldValue({ type, value }: Metafield, references: Map<string, string>): Cell {
  const name = (id: string) => references.get(id) ?? id;
  if (type.startsWith("list.") && type.endsWith("_reference")) {
    return (JSON.parse(value) as string[]).map(name).join(", ");
  }
  return type.endsWith("_reference") ? name(value) : value;
}

const metafieldsOf = (row: Row, ofVariant: boolean) =>
  (ofVariant ? row.variant : row.product)?.metafields?.nodes ?? [];

const metafieldParts = (ofVariant: boolean): Part[] =>
  ofVariant ? ["variants", "variantMetafields"] : ["metafields"];

function metafieldColumn(
  field: Omit<Metafield, "value">,
  ofVariant: boolean,
  label?: string,
): Column {
  const header = metafieldHeader(ofVariant ? "Variant " : "", field);
  const id = metafieldId(field);
  return {
    header,
    label: label ? `${label} (${field.namespace}.${field.key})` : header,
    parts: metafieldParts(ofVariant),
    value: (row) => {
      // Angaben zum Produkt stehen wie die Beschreibung nur in seiner ersten Zeile.
      if (!ofVariant && !row.isTopRow) return null;
      const metafield = metafieldsOf(row, ofVariant).find((entry) => metafieldId(entry) === id);
      return metafield ? metafieldValue(metafield, row.data.references) : null;
    },
  };
}

function metafieldColumns(definitions: MetafieldDefinition[], ofVariant: boolean): Column[] {
  return [
    ...definitions.map((definition) => metafieldColumn(definition, ofVariant, definition.name)),
    {
      header: ofVariant ? OTHER_VARIANT_METAFIELDS : OTHER_METAFIELDS,
      label: t().otherMetafields,
      parts: metafieldParts(ofVariant),
      value: () => null,
    },
  ];
}

/** Ersetzt den Platzhalter „weitere Metafelder“ durch die tatsächlich gefundenen Spalten. */
export function expandOtherMetafields(columns: Column[], data: ExportData, shop: Shop): Column[] {
  return columns.flatMap((column) => {
    const ofVariant = column.header === OTHER_VARIANT_METAFIELDS;
    if (!ofVariant && column.header !== OTHER_METAFIELDS) return [column];
    const known = new Set([
      ...(ofVariant ? shop.variantMetafields : shop.productMetafields).map(metafieldId),
      // Haben eigene SEO-Spalten.
      ...(ofVariant ? [] : ["global\ntitle_tag", "global\ndescription_tag"]),
    ]);
    const owners = ofVariant ? [...data.variantsByProduct.values()].flat() : data.products;
    const found = new Map<string, Metafield>();
    for (const owner of owners) {
      for (const metafield of owner.metafields?.nodes ?? []) {
        const id = metafieldId(metafield);
        if (!known.has(id) && !found.has(id)) found.set(id, metafield);
      }
    }
    return [...found.values()].map((metafield) => metafieldColumn(metafield, ofVariant));
  });
}

export function columnGroups(shop: Shop): ColumnGroup[] {
  const date = dateFormatter(shop.timeZone);
  const option = (index: number) => [
    variantColumn(
      `Option${index + 1} Name`,
      (variant) => variant.selectedOptions[index]?.name ?? null,
    ),
    variantColumn(
      `Option${index + 1} Value`,
      (variant) => variant.selectedOptions[index]?.value ?? null,
    ),
  ];

  return [
    {
      key: "basic",
      columns: [
        productColumn("ID", (product) => numericId(product.id)),
        productColumn("Handle", (product) => product.handle),
        productColumn("Command", () => "MERGE"),
        productColumn("Title", (product) => product.title),
        productColumn("Body HTML", (product, row) =>
          row.isTopRow ? product.descriptionHtml : null,
        ),
        productColumn("Vendor", (product) => product.vendor),
        productColumn("Type", (product) => product.productType),
        productColumn("Tags", (product) => product.tags.join(", ")),
        productColumn("Tags Command", () => "REPLACE"),
        productColumn("Created At", (product) => date(product.createdAt)),
        productColumn("Updated At", (product) => date(product.updatedAt)),
        productColumn("Status", (product) => STATUS[product.status] ?? product.status),
        productColumn("Template Suffix", (product) => product.templateSuffix),
        productColumn("Gift Card", (product) => product.isGiftCard),
        productColumn(
          "URL",
          (product) => product.onlineStoreUrl ?? `${shop.url}/products/${product.handle}`,
        ),
        // Shopifys eigene Summe lässt Varianten ohne Bestandsverfolgung weg.
        productColumn(
          "Total Inventory Qty",
          (product, { data }) =>
            (data.variantsByProduct.get(product.id) ?? []).reduce(
              (sum, { inventoryQuantity }) => sum + (inventoryQuantity ?? 0),
              0,
            ),
          "totals",
        ),
        productColumn("Row #", (_, row) => row.number),
        productColumn("Top Row", (_, row) => row.isTopRow || null),
      ],
    },
    {
      key: "channels",
      columns: channelColumns(shop),
    },
    {
      key: "category",
      columns: [
        productColumn("Category: ID", ({ category }) => category && numericId(category.id)),
        productColumn("Category: Name", ({ category }) => categoryText(category, "name")),
        productColumn("Category", ({ category }) => categoryText(category, "fullName")),
      ],
    },
    {
      key: "collections",
      columns: [
        productColumn(
          "Collections",
          (product, row) => collectionHandles(product, row),
          "collections",
        ),
        productColumn(
          "Custom Collections",
          (product, row) => collectionHandles(product, row, false),
          "collections",
        ),
        productColumn(
          "Smart Collections",
          (product, row) => collectionHandles(product, row, true),
          "collections",
        ),
      ],
    },
    {
      key: "media",
      columns: [
        mediaColumn("Image Type", (media) => media.mediaContentType),
        mediaColumn("Image Src", mediaUrl),
        mediaColumn("Image Command", () => "MERGE"),
        mediaColumn("Image Position", (_, row) => row.mediaIndex + 1),
        mediaColumn(
          "Image Width",
          (media) => media.image?.width ?? media.originalSource?.width ?? null,
        ),
        mediaColumn(
          "Image Height",
          (media) => media.image?.height ?? media.originalSource?.height ?? null,
        ),
        mediaColumn("Image Alt Text", (media) => media.alt),
      ],
    },
    {
      key: "variants",
      columns: [
        variantColumn("Variant Inventory Item ID", ({ inventoryItem }) =>
          numericId(inventoryItem.id),
        ),
        variantColumn("Variant ID", (variant) => numericId(variant.id)),
        variantColumn("Variant Command", () => "MERGE"),
        ...option(0),
        ...option(1),
        ...option(2),
        variantColumn("Variant Position", (variant) => variant.position),
        variantColumn("Variant SKU", (variant) => variant.sku),
        variantColumn("Variant Barcodes", barcodes, "barcodes"),
        variantColumn("Variant Barcodes Command", () => "REPLACE"),
        variantColumn(
          "Variant Image",
          (variant) => mediaUrl(variant.media?.nodes[0]),
          "variantImage",
        ),
        variantColumn("Variant Price", (variant) => amount(variant.price)),
        variantColumn("Variant Compare At Price", (variant) => amount(variant.compareAtPrice)),
        variantColumn("Variant Taxable", (variant) => variant.taxable),
        variantColumn("Variant Inventory Tracker", ({ inventoryItem }) =>
          inventoryItem.tracked ? "shopify" : null,
        ),
        variantColumn("Variant Inventory Policy", (variant) =>
          variant.inventoryPolicy.toLowerCase(),
        ),
        variantColumn(
          "Variant Fulfillment Service",
          fulfillmentService,
          // Ohne Dienstleister im Shop ist die Antwort immer „manual“.
          ...(shop.locations.some((location) => location.isFulfillmentService)
            ? (["levels"] as const)
            : []),
        ),
        variantColumn("Variant Inventory Qty", (variant, row) =>
          variant.inventoryItem.tracked || row.forImport ? variant.inventoryQuantity : null,
        ),
        variantColumn("Variant Inventory Adjust", () => null),
      ],
    },
    {
      key: "variantChannels",
      columns: variantChannelColumns(shop),
    },
    {
      key: "cost",
      columns: [
        variantColumn("Variant Cost", ({ inventoryItem }) =>
          amount(inventoryItem.unitCost?.amount),
        ),
      ],
    },
    {
      key: "shipping",
      columns: [
        variantColumn(
          "Variant Requires Shipping",
          ({ inventoryItem }) => inventoryItem.requiresShipping,
        ),
        variantColumn("Variant Packed Length", (variant) => packedSize(variant, "length")),
        variantColumn("Variant Packed Width", (variant) => packedSize(variant, "width")),
        variantColumn("Variant Packed Height", (variant) => packedSize(variant, "height")),
        variantColumn("Variant Packed Dimension Unit", (variant) =>
          packedSize(variant, "length")
            ? (DIMENSION_UNIT[variant.inventoryItem.measurement.packedDimensions.unit] ?? null)
            : null,
        ),
        variantColumn(
          "Variant Weight",
          ({ inventoryItem }) => inventoryItem.measurement.weight?.value ?? null,
        ),
        variantColumn(
          "Variant Weight Unit",
          ({ inventoryItem }) => WEIGHT_UNIT[inventoryItem.measurement.weight?.unit ?? ""] ?? null,
        ),
      ],
    },
    {
      key: "customs",
      columns: [
        variantColumn(
          "Variant Country of Origin",
          ({ inventoryItem }) => inventoryItem.countryCodeOfOrigin,
        ),
        variantColumn(
          "Variant Province of Origin",
          ({ inventoryItem }) => inventoryItem.provinceCodeOfOrigin,
        ),
        variantColumn("Variant HS Code", ({ inventoryItem }) => inventoryItem.harmonizedSystemCode),
        variantColumn(
          "Variant HS Codes By Country",
          ({ inventoryItem }) =>
            (inventoryItem.countryHarmonizedSystemCodes?.nodes ?? [])
              .map((code) => `${code.countryCode}:${code.harmonizedSystemCode}`)
              .join("; ") || null,
          "countryCodes",
        ),
      ],
    },
    {
      key: "unitPrice",
      columns: [
        variantColumn("Variant Unit Price", (variant) => amount(variant.unitPrice?.amount)),
        variantColumn(
          "Variant Unit Price: Total Measure Value",
          (variant) => unitMeasure(variant)?.quantityValue ?? null,
        ),
        variantColumn("Variant Unit Price: Total Measure Unit", (variant) =>
          unit(unitMeasure(variant)?.quantityUnit),
        ),
        variantColumn(
          "Variant Unit Price: Base Measure Value",
          (variant) => unitMeasure(variant)?.referenceValue ?? null,
        ),
        variantColumn("Variant Unit Price: Base Measure Unit", (variant) =>
          unit(unitMeasure(variant)?.referenceUnit),
        ),
      ],
    },
    { key: "levels", columns: inventoryColumns(shop) },
    { key: "catalogs", columns: catalogColumns(shop) },
    {
      key: "seo",
      columns: [
        {
          ...productColumn("Metafield: title_tag [string]", (product, row) =>
            row.isTopRow ? product.seo.title : null,
          ),
          label: columnName("SEO Title"),
        },
        {
          ...productColumn("Metafield: description_tag [string]", (product, row) =>
            row.isTopRow ? product.seo.description : null,
          ),
          label: columnName("SEO Description"),
        },
      ],
    },
    { key: "metafields", columns: metafieldColumns(shop.productMetafields, false) },
    { key: "variantMetafields", columns: metafieldColumns(shop.variantMetafields, true) },
  ];
}

const columnsByShop = new WeakMap<Shop, { language: string; columns: Map<string, Column> }>();

/** Spalte zu einer Überschrift aus einer Datei; auch für Metafelder ohne Definition. */
export function columnFor(header: string, shop: Shop): Column | undefined {
  let known = columnsByShop.get(shop);
  if (known?.language !== currentLanguage()) {
    const columns = columnGroups(shop).flatMap((group) => group.columns);
    known = {
      language: currentLanguage(),
      columns: new Map(columns.map((column) => [column.header, column])),
    };
    columnsByShop.set(shop, known);
  }
  const column = known!.columns.get(header);
  if (column) return column;

  const field = metafieldOf(header);
  if (!field || field.key === "*") return undefined;
  const definition = (field.ofVariant ? shop.variantMetafields : shop.productMetafields).find(
    (entry) => metafieldId(entry) === metafieldId(field),
  );
  // Der Name in der Datei bleibt, sonst fände sich die Spalte nicht wieder.
  return { ...metafieldColumn(field, field.ofVariant, definition?.name), header };
}
