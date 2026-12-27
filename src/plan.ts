import { type Cell, numericId } from "./format";
import { t } from "./i18n";
import type { Connection, Metafield, Product, Variant } from "./load";
import type { Change, ItemPreview } from "./preview";
import type { MetafieldDefinition, Shop } from "./shop";
import { METAFIELD_HEADER, isEmpty, metafieldOf } from "./values";

/** Alles, was für ein Produkt geschrieben wird, fertig in der Form der Admin-API. */
export interface ProductPlan {
  productId: string | null;
  input: Record<string, unknown>;
  metafields: MetafieldPlan[];
  newImages: NewImage[];
  altTexts: { id: string; alt: string }[];
  imagePositions: { image: ImageRef; position: number }[];
  variants: VariantPlan[];
  publish: string[];
  unpublish: string[];
  /** Das Produkt wird nur gelöscht. */
  deleteProduct: string | null;
  /** Vorhandenes Produkt, das nach dem Anlegen des neuen gelöscht wird */
  replaces: { id: string; handle: string } | null;
  options: OptionsPlan;
  deleteVariants: string[];
  /** Löscht erst nach dem Anlegen, denn ein Produkt braucht immer mindestens eine Variante. */
  deleteVariantsLast: boolean;
  deleteImages: string[];
}

export interface OptionsPlan {
  rename: { from: string; to: string }[];
  /** Neue Optionen; der Wert gilt zunächst für alle vorhandenen Varianten. */
  create: { name: string; value: string }[];
}

/** Vorhandenes Bild mit ID oder neues Bild mit seinem Link */
export type ImageRef = { id: string } | { source: string };

export interface NewImage {
  originalSource: string;
  mediaContentType: string;
  alt?: string;
}

export interface MetafieldPlan {
  namespace: string;
  key: string;
  type: string;
  /** `null` löscht das Metafeld. */
  value: string | null;
}

export interface StockPlan {
  locationId: string;
  quantity: number;
  /** Bestand aus der Vorschau; hat er sich inzwischen geändert, lehnt Shopify ab. */
  from: number | null;
}

export interface VariantPlan {
  id: string | null;
  inventoryItemId: string | null;
  name: string;
  input: Record<string, unknown>;
  options: { name: string; value: string }[];
  image: ImageRef | null;
  metafields: MetafieldPlan[];
  stock: StockPlan[];
  position: number | null;
}

const PRODUCT_FIELDS: Record<string, string> = {
  Handle: "handle",
  Title: "title",
  "Body HTML": "descriptionHtml",
  Vendor: "vendor",
  Type: "productType",
  "Template Suffix": "templateSuffix",
};
const OTHER_PRODUCT_FIELDS = ["Tags", "Status", "Gift Card", "Category: ID", "Custom Collections"];
const VARIANT_FIELDS =
  /^(Option\d (Name|Value)|Variant (Position|SKU|Barcodes|Image|Price|Compare At Price|Taxable|Inventory Tracker|Inventory Policy|Cost|Requires Shipping|Packed (Length|Width|Height|Dimension Unit)|Weight|Weight Unit|Country of Origin|Province of Origin|HS Code|Unit Price: .+))$/;
export const MAX_TITLE = 255;
const TOTAL_STOCK = /^Variant Inventory (Qty|Adjust)$/;
const LOCATION_STOCK = /^Inventory Available(?: Adjust)?: (.+)$/;
export const PUBLISHED = /^Published: (.+)$/;

/** Ob Sheetport Änderungen in dieser Spalte schreiben kann */
export function isWritable(header: string, shop: Shop): boolean {
  if (TOTAL_STOCK.test(header)) {
    // Eine Gesamtzahl lässt sich nur bei einem einzigen Standort eindeutig zuordnen.
    return shop.locations.length === 1;
  }
  return (
    header in PRODUCT_FIELDS ||
    OTHER_PRODUCT_FIELDS.includes(header) ||
    header.startsWith("Image ") ||
    VARIANT_FIELDS.test(header) ||
    METAFIELD_HEADER.test(header) ||
    LOCATION_STOCK.test(header) ||
    PUBLISHED.test(header)
  );
}

const WEIGHT_UNITS: Record<string, string> = {
  g: "GRAMS",
  kg: "KILOGRAMS",
  oz: "OUNCES",
  lb: "POUNDS",
};
const DIMENSION_UNITS: Record<string, string> = { cm: "CENTIMETERS", in: "INCHES" };
const BARCODE_TYPES = ["UPC", "EAN", "ISBN", "GTIN", "ASIN", "NS_PID"];
const MEDIA_TYPES = ["IMAGE", "VIDEO", "EXTERNAL_VIDEO", "MODEL_3D"];
/** Alte Typnamen, die in älteren Dateien stehen, Shopify aber nicht mehr annimmt */
const OLD_TYPES: Record<string, string> = {
  string: "single_line_text_field",
  integer: "number_integer",
  json_string: "json",
};

const countryNames = new Intl.DisplayNames("en", { type: "region", fallback: "none" });
const isCountry = (code: string) =>
  /^[A-Z]{2}$/.test(code) && code !== "ZZ" && countryNames.of(code) !== undefined;

export const text = (cell: Cell) => String(cell ?? "").trim();
export const isTrue = (cell: Cell) => ["true", "1", "wahr"].includes(text(cell).toLowerCase());

export function metafieldPlan(
  change: Change,
  owner: { metafields?: Connection<Metafield> } | undefined,
  definitions: MetafieldDefinition[],
): MetafieldPlan {
  const { namespace, key, type: headerType } = metafieldOf(change.header)!;
  const isSame = (entry: { namespace: string; key: string }) =>
    entry.namespace === namespace && entry.key === key;
  const type =
    definitions.find(isSame)?.type ??
    owner?.metafields?.nodes.find(isSame)?.type ??
    OLD_TYPES[headerType] ??
    headerType;
  if (!type) throw new Error(t().import.metafieldType(change.label));
  if (namespace.length < 3) throw new Error(t().import.shortNamespace(change.label));
  let value = isEmpty(change.after) ? null : (change.value ?? String(change.after));
  if (value !== null && type === "number_integer") value = String(wholeNumber(change));
  if (value !== null && type === "boolean") value = String(isTrue(value));
  if (value !== null && type.startsWith("list.")) {
    try {
      if (!Array.isArray(JSON.parse(value))) throw new Error();
    } catch {
      throw new Error(t().import.notAList(change.label));
    }
  }
  return { namespace, key, type, value };
}

export function parseBarcodes(list: string): { value: string; type?: string }[] {
  return list
    .split(/(?<!\\);/)
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const [, type = "", rest = ""] = /^(\w+):(.*)$/.exec(entry) ?? [];
      const known = BARCODE_TYPES.includes(type.toUpperCase());
      const value = (known ? rest : entry).trim().replace(/\\(.)/g, "$1");
      return known ? { value, type: type.toUpperCase() } : { value };
    });
}

function wholeNumber(change: Change): number {
  const number = Number(change.after);
  if (!Number.isInteger(number)) {
    throw new Error(t().import.notWhole(change.label, text(change.after)));
  }
  return number;
}

/** Führt mehrere zusammengehörige Felder aus Datei und Shop zusammen. */
function merged(changes: Map<string, Change>, header: string, current: Cell | undefined): Cell {
  const change = changes.get(header);
  return change ? change.after : (current ?? null);
}

function measurement(changes: Map<string, Change>, variant: Variant | undefined) {
  const current = variant?.inventoryItem.measurement;
  const result: Record<string, unknown> = {};
  if (changes.has("Variant Weight") || changes.has("Variant Weight Unit")) {
    const value = merged(changes, "Variant Weight", current?.weight?.value ?? 0);
    const unit = changes.get("Variant Weight Unit");
    const unitName = unit ? WEIGHT_UNITS[text(unit.after).toLowerCase()] : current?.weight?.unit;
    if (!unitName) throw new Error(t().import.weightWithoutUnit);
    result.weight = { value: Number(value), unit: unitName };
  }
  const sides = ["Length", "Width", "Height"] as const;
  const packed = [...sides, "Dimension Unit"].map((name) => `Variant Packed ${name}`);
  if (packed.some((header) => changes.has(header))) {
    const now = current?.packedDimensions;
    const [length, width, height] = sides.map((side) =>
      Number(
        merged(
          changes,
          `Variant Packed ${side}`,
          now?.[side.toLowerCase() as "length" | "width" | "height"],
        ) ?? 0,
      ),
    );
    const unit = changes.get("Variant Packed Dimension Unit");
    const unitName = unit ? DIMENSION_UNITS[text(unit.after).toLowerCase()] : now?.unit;
    if (!length && !width && !height) result.packedDimensions = null;
    else if (!length || !width || !height || !unitName) {
      throw new Error(t().import.incompleteDimensions);
    } else result.packedDimensions = { length, width, height, unit: unitName };
  }
  return Object.keys(result).length ? result : undefined;
}

function unitPrice(changes: Map<string, Change>, variant: Variant | undefined) {
  if (![...changes.keys()].some((header) => header.startsWith("Variant Unit Price: "))) return {};
  const now = variant?.unitPriceMeasurement?.quantityUnit ? variant.unitPriceMeasurement : null;
  const get = (header: string, current: Cell | undefined) =>
    text(merged(changes, `Variant Unit Price: ${header}`, current));
  const quantityValue = get("Total Measure Value", now?.quantityValue);
  const quantityUnit = get("Total Measure Unit", now?.quantityUnit).toUpperCase();
  const referenceValue = get("Base Measure Value", now?.referenceValue);
  const referenceUnit = get("Base Measure Unit", now?.referenceUnit).toUpperCase();
  const filled = [quantityValue, quantityUnit, referenceValue, referenceUnit].filter(Boolean);
  if (!filled.length) return { showUnitPrice: false };
  if (filled.length < 4) throw new Error(t().import.incompleteUnitPrice);
  return {
    showUnitPrice: true,
    unitPriceMeasurement: {
      quantityValue: Number(quantityValue),
      quantityUnit,
      referenceValue: Number(referenceValue),
      referenceUnit,
    },
  };
}

function stock(changes: Change[], shop: Shop): StockPlan[] {
  const plans = new Map<string, StockPlan>();
  for (const change of changes) {
    const name = LOCATION_STOCK.exec(change.header)?.[1];
    const total = TOTAL_STOCK.test(change.header);
    if (!name && !total) continue;
    const location = total
      ? shop.locations[0]!
      : shop.locations.find((entry) => entry.name === name)!;
    const plan = {
      locationId: location.id,
      quantity: wholeNumber(change),
      from: isEmpty(change.before) ? null : Number(change.before),
    };
    const other = plans.get(location.id);
    if (other && other.quantity !== plan.quantity) {
      throw new Error(t().import.stockConflict(location.name));
    }
    plans.set(location.id, plan);
  }
  return [...plans.values()];
}

function variantPlan(item: ItemPreview, shop: Shop): VariantPlan {
  const { variant } = item;
  const changes = new Map(item.changes.map((change) => [change.header, change]));
  const input: Record<string, unknown> = {};
  const inventoryItem: Record<string, unknown> = {};
  const metafields: MetafieldPlan[] = [];
  const options = (item.options ?? []).map((option) => ({ ...option }));
  let position: number | null = null;
  for (const change of item.changes) {
    const { header, after } = change;
    const empty = isEmpty(after);
    const amount = empty ? null : String(Number(after));
    if (METAFIELD_HEADER.test(header))
      metafields.push(metafieldPlan(change, variant, shop.variantMetafields));
    else if (header === "Variant Price") input.price = amount;
    else if (header === "Variant Compare At Price") input.compareAtPrice = amount;
    else if (header === "Variant Taxable") input.taxable = isTrue(after);
    else if (header === "Variant Inventory Policy")
      input.inventoryPolicy = text(after).toUpperCase();
    else if (header === "Variant Barcodes") input.barcodes = parseBarcodes(text(after));
    else if (header === "Variant Position") position = wholeNumber(change);
    else if (header === "Variant SKU") inventoryItem.sku = text(after);
    else if (header === "Variant Cost") inventoryItem.cost = amount;
    else if (header === "Variant Requires Shipping") inventoryItem.requiresShipping = isTrue(after);
    else if (header === "Variant Inventory Tracker") {
      if (!empty && text(after).toLowerCase() !== "shopify") {
        throw new Error(t().import.unknownTracker(text(after)));
      }
      inventoryItem.tracked = !empty;
    } else if (header === "Variant Country of Origin") {
      const country = text(after).toUpperCase();
      if (!empty && !isCountry(country)) throw new Error(t().import.unknownCountry(text(after)));
      inventoryItem.countryCodeOfOrigin = empty ? null : country;
    } else if (header === "Variant Province of Origin") {
      inventoryItem.provinceCodeOfOrigin = empty ? null : text(after).toUpperCase();
    } else if (header === "Variant HS Code") {
      inventoryItem.harmonizedSystemCode = empty ? null : text(after);
    }
  }
  if (!variant) inventoryItem.tracked ??= item.tracked ?? false;
  const size = measurement(changes, variant);
  if (size) inventoryItem.measurement = size;
  Object.assign(input, unitPrice(changes, variant));
  if (Object.keys(inventoryItem).length) input.inventoryItem = inventoryItem;
  const renamed = item.changes.some(({ header }) => /^Option\d Value$/.test(header));
  if (!variant || renamed) {
    const named = options.filter(({ value }) => value && value !== "Default Title");
    if (named.length) {
      input.optionValues = named.map(({ name, value }) => ({ optionName: name, name: value }));
    }
  }
  return {
    id: variant?.id ?? null,
    inventoryItemId: variant?.inventoryItem.id ?? null,
    name: item.name,
    input,
    options,
    image: item.image ?? null,
    metafields,
    stock: stock(item.changes, shop),
    position,
  };
}

export function emptyPlan(productId: string | null): ProductPlan {
  return {
    productId,
    input: {},
    metafields: [],
    newImages: [],
    altTexts: [],
    imagePositions: [],
    variants: [],
    publish: [],
    unpublish: [],
    deleteProduct: null,
    replaces: null,
    options: { rename: [], create: [] },
    deleteVariants: [],
    deleteVariantsLast: false,
    deleteImages: [],
  };
}

/** Übersetzt die Vorschau eines Produkts in Schreibbefehle; wirft, wenn etwas nicht aufgeht. */
export function planProduct(
  product: Product | undefined,
  changes: Change[],
  items: ItemPreview[],
  shop: Shop,
  collectionIds: string[],
): ProductPlan {
  const plan = emptyPlan(product?.id ?? null);
  const seo: Partial<Product["seo"]> = {};
  for (const change of changes) {
    const { header, after } = change;
    const field = PRODUCT_FIELDS[header];
    const channel = PUBLISHED.exec(header)?.[1];
    if (header === "Title" && text(after).length > MAX_TITLE) {
      throw new Error(t().import.titleTooLong(text(after).length));
    }
    if (field) plan.input[field] = isEmpty(after) ? "" : String(after);
    else if (header === "Tags") plan.input.tags = change.list ?? [];
    else if (header === "Status") plan.input.status = text(after).toUpperCase();
    else if (header === "Gift Card") plan.input.giftCard = isTrue(after);
    else if (header === "Category: ID") {
      plan.input.category = isEmpty(after)
        ? null
        : `gid://shopify/TaxonomyCategory/${numericId(text(after))}`;
    } else if (header.startsWith("Metafield: title_tag")) seo.title = text(after);
    else if (header.startsWith("Metafield: description_tag")) seo.description = text(after);
    else if (METAFIELD_HEADER.test(header)) {
      plan.metafields.push(metafieldPlan(change, product, shop.productMetafields));
    } else if (channel) {
      const { id } = shop.channels.find(({ name }) => name === channel)!;
      if (isTrue(after)) plan.publish.push(id);
      // Ein neues Produkt ist noch nirgends veröffentlicht.
      else if (product) plan.unpublish.push(id);
    }
  }
  // Ein weggelassener Teil gilt bei Shopify als leer, darum geht immer beides mit.
  if (Object.keys(seo).length) plan.input.seo = { ...product?.seo, ...seo };
  if (collectionIds.length) plan.input.collectionsToJoin = collectionIds;
  if (product && "handle" in plan.input) plan.input.redirectNewHandle = true;

  for (const item of items) {
    if (item.action === "delete") {
      if (item.variant) plan.deleteVariants.push(item.variant.id);
      if (item.media) plan.deleteImages.push(item.media.id);
      continue;
    }
    if (item.kind === "variant") {
      const variant = variantPlan(item, shop);
      plan.variants.push(variant);
      if (variant.image && "source" in variant.image) addImage(plan, variant.image.source);
      continue;
    }
    const alt = item.changes.find(({ header }) => header === "Image Alt Text");
    const position = item.changes.find(({ header }) => header === "Image Position");
    if (item.media) {
      if (alt) plan.altTexts.push({ id: item.media.id, alt: text(alt.after) });
    } else addImage(plan, item.source!, item.mediaType, alt && text(alt.after));
    const image: ImageRef = item.media ? { id: item.media.id } : { source: item.source! };
    if (position) plan.imagePositions.push({ image, position: wholeNumber(position) });
  }
  plan.imagePositions.sort((a, b) => a.position - b.position);
  return plan;
}

function addImage(plan: ProductPlan, source: string, type = "", alt?: string): void {
  if (!/^https?:\/\//i.test(source)) throw new Error(t().import.noImageLink(source));
  const known = plan.newImages.find((image) => image.originalSource === source);
  if (known) {
    if (alt) known.alt = alt;
    return;
  }
  const mediaContentType = MEDIA_TYPES.includes(type.toUpperCase()) ? type.toUpperCase() : "IMAGE";
  plan.newImages.push({ originalSource: source, mediaContentType, ...(alt && { alt }) });
}
