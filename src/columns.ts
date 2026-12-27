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

/** Eine Tabellenzeile: n-tes Bild und n-te Variante eines Produkts teilen sich die Zeile. */
export interface Row {
  product: Product;
  media: Media | undefined;
  mediaIndex: number;
  variant: Variant | undefined;
  isTopRow: boolean;
  number: number;
  data: ExportData;
}

export interface Column {
  header: string;
  /** Beschriftung in der Auswahl, wenn sie von der Spaltenüberschrift abweicht */
  label?: string;
  parts: Part[];
  value: (row: Row) => Cell;
}

export interface ColumnGroup {
  title: string;
  columns: Column[];
}

/** Ohne ID und Handle lässt sich eine Datei später keinem Produkt sicher zuordnen. */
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
): Column => ({ header, parts, value: (row) => value(row.product, row) });

const mediaColumn = (header: string, value: (media: Media, row: Row) => Cell): Column => ({
  header,
  parts: ["media"],
  value: (row) => (row.media ? value(row.media, row) : null),
});

const variantColumn = (
  header: string,
  value: (variant: Variant, row: Row) => Cell,
  ...parts: Part[]
): Column => ({
  header,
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

const collectionHandles = (product: Product, smart?: boolean) =>
  (product.collections?.nodes ?? [])
    .filter(({ ruleSet }) => smart === undefined || (ruleSet !== null) === smart)
    .map(({ handle }) => handle)
    .join(", ") || null;

const packedSize = (variant: Variant, side: "length" | "width" | "height") =>
  // Shopify meldet nicht gesetzte Maße als 0.
  variant.inventoryItem.measurement.packedDimensions[side] || null;

const unit = (value: string | null | undefined) => value?.toLowerCase() ?? null;

/** Ohne Grundpreis meldet Shopify die Mengen als 0. */
const unitMeasure = ({ unitPriceMeasurement }: Variant) =>
  unitPriceMeasurement?.quantityUnit ? unitPriceMeasurement : null;

function publicationColumns(
  prefix: string,
  shop: Shop,
  part: Part,
  entries: (row: Row) => PublicationEntry[] | undefined,
): Column[] {
  const date = dateFormatter(shop.timeZone);
  const parts: Part[] = part === "variantChannels" ? ["variants", part] : [part];
  const find = (row: Row, id: string) => entries(row)?.find((e) => e.publication.id === id);
  return [
    ...shop.channels.map(({ id, name }) => ({
      header: `${prefix}Published: ${name}`,
      parts,
      value: (row: Row) => (entries(row) ? (find(row, id)?.isPublished ?? false) : null),
    })),
    ...shop.channels.map(({ id, name }) => ({
      header: `${prefix}Published At: ${name}`,
      parts,
      value: (row: Row) => date(find(row, id)?.publishDate ?? null),
    })),
  ];
}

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

const inventoryColumns = (shop: Shop): Column[] =>
  shop.locations.flatMap((location) =>
    QUANTITIES.flatMap(({ header, name, adjustable }) => [
      variantColumn(
        `Inventory ${header}: ${location.name}`,
        (variant) =>
          quantity(variant.inventoryItem.inventoryLevels?.nodes ?? [], location.id, name),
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

const metafieldId = ({ namespace, key }: { namespace: string; key: string }) =>
  `${namespace}\n${key}`;

const escapeDots = (value: string) => value.replaceAll(".", "\\.");

function metafieldHeader(prefix: string, field: Omit<Metafield, "value">): string {
  const namespace = field.namespace === "global" ? "" : `${escapeDots(field.namespace)}.`;
  return `${prefix}Metafield: ${namespace}${escapeDots(field.key)} [${field.type}]`;
}

/** Verweise stehen als Handle oder Dateiname in der Tabelle, nicht als Shopify-ID. */
function metafieldValue({ type, value }: Metafield, references: Map<string, string>): Cell {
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
    ...(label && { label: `${label} (${field.namespace}.${field.key})` }),
    parts: metafieldParts(ofVariant),
    value: (row) => {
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
      label: "Alle weiteren Metafelder ohne Definition",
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
      title: "Grunddaten",
      columns: [
        productColumn("ID", (product) => numericId(product.id)),
        productColumn("Handle", (product) => product.handle),
        productColumn("Command", () => "MERGE"),
        productColumn("Title", (product) => product.title),
        productColumn("Body HTML", (product, row) => (row.isTopRow ? product.descriptionHtml : null)),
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
        productColumn("Total Inventory Qty", (product) => product.totalInventory),
        { header: "Row #", parts: [], value: (row) => row.number },
        { header: "Top Row", parts: [], value: (row) => row.isTopRow || null },
      ],
    },
    {
      title: "SEO",
      columns: [
        {
          ...productColumn("Metafield: title_tag [string]", (product) => product.seo.title),
          label: "SEO-Titel",
        },
        {
          ...productColumn(
            "Metafield: description_tag [string]",
            (product) => product.seo.description,
          ),
          label: "SEO-Beschreibung",
        },
      ],
    },
    {
      title: "Vertriebskanäle",
      columns: publicationColumns(
        "",
        shop,
        "channels",
        (row) => row.product.resourcePublicationsV2?.nodes,
      ),
    },
    {
      title: "Kategorie",
      columns: [
        productColumn("Category: ID", ({ category }) => category && numericId(category.id)),
        productColumn("Category: Name", ({ category }) => category?.name ?? null),
        productColumn("Category", ({ category }) => category?.fullName ?? null),
      ],
    },
    {
      title: "Kollektionen",
      columns: [
        productColumn("Collections", (product) => collectionHandles(product), "collections"),
        productColumn(
          "Custom Collections",
          (product) => collectionHandles(product, false),
          "collections",
        ),
        productColumn(
          "Smart Collections",
          (product) => collectionHandles(product, true),
          "collections",
        ),
      ],
    },
    {
      title: "Bilder und Medien",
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
      title: "Varianten und Bestand",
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
        variantColumn("Variant Image", (variant) => mediaUrl(variant.media?.nodes[0]), "variantImage"),
        variantColumn("Variant Price", (variant) => amount(variant.price)),
        variantColumn("Variant Compare At Price", (variant) => amount(variant.compareAtPrice)),
        variantColumn("Variant Taxable", (variant) => variant.taxable),
        variantColumn("Variant Inventory Tracker", ({ inventoryItem }) =>
          inventoryItem.tracked ? "shopify" : null,
        ),
        variantColumn("Variant Inventory Policy", (variant) =>
          variant.inventoryPolicy.toLowerCase(),
        ),
        variantColumn("Variant Fulfillment Service", fulfillmentService, "levels"),
        variantColumn("Variant Inventory Qty", (variant) => variant.inventoryQuantity),
        variantColumn("Variant Inventory Adjust", () => null),
      ],
    },
    {
      title: "Vertriebskanäle der Varianten",
      columns: publicationColumns(
        "Variant ",
        shop,
        "variantChannels",
        (row) => row.variant?.resourcePublicationsV2?.nodes,
      ),
    },
    {
      title: "Einkaufspreis",
      columns: [
        variantColumn("Variant Cost", ({ inventoryItem }) => amount(inventoryItem.unitCost?.amount)),
      ],
    },
    {
      title: "Versand",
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
      title: "Zoll",
      columns: [
        variantColumn(
          "Variant Country of Origin",
          ({ inventoryItem }) => inventoryItem.countryCodeOfOrigin,
        ),
        variantColumn(
          "Variant Province of Origin",
          ({ inventoryItem }) => inventoryItem.provinceCodeOfOrigin,
        ),
        variantColumn(
          "Variant HS Code",
          ({ inventoryItem }) => inventoryItem.harmonizedSystemCode,
        ),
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
    { title: "Bestand je Standort", columns: inventoryColumns(shop) },
    { title: "Preise je Katalog", columns: catalogColumns(shop) },
    {
      title: "Grundpreis",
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
    { title: "Metafelder", columns: metafieldColumns(shop.productMetafields, false) },
    { title: "Metafelder der Varianten", columns: metafieldColumns(shop.variantMetafields, true) },
  ];
}
