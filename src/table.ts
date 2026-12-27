import { type Column, type Row, expandOtherMetafields } from "./columns";
import type { Cell } from "./format";
import { type ExportData, type OnProgress, type Part, loadExportData } from "./load";
import type { Shop } from "./shop";

export interface Table {
  headers: string[];
  rows: Cell[][];
  productCount: number;
}

function* productRows(data: ExportData): Generator<Row> {
  let number = 0;
  for (const product of data.products) {
    const media = product.media?.nodes ?? [];
    const variants = data.variantsByProduct.get(product.id) ?? [];
    const count = Math.max(1, media.length, variants.length);
    for (let index = 0; index < count; index++) {
      yield {
        product,
        media: media[index],
        mediaIndex: index,
        variant: variants[index],
        isTopRow: index === 0,
        number: ++number,
        data,
      };
    }
  }
}

export function buildTable(columns: Column[], data: ExportData, shop: Shop): Table {
  const finalColumns = expandOtherMetafields(columns, data, shop);
  return {
    headers: finalColumns.map((column) => column.header),
    rows: Array.from(productRows(data), (row) => finalColumns.map((column) => column.value(row))),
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

export async function exportTable(
  columns: Column[],
  shop: Shop,
  onProgress: OnProgress,
): Promise<Table> {
  const parts = new Set<Part>(columns.flatMap((column) => column.parts));
  return buildTable(columns, await loadFor(parts, shop, onProgress), shop);
}
