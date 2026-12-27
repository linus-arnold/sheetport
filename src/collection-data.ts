import { adminQuery } from "./admin";
import {
  type Condition,
  type ConditionNode,
  type Match,
  type Side,
  conditionQuery,
  readCondition,
} from "./conditions";
import { t } from "./i18n";
import {
  type Connection,
  METAFIELD,
  type Metafield,
  type OnProgress,
  PUBLICATION,
  type PublicationEntry,
  completeLists,
  fit,
  loadReferences,
  pages,
  publicationFlags,
} from "./load";
import type { Shop } from "./shop";

/** Zusatzdaten, die nur geladen werden, wenn eine gewählte Spalte sie braucht. */
export type CollectionPart = "sources" | "order" | "channels" | "channelDates" | "metafields";

export interface ProductRef {
  id: string;
  handle: string;
}

export interface VariantRef {
  id: string;
  title: string;
  product: { id: string };
}

/** Von Hand gewähltes Produkt; `variantIds` nur bei Quellen, die einzelne Varianten aufnehmen */
export interface Selection {
  product: ProductRef;
  variantIds: string[] | null;
}

export interface SourceSide {
  /** Ob alle Bedingungen zutreffen müssen oder eine reicht */
  match: Match | null;
  conditions: Condition[];
  selections: Selection[];
}

export type SourceType = "Products" | "Variants" | "Collections";

/** Eine Kollektion füllt sich aus einer oder mehreren Quellen. */
export interface Source {
  id: string;
  type: SourceType;
  title: string;
  description: string | null;
  /** App, die diese Quelle verwaltet; Sheetport ändert sie dann nicht. */
  app: { id: string } | null;
  shareable: boolean;
  include: SourceSide;
  exclude: SourceSide;
  /** Andere Kollektionen, deren Produkte diese Quelle liefert */
  collections: ProductRef[];
}

export interface CollectionRecord {
  id: string;
  handle: string;
  title: string;
  descriptionHtml: string;
  sortOrder: string;
  templateSuffix: string | null;
  updatedAt: string;
  seo: { title: string | null; description: string | null };
  image: {
    url: string;
    altText: string | null;
    width: number | null;
    height: number | null;
  } | null;
  productsCount: { count: number } | null;
  resourcePublicationsV2?: Connection<PublicationEntry>;
  metafields?: Connection<Metafield>;
  sources: Source[];
  /** `p0`, `p1` … = im Kanal mit diesem Index veröffentlicht */
  [publicationAlias: `p${number}`]: boolean;
}

export interface CollectionData {
  collections: CollectionRecord[];
  /** Produkte manuell sortierter Kollektionen in ihrer Reihenfolge */
  orders: Map<string, ProductRef[]>;
  /** Shopify-ID aus Metafeldern → lesbarer Bezeichner */
  references: Map<string, string>;
  /** Varianten nach ID */
  variants: Map<string, VariantRef>;
}

const PAGE_SIZE = 50;
const SELECTIONS = 20;
const VARIANTS_PER_QUERY = 250;

const SELECTION: Record<Side, string> = {
  include: "nodes { product { id handle } variantIds }",
  exclude: "nodes { product { id handle } }",
};
const FIELD: Record<Side, string> = { include: "inclusion", exclude: "exclusion" };
const SIDES: Side[] = ["include", "exclude"];

const selectionQuery = (side: Side, first: number, after = "") =>
  `selections(first: ${first}${after}) { ${SELECTION[side]} pageInfo { hasNextPage endCursor } }`;

const SOURCES = `sources {
  __typename id title description app { id }
  ... on CollectionConditionsSource {
    shareable targetType
    ${SIDES.map(
      (side) => `${FIELD[side]} {
        matchType conditions { ${conditionQuery(side)} } ${selectionQuery(side, SELECTIONS)}
      }`,
    ).join("\n")}
  }
  ... on CollectionSubCollectionsSource { collections { id handle } }
}`;

interface SideNode {
  matchType: Match | null;
  conditions: ConditionNode[];
  selections: Connection<{ product: ProductRef; variantIds?: string[] | null }>;
}

interface SourceNode {
  __typename: string;
  id: string;
  title: string;
  description: string | null;
  app: { id: string } | null;
  shareable?: boolean;
  targetType?: "PRODUCTS" | "VARIANTS";
  inclusion?: SideNode;
  exclusion?: SideNode | null;
  collections?: ProductRef[];
}

async function readSide(sourceId: string, side: Side, node?: SideNode | null): Promise<SourceSide> {
  if (!node) return { match: null, conditions: [], selections: [] };
  const selections = [...node.selections.nodes];
  let page = node.selections.pageInfo;
  while (page.hasNextPage) {
    const { node: next } = await adminQuery<{ node: Record<string, SideNode> }>(
      `query RestOfSource($id: ID!, $after: String) {
        node(id: $id) {
          ... on CollectionConditionsSource {
            ${FIELD[side]} { ${selectionQuery(side, 250, ", after: $after")} }
          }
        }
      }`,
      { id: sourceId, after: page.endCursor },
    );
    const rest = next[FIELD[side]]!.selections;
    selections.push(...rest.nodes);
    page = rest.pageInfo;
  }
  return {
    match: node.matchType,
    conditions: node.conditions.map((condition) => readCondition(side, condition)),
    selections: selections.map(({ product, variantIds }) => ({
      product,
      variantIds: variantIds ?? null,
    })),
  };
}

async function readSource(node: SourceNode, shop: Shop): Promise<Source> {
  return {
    id: node.id,
    type: node.collections
      ? "Collections"
      : node.targetType === "VARIANTS"
        ? "Variants"
        : "Products",
    title: node.title,
    description: node.description,
    // Auch Sheetport ist eine App, seine eigenen Quellen darf es aber ändern.
    app: node.app?.id === shop.appId ? null : node.app,
    shareable: node.shareable ?? false,
    include: await readSide(node.id, "include", node.inclusion),
    exclude: await readSide(node.id, "exclude", node.exclusion),
    collections: node.collections ?? [],
  };
}

/** Alle Produkte einer Kollektion in der Reihenfolge, in der der Shop sie zeigt */
export async function loadOrder(collectionId: string): Promise<ProductRef[]> {
  const products: ProductRef[] = [];
  let after: string | null = null;
  do {
    const result: { collection: { products: Connection<ProductRef> } | null } = await adminQuery(
      `query Order($id: ID!, $after: String) {
        collection(id: $id) {
          products(first: 250, after: $after, sortKey: COLLECTION_DEFAULT) {
            nodes { id handle } pageInfo { hasNextPage endCursor }
          }
        }
      }`,
      { id: collectionId, after },
    );
    const page: Connection<ProductRef> | undefined = result.collection?.products;
    products.push(...(page?.nodes ?? []));
    after = page?.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;
  } while (after);
  return products;
}

async function loadVariantTitles(ids: string[]): Promise<Map<string, VariantRef>> {
  const variants = new Map<string, VariantRef>();
  for (let start = 0; start < ids.length; start += VARIANTS_PER_QUERY) {
    const { nodes } = await adminQuery<{ nodes: (VariantRef | null)[] }>(
      `query VariantTitles($ids: [ID!]!) {
        nodes(ids: $ids) { ... on ProductVariant { id title product { id } } }
      }`,
      { ids: ids.slice(start, start + VARIANTS_PER_QUERY) },
    );
    for (const variant of nodes) if (variant) variants.set(variant.id, variant);
  }
  return variants;
}

/** `loaded` in `onProgress` zählt Kollektionen. */
export async function loadCollectionData(
  parts: ReadonlySet<CollectionPart>,
  shop: Shop,
  onProgress: OnProgress,
): Promise<CollectionData> {
  const channelIds = shop.channels.map(({ id }) => id);
  const lists = [
    ...(parts.has("channelDates")
      ? [
          {
            owner: "Collection" as const,
            field: "resourcePublicationsV2",
            args: ", onlyPublished: false",
            selection: PUBLICATION,
            first: fit(channelIds.length),
          },
        ]
      : []),
    ...(parts.has("metafields")
      ? [
          {
            owner: "Collection" as const,
            field: "metafields",
            args: "",
            selection: METAFIELD,
            first: 25,
          },
        ]
      : []),
  ];
  const selection = `id handle title descriptionHtml sortOrder templateSuffix updatedAt
    seo { title description } image { url altText width height } productsCount { count }
    ${lists.map(({ field, first, args, selection }) => `${field}(first: ${first}${args}) { nodes { ${selection} } pageInfo { hasNextPage endCursor } }`).join("\n")}
    ${parts.has("channels") ? publicationFlags("p", channelIds) : ""}
    ${parts.has("sources") ? SOURCES : ""}`;

  type Node = Omit<CollectionRecord, "sources"> & { sources?: SourceNode[] };
  const collections: CollectionRecord[] = [];
  const orders = new Map<string, ProductRef[]>();
  for await (const page of pages<Node>("collections", selection, PAGE_SIZE)) {
    for (const node of page) {
      await completeLists(node, lists);
      const sources: Source[] = [];
      for (const source of node.sources ?? []) sources.push(await readSource(source, shop));
      collections.push({ ...node, sources } as CollectionRecord);
      if (parts.has("order") && node.sortOrder === "MANUAL") {
        orders.set(node.id, await loadOrder(node.id));
      }
      onProgress(t().loading, collections.length);
    }
  }

  const variantIds = collections.flatMap(({ sources }) =>
    sources.flatMap(({ include }) =>
      include.selections.flatMap(({ variantIds }) => variantIds ?? []),
    ),
  );
  const metafields = collections.flatMap((collection) => collection.metafields?.nodes ?? []);
  const [variants, references] = await Promise.all([
    loadVariantTitles([...new Set(variantIds)]),
    loadReferences(metafields),
  ]);
  return { collections, orders, references, variants };
}

/** Alle Produkte des Shops, um Handles aus einer Datei zuzuordnen */
export async function loadProductRefs(): Promise<ProductRef[]> {
  const products: ProductRef[] = [];
  for await (const page of pages<ProductRef>("products", "id handle", 250)) products.push(...page);
  return products;
}

export async function loadVariantRefs(): Promise<VariantRef[]> {
  const variants: VariantRef[] = [];
  for await (const page of pages<VariantRef>("productVariants", "id title product { id }", 250)) {
    variants.push(...page);
  }
  return variants;
}
