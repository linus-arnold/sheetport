import {
  type CollectionColumn,
  collectionColumnFor,
  collectionGroups,
  collectionRows,
  expandCollectionMetafields,
  ownRows,
} from "./collection-columns";
import {
  type CollectionData,
  type CollectionPart,
  loadCollectionData,
  loadProductRefs,
  loadVariantRefs,
} from "./collection-data";
import type { CollectionPlan } from "./collection-plan";
import {
  type CollectionContext,
  buildCollectionPreview,
  namesVariants,
  neededCollectionParts,
} from "./collection-preview";
import { writeCollection } from "./collection-write";
import { type ColumnGroup, type ColumnInfo, columnFor, columnGroups } from "./columns";
import { type Filter, matchesCells } from "./filter";
import type { AreaKey } from "./i18n";
import type { OnProgress } from "./load";
import type { ProductPlan } from "./plan";
import { type Preview, buildPreview, neededParts } from "./preview";
import type { ImportTable } from "./read-file";
import { type Shop, loadCollections, standardHeader } from "./shop";
import { type Table, exportTable, loadFor, partsFor } from "./table";
import { writePlan } from "./write";

export type Plan = ProductPlan | CollectionPlan;

/** Eine Datei samt dem Stand des Shops, mit dem sie verglichen wird */
export interface OpenedImport {
  preview: () => Preview<Plan>;
  /** Lädt den Shop neu und zeigt, was die Datei jetzt noch ändern würde. */
  verify: () => Promise<Preview<Plan>>;
}

/** Was Export und Import über Produkte oder Kollektionen wissen müssen */
export interface Area {
  key: AreaKey;
  /** Name des Tabellenblatts */
  sheet: string;
  groups: (shop: Shop) => ColumnGroup<ColumnInfo>[];
  columnFor: (header: string, shop: Shop) => ColumnInfo | undefined;
  /** Wie viel ein Export lädt, für die Fortschrittsanzeige */
  exportSize: (headers: string[], filters: Filter[], shop: Shop) => number;
  export: (
    headers: string[],
    filters: Filter[],
    shop: Shop,
    onProgress: OnProgress,
  ) => Promise<Table>;
  importSize: (table: ImportTable, shop: Shop) => number;
  open: (table: ImportTable, shop: Shop, onProgress: OnProgress) => Promise<OpenedImport>;
}

const chosen = <C extends ColumnInfo>(groups: ColumnGroup<C>[], headers: string[]): C[] =>
  groups.flatMap(({ columns }) => columns).filter(({ header }) => headers.includes(header));

/** Übersetzte Kanalnamen gelten auch, außer die Datei hat die Spalte schon unter beiden Namen. */
export function withStandardHeaders(table: ImportTable, shop: Shop): ImportTable {
  const headers = table.headers.map((header) => {
    const standard = standardHeader(header, shop);
    return table.headers.includes(standard) ? header : standard;
  });
  return { ...table, headers };
}

const products: Area = {
  key: "products",
  sheet: "Products",
  groups: columnGroups,
  columnFor,
  exportSize: (headers, filters, shop) =>
    shop.productCount +
    (partsFor(chosen(columnGroups(shop), headers), filters, shop).has("variants")
      ? shop.variantCount
      : 0),
  export: (headers, filters, shop, onProgress) =>
    exportTable(chosen(columnGroups(shop), headers), filters, shop, onProgress),
  importSize: (table, shop) =>
    shop.productCount + (neededParts(table, shop).has("variants") ? shop.variantCount : 0),
  open: async (table, shop, onProgress) => {
    const parts = neededParts(table, shop);
    const [data, collections] = await Promise.all([
      loadFor(parts, shop, onProgress),
      parts.has("collections") ? loadCollections() : [],
    ]);
    return {
      preview: () => buildPreview(table, data, shop, collections),
      verify: async () =>
        buildPreview(table, await loadFor(parts, shop, () => {}), shop, collections, true),
    };
  },
};

const partsOf = (columns: CollectionColumn[], filters: Filter[], shop: Shop) =>
  new Set<CollectionPart>(
    [...columns, ...filters.map(({ header }) => collectionColumnFor(header, shop)!)].flatMap(
      ({ parts }) => parts,
    ),
  );

export function filterCollections(
  data: CollectionData,
  filters: Filter[],
  shop: Shop,
): CollectionData {
  const collections = data.collections.filter((collection) => {
    const rows = collectionRows(collection, data);
    return filters.every((filter) => {
      const column = collectionColumnFor(filter.header, shop)!;
      const cells = ownRows(column, rows).map((row) => column.value(row));
      return matchesCells(filter, cells.length ? cells : [null]);
    });
  });
  return { ...data, collections };
}

export function buildCollectionTable(
  columns: CollectionColumn[],
  data: CollectionData,
  shop: Shop,
): Table {
  const finalColumns = expandCollectionMetafields(columns, data, shop);
  let count = 0;
  const rows = data.collections.flatMap((collection) => {
    const own = collectionRows(collection, data, count);
    count += own.length;
    return own;
  });
  return {
    headers: finalColumns.map(({ header }) => header),
    rows: rows.map((row) => finalColumns.map((column) => column.value(row))),
    productCount: data.collections.length,
  };
}

async function loadContext(
  table: ImportTable,
  shop: Shop,
  onProgress: OnProgress,
): Promise<CollectionContext> {
  const parts = neededCollectionParts(table, shop);
  const namesProducts =
    parts.has("sources") || table.headers.some((header) => /product_reference\]$/.test(header));
  const [data, productRefs, variants] = await Promise.all([
    loadCollectionData(parts, shop, onProgress),
    namesProducts || parts.has("metafields") ? loadProductRefs() : [],
    namesVariants(table) ? loadVariantRefs() : [],
  ]);
  return { data, products: productRefs, variants };
}

const collections: Area = {
  key: "collections",
  sheet: "Collections",
  groups: collectionGroups,
  columnFor: collectionColumnFor,
  exportSize: (_headers, _filters, shop) => shop.collectionCount,
  export: async (headers, filters, shop, onProgress) => {
    const columns = chosen(collectionGroups(shop), headers);
    const data = await loadCollectionData(partsOf(columns, filters, shop), shop, onProgress);
    return buildCollectionTable(columns, filterCollections(data, filters, shop), shop);
  },
  importSize: (_table, shop) => shop.collectionCount,
  open: async (table, shop, onProgress) => {
    const context = await loadContext(table, shop, onProgress);
    return {
      preview: () => buildCollectionPreview(table, context, shop),
      verify: async () =>
        buildCollectionPreview(table, await loadContext(table, shop, () => {}), shop, true),
    };
  },
};

export const AREAS: Record<AreaKey, Area> = { products, collections };

/** Schreibt einen Eintrag und nennt die IDs neuer Bilder, die Shopify noch verarbeitet. */
export const writeEntry = (plan: Plan): Promise<string[]> =>
  "collectionId" in plan ? writeCollection(plan) : writePlan(plan);
