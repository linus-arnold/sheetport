import type {
  CollectionData,
  CollectionPart,
  CollectionRecord,
  ProductRef,
  Selection,
  Source,
} from "./collection-data";
import {
  type ColumnGroup,
  type ColumnInfo,
  OTHER_METAFIELDS,
  metafieldHeader,
  metafieldId,
  metafieldValue,
  publishDate,
} from "./columns";
import { RELATIONS, type Side, joinList } from "./conditions";
import { type Cell, dateFormatter, numericId } from "./format";
import { columnName, currentLanguage, t } from "./i18n";
import type { Metafield } from "./load";
import type { Shop } from "./shop";
import { metafieldOf } from "./values";

/** Bedingung oder von Hand gewählter Eintrag einer Quelle */
export interface SourceRow {
  source: Source;
  side: Side | null;
  field: string;
  relation: string;
  value: string;
  match: string;
}

/** n-te Bedingung und n-tes sortiertes Produkt einer Kollektion teilen sich die Zeile. */
export interface CollectionRow {
  collection: CollectionRecord;
  source: SourceRow | undefined;
  product: ProductRef | undefined;
  position: number;
  isTopRow: boolean;
  number: number;
  data: CollectionData;
}

export interface CollectionColumn extends ColumnInfo {
  parts: CollectionPart[];
  value: (row: CollectionRow) => Cell;
}

export const MANUAL_SELECTION = "Manual Selection";

export const SORT_ORDERS: Record<string, string> = {
  ALPHA_ASC: "Alphabet",
  ALPHA_DESC: "Alphabet Descending",
  BEST_SELLING: "Best Selling",
  CREATED: "Created",
  CREATED_DESC: "Created Descending",
  MANUAL: "Manual",
  MOST_RELEVANT: "Most Relevant",
  PRICE_ASC: "Price",
  PRICE_DESC: "Price Descending",
};

/** Text für eine von Hand gewählte Zeile: `handle` oder `handle | Variante` */
export function selectionTexts({ product, variantIds }: Selection, data: CollectionData): string[] {
  return (
    variantIds?.map(
      (id) => `${product.handle} | ${data.variants.get(id)?.title ?? numericId(id)}`,
    ) ?? [product.handle]
  );
}

function sourceRows(source: Source, order: ProductRef[], data: CollectionData): SourceRow[] {
  const manual = (side: Side, value: string): SourceRow => ({
    source,
    side,
    field: MANUAL_SELECTION,
    relation: "",
    value: joinList([value]),
    match: "",
  });
  const position = new Map(order.map(({ id }, index) => [id, index]));
  const place = ({ product }: Selection) => position.get(product.id) ?? order.length;
  const rows = (["include", "exclude"] as const).flatMap((side) => [
    ...source[side].conditions.map(({ field, relation, values, match }) => ({
      source,
      side,
      field,
      relation: RELATIONS[relation] ?? "",
      value: joinList(values),
      match: match === "ALL" ? "AND" : match === "ANY" ? "OR" : "",
    })),
    // So stehen in einer Zeile dasselbe Produkt und seine Position.
    ...[...source[side].selections]
      .sort((a, b) => place(a) - place(b))
      .flatMap((selection) => selectionTexts(selection, data).map((text) => manual(side, text))),
  ]);
  rows.push(...source.collections.map(({ handle }) => manual("include", handle)));
  const empty = { source, side: null, field: "", relation: "", value: "", match: "" };
  return rows.length ? rows : [empty];
}

/** `before` ist die Zahl der Zeilen, die in der Tabelle schon darüber stehen. */
export function collectionRows(
  collection: CollectionRecord,
  data: CollectionData,
  before = 0,
): CollectionRow[] {
  const order = data.orders.get(collection.id) ?? [];
  const sources = collection.sources.flatMap((source) => sourceRows(source, order, data));
  return Array.from({ length: Math.max(1, sources.length, order.length) }, (_, index) => ({
    collection,
    source: sources[index],
    product: order[index],
    position: index + 1,
    isTopRow: index === 0,
    number: before + index + 1,
    data,
  }));
}

/** Zeilen, in denen eine Spalte überhaupt etwas enthalten kann */
export function ownRows(column: CollectionColumn, rows: CollectionRow[]): CollectionRow[] {
  if (column.parts.includes("sources")) return rows.filter(({ source }) => source);
  if (column.parts.includes("order")) return rows.filter(({ product }) => product);
  return rows.slice(0, 1);
}

const column = (
  header: string,
  value: (collection: CollectionRecord, row: CollectionRow) => Cell,
  ...parts: CollectionPart[]
): CollectionColumn => ({
  header,
  label: columnName(header),
  parts,
  value: (row) => value(row.collection, row),
});

const sourceColumn = (header: string, value: (row: SourceRow) => Cell): CollectionColumn =>
  column(header, (_, { source }) => (source && value(source)) || null, "sources");

const sortColumn = (
  header: string,
  value: (product: ProductRef, row: CollectionRow) => Cell,
): CollectionColumn =>
  column(header, (_, row) => (row.product ? value(row.product, row) : null), "order");

function sourceType({ source: { app, type } }: SourceRow): string {
  // So kennzeichnet Matrixify Quellen, die einer App gehören.
  return app ? `App ${numericId(app.id)} | ${type}` : type;
}

function metafieldColumn(field: Omit<Metafield, "value">, label?: string): CollectionColumn {
  const id = metafieldId(field);
  const header = metafieldHeader("", field);
  return {
    header,
    label: label ? `${label} (${field.namespace}.${field.key})` : header,
    parts: ["metafields"],
    value: ({ collection, data }) => {
      const metafield = collection.metafields?.nodes.find((entry) => metafieldId(entry) === id);
      return metafield ? metafieldValue(metafield, data.references) : null;
    },
  };
}

export function collectionGroups(shop: Shop): ColumnGroup<CollectionColumn>[] {
  const date = dateFormatter(shop.timeZone);
  return [
    {
      key: "basic",
      columns: [
        column("ID", ({ id }) => numericId(id)),
        column("Handle", ({ handle }) => handle),
        column("Command", () => "MERGE"),
        column("Title", ({ title }) => title),
        column("Body HTML", ({ descriptionHtml }, { isTopRow }) =>
          isTopRow ? descriptionHtml : null,
        ),
        column("Sort Order", ({ sortOrder }) => SORT_ORDERS[sortOrder] ?? sortOrder),
        column("Template Suffix", ({ templateSuffix }) => templateSuffix),
        column("Updated At", ({ updatedAt }) => date(updatedAt)),
        column("Products Count", ({ productsCount }) => productsCount?.count ?? null),
        column("Row #", (_, { number }) => number),
        column("Top Row", (_, { isTopRow }) => isTopRow || null),
      ],
    },
    {
      key: "seo",
      columns: [
        {
          ...column("Metafield: title_tag [string]", ({ seo }) => seo.title),
          label: columnName("SEO Title"),
        },
        {
          ...column("Metafield: description_tag [string]", ({ seo }) => seo.description),
          label: columnName("SEO Description"),
        },
      ],
    },
    {
      key: "channels",
      columns: [
        ...shop.channels.map(({ name }, index) =>
          column(`Published: ${name}`, (collection) => collection[`p${index}`] ?? null, "channels"),
        ),
        ...shop.channels.map(({ id, name }) =>
          column(
            `Published At: ${name}`,
            ({ resourcePublicationsV2 }) => date(publishDate(resourcePublicationsV2?.nodes, id)),
            "channelDates",
          ),
        ),
      ],
    },
    {
      key: "image",
      columns: [
        column("Image Src", ({ image }) => image?.url ?? null),
        column("Image Width", ({ image }) => image?.width ?? null),
        column("Image Height", ({ image }) => image?.height ?? null),
        column("Image Alt Text", ({ image }) => image?.altText ?? null),
      ],
    },
    {
      key: "sources",
      columns: [
        sourceColumn("Source: ID", ({ source }) => numericId(source.id)),
        sourceColumn("Source: Command", () => "MERGE"),
        sourceColumn("Source: Type", sourceType),
        sourceColumn("Source: Title", ({ source }) => source.title),
        sourceColumn("Source: Description", ({ source }) => source.description),
        sourceColumn(
          "Inclusion: Type",
          ({ side }) => side && (side === "exclude" ? "Exclude" : "Include"),
        ),
        sourceColumn("Inclusion: Match", ({ source, side, field }) => {
          const match = side && field !== MANUAL_SELECTION && source[side].match;
          return match && (match === "ANY" ? "any condition" : "all conditions");
        }),
        sourceColumn("Condition: Command", ({ field }) => field && "MERGE"),
        sourceColumn("Condition: Field", ({ field }) => field),
        sourceColumn("Condition: Relation", ({ relation }) => relation),
        sourceColumn("Condition: Value", ({ value }) => value),
        sourceColumn("Condition: Match", ({ match }) => match),
      ],
    },
    {
      key: "sorting",
      columns: [
        sortColumn("Sort: Position", (_, { position }) => position),
        sortColumn("Sort: Product ID", ({ id }) => numericId(id)),
        sortColumn("Sort: Product Handle", ({ handle }) => handle),
      ],
    },
    {
      key: "metafields",
      columns: [
        ...shop.collectionMetafields.map((field) => metafieldColumn(field, field.name)),
        {
          header: OTHER_METAFIELDS,
          label: t().otherMetafields,
          parts: ["metafields"],
          value: () => null,
        },
      ],
    },
  ];
}

/** Ersetzt den Platzhalter „weitere Metafelder“ durch die tatsächlich gefundenen Spalten. */
export function expandCollectionMetafields(
  columns: CollectionColumn[],
  { collections }: CollectionData,
  shop: Shop,
): CollectionColumn[] {
  return columns.flatMap((entry) => {
    if (entry.header !== OTHER_METAFIELDS) return [entry];
    const known = new Set([
      ...shop.collectionMetafields.map(metafieldId),
      // Haben eigene SEO-Spalten.
      "global\ntitle_tag",
      "global\ndescription_tag",
    ]);
    const found = new Map<string, Metafield>();
    for (const metafield of collections.flatMap(({ metafields }) => metafields?.nodes ?? [])) {
      const id = metafieldId(metafield);
      if (!known.has(id) && !found.has(id)) found.set(id, metafield);
    }
    return [...found.values()].map((metafield) => metafieldColumn(metafield));
  });
}

const columnsByShop = new WeakMap<
  Shop,
  { language: string; columns: Map<string, CollectionColumn> }
>();

/** Spalte zu einer Überschrift aus einer Datei; auch für Metafelder ohne Definition. */
export function collectionColumnFor(header: string, shop: Shop): CollectionColumn | undefined {
  let known = columnsByShop.get(shop);
  if (known?.language !== currentLanguage()) {
    const columns = collectionGroups(shop).flatMap((group) => group.columns);
    known = {
      language: currentLanguage(),
      columns: new Map(columns.map((entry) => [entry.header, entry])),
    };
    columnsByShop.set(shop, known);
  }
  const columns = known!.columns;
  const metafield = metafieldOf(header);
  if (columns.has(header) || !metafield || metafield.ofVariant || metafield.key === "*") {
    return columns.get(header);
  }
  // Bei Matrixify fehlt manchmal der Typ in der Überschrift.
  if (metafield.namespace === "global" && /^(title|description)_tag$/.test(metafield.key)) {
    return { ...columns.get(`Metafield: ${metafield.key} [string]`)!, header };
  }
  const definition = shop.collectionMetafields.find(
    (entry) => metafieldId(entry) === metafieldId(metafield),
  );
  // Der Name in der Datei bleibt, sonst fände sich die Spalte nicht wieder.
  return { ...metafieldColumn(metafield, definition?.name), header };
}
