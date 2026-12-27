import { type Column, type Row, columnFor, expandOtherMetafields } from "./columns";
import type { Sheet } from "./file";
import { type Filter, matches } from "./filter";
import { type ExportData, type OnProgress, type Part, type Product, loadExportData } from "./load";
import type { Shop } from "./shop";

export interface Table extends Sheet {
  productCount: number;
}

/**
 * `before` ist die Zahl der Zeilen, die in der Tabelle schon darüber stehen. Geladen ist oft mehr,
 * als die Spalten zeigen, etwa für Filter; eigene Zeilen bekommt nur, was in `parts` steht.
 */
function productRows(
  product: Product,
  data: ExportData,
  before = 0,
  parts: ReadonlySet<Part> = new Set(["media", "variants"]),
): Row[] {
  const media = (parts.has("media") && product.media?.nodes) || [];
  const variants = (parts.has("variants") && data.variantsByProduct.get(product.id)) || [];
  const count = Math.max(1, media.length, variants.length);
  return Array.from({ length: count }, (_, index) => ({
    product,
    media: media[index],
    mediaIndex: index,
    variant: variants[index],
    isTopRow: index === 0,
    number: before + index + 1,
    data,
  }));
}

export function filterData(data: ExportData, filters: Filter[], shop: Shop): ExportData {
  if (!filters.length) return data;
  const products = data.products.filter((product) => {
    const rows = productRows(product, data);
    return filters.every((filter) => matches(filter, columnFor(filter.header, shop)!, rows));
  });
  const kept = new Set(products.map(({ id }) => id));
  // Sonst bekäme die Datei Spalten für Metafelder, die nur aussortierte Varianten haben.
  const variantsByProduct = new Map([...data.variantsByProduct].filter(([id]) => kept.has(id)));
  return { ...data, products, variantsByProduct };
}

export function buildTable(columns: Column[], data: ExportData, shop: Shop): Table {
  const finalColumns = expandOtherMetafields(columns, data, shop);
  const parts = new Set(columns.flatMap((column) => column.parts));
  const rows: Row[] = [];
  for (const product of data.products) {
    rows.push(...productRows(product, data, rows.length, parts));
  }
  return {
    headers: finalColumns.map((column) => column.header),
    rows: rows.map((row) => finalColumns.map((column) => column.value(row))),
    productCount: data.products.length,
  };
}

export function loadFor(
  parts: ReadonlySet<Part>,
  shop: Shop,
  onProgress: OnProgress,
): Promise<ExportData> {
  return loadExportData(
    {
      parts,
      channelIds: shop.channels.map((channel) => channel.id),
      locationCount: shop.locations.length,
      catalogPublicationIds: shop.catalogs.map((catalog) => catalog.publicationId),
      priceListIds: shop.catalogs.flatMap((catalog) => catalog.priceListId ?? []),
    },
    onProgress,
  );
}

/** Was für einen Export geladen werden muss; Filter brauchen oft mehr als die Spalten. */
export function partsFor(columns: Column[], filters: Filter[], shop: Shop): Set<Part> {
  const all = [...columns, ...filters.map(({ header }) => columnFor(header, shop)!)];
  const parts = new Set(all.flatMap((column) => column.parts));
  if (parts.has("totals")) parts.add("variants");
  return parts;
}

export async function exportTable(
  columns: Column[],
  filters: Filter[],
  shop: Shop,
  onProgress: OnProgress,
): Promise<Table> {
  const data = await loadFor(partsFor(columns, filters, shop), shop, onProgress);
  return buildTable(columns, filterData(data, filters, shop), shop);
}
