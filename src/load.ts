import { AdminError, adminQuery } from "./admin";
import { t } from "./i18n";
import { loadCollections } from "./shop";

/** Zusatzdaten, die nur geladen werden, wenn eine gewählte Spalte sie braucht. */
export type Part =
  | "collections"
  | "media"
  | "channels"
  | "channelDates"
  | "catalogs"
  | "metafields"
  | "variants"
  /** Summen über alle Varianten; braucht sie, gibt ihnen aber keine eigenen Zeilen */
  | "totals"
  | "barcodes"
  | "variantImage"
  | "variantChannels"
  | "variantChannelDates"
  | "countryCodes"
  | "levels"
  | "prices"
  | "variantMetafields";

export interface Connection<T> {
  nodes: T[];
  pageInfo: { hasNextPage: boolean; endCursor: string | null };
}

export interface Metafield {
  namespace: string;
  key: string;
  type: string;
  value: string;
}

export interface PublicationEntry {
  isPublished: boolean;
  publishDate: string | null;
  publication: { id: string };
}

export interface Media {
  id: string;
  mediaContentType: string;
  alt: string | null;
  image?: { url: string; width: number | null; height: number | null } | null;
  originalSource?: { url: string; width?: number; height?: number } | null;
  originUrl?: string;
}

export interface InventoryLevel {
  location: { id: string; fulfillmentService: { handle: string } | null };
  quantities: { name: string; quantity: number }[];
}

export interface Product {
  id: string;
  handle: string;
  title: string;
  descriptionHtml: string;
  vendor: string;
  productType: string;
  tags: string[];
  createdAt: string;
  updatedAt: string;
  status: string;
  templateSuffix: string | null;
  isGiftCard: boolean;
  onlineStoreUrl: string | null;
  seo: { title: string | null; description: string | null };
  category: { id: string; name: string; fullName: string } | null;
  variantsCount: { count: number } | null;
  collections?: Connection<{ handle: string }>;
  media?: Connection<Media>;
  resourcePublicationsV2?: Connection<PublicationEntry>;
  metafields?: Connection<Metafield>;
  /** `p0`, `p1` … = im Kanal, `c0`, `c1` … = im Katalog mit diesem Index veröffentlicht */
  [publicationAlias: `${"p" | "c"}${number}`]: boolean;
}

export interface Variant {
  id: string;
  product: { id: string };
  position: number;
  sku: string | null;
  price: string;
  compareAtPrice: string | null;
  taxable: boolean;
  inventoryPolicy: string;
  inventoryQuantity: number | null;
  selectedOptions: { name: string; value: string }[];
  unitPrice: { amount: string } | null;
  unitPriceMeasurement: {
    quantityValue: number;
    quantityUnit: string | null;
    referenceValue: number;
    referenceUnit: string | null;
  } | null;
  inventoryItem: {
    id: string;
    tracked: boolean;
    requiresShipping: boolean;
    unitCost: { amount: string } | null;
    countryCodeOfOrigin: string | null;
    provinceCodeOfOrigin: string | null;
    harmonizedSystemCode: string | null;
    measurement: {
      weight: { value: number; unit: string } | null;
      packedDimensions: { length: number; width: number; height: number; unit: string };
    };
    countryHarmonizedSystemCodes?: Connection<{
      countryCode: string;
      harmonizedSystemCode: string;
    }>;
    inventoryLevels?: Connection<InventoryLevel>;
  };
  barcodes?: Connection<{ type: string | null; value: string }>;
  media?: Connection<Media>;
  resourcePublicationsV2?: Connection<PublicationEntry>;
  metafields?: Connection<Metafield>;
  /** `p0`, `p1` … = im Kanal mit diesem Index veröffentlicht */
  [publicationAlias: `p${number}`]: boolean;
}

export interface CatalogPrice {
  price: string;
  compareAtPrice: string | null;
}

export interface ExportData {
  products: Product[];
  variantsByProduct: Map<string, Variant[]>;
  /** Preisliste → Variante → fester Preis */
  prices: Map<string, Map<string, CatalogPrice>>;
  /** Shopify-ID aus Metafeldern → lesbarer Bezeichner (Handle oder Dateiname) */
  references: Map<string, string>;
  /** Handles der Kollektionen, die sich über Bedingungen füllen */
  smartCollections: ReadonlySet<string>;
}

export interface LoadRequest {
  parts: ReadonlySet<Part>;
  channelIds: string[];
  locationCount: number;
  catalogPublicationIds: (string | null)[];
  priceListIds: string[];
}

/**
 * Größte Seite, die Shopify erlaubt. Die Kosten steigen viel langsamer als die
 * Seitengröße, darum ist eine große Seite je Produkt am günstigsten.
 */
const PAGE_SIZE = 250;
const REFERENCES_PER_QUERY = 100;
const FLAGS_PER_QUERY = 50;

/** Unterliste eines Objekts, z. B. die Bilder eines Produkts. */
interface Nested {
  owner: "Product" | "ProductVariant" | "InventoryItem" | "Collection";
  field: string;
  args: string;
  selection: string;
  first: number;
  /** Nur die erste Seite zählt, nichts nachladen */
  onlyFirst?: true;
}

export const METAFIELD = "namespace key type value";
export const PUBLICATION = "isPublished publishDate publication { id }";
const MEDIA = `id mediaContentType alt
  ... on MediaImage { image { url width height } }
  ... on Video { originalSource { url width height } }
  ... on Model3d { originalSource { url } }
  ... on ExternalVideo { originUrl }`;

const PRODUCT_LISTS: Partial<Record<Part, Nested>> = {
  collections: {
    owner: "Product",
    field: "collections",
    args: "",
    selection: "handle",
    first: 25,
  },
  media: {
    owner: "Product",
    field: "media",
    args: ", sortKey: POSITION",
    selection: MEDIA,
    first: 25,
  },
  channelDates: {
    owner: "Product",
    field: "resourcePublicationsV2",
    args: ", onlyPublished: false",
    selection: PUBLICATION,
    first: 10,
  },
  metafields: { owner: "Product", field: "metafields", args: "", selection: METAFIELD, first: 50 },
};

const VARIANT_LISTS: Partial<Record<Part, Nested>> = {
  barcodes: {
    owner: "ProductVariant",
    field: "barcodes",
    args: "",
    selection: "type value",
    first: 3,
  },
  variantImage: {
    owner: "ProductVariant",
    field: "media",
    args: "",
    selection: MEDIA,
    first: 1,
    onlyFirst: true,
  },
  variantChannelDates: {
    owner: "ProductVariant",
    field: "resourcePublicationsV2",
    args: ", onlyPublished: false",
    selection: PUBLICATION,
    first: 10,
  },
  variantMetafields: {
    owner: "ProductVariant",
    field: "metafields",
    args: "",
    selection: METAFIELD,
    first: 25,
  },
};

const INVENTORY_LISTS: Partial<Record<Part, Nested>> = {
  countryCodes: {
    owner: "InventoryItem",
    field: "countryHarmonizedSystemCodes",
    args: "",
    selection: "countryCode harmonizedSystemCode",
    first: 5,
  },
  levels: {
    owner: "InventoryItem",
    field: "inventoryLevels",
    args: "",
    selection: `location { id fulfillmentService { handle } }
      quantities(names: ["available", "on_hand", "committed", "reserved", "damaged", "safety_stock", "quality_control", "incoming"]) { name quantity }`,
    first: 5,
  },
};

/** Jede Unterliste, die nicht auf die erste Seite passt, kostet eine eigene Anfrage. */
export const fit = (count: number) => Math.min(Math.max(count, 1), 50);

function choose(
  lists: Partial<Record<Part, Nested>>,
  { parts, channelIds, locationCount }: LoadRequest,
): Nested[] {
  const exact: Partial<Record<Part, number>> = {
    channelDates: fit(channelIds.length),
    variantChannelDates: fit(channelIds.length),
    levels: fit(locationCount),
  };
  return (Object.entries(lists) as [Part, Nested][])
    .filter(([part]) => parts.has(part))
    .map(([part, nested]) => ({ ...nested, first: exact[part] ?? nested.first }));
}

const listQuery = (nested: Nested, first: number, after = "") =>
  `${nested.field}(first: ${first}${after}${nested.args}) {
    nodes { ${nested.selection} } pageInfo { hasNextPage endCursor }
  }`;

/** Lädt den Rest nach, wenn eine Unterliste länger war als die erste Seite. */
export async function completeLists(owner: { id: string }, lists: Nested[]): Promise<void> {
  for (const nested of lists) {
    // Von den Bildern der Variante zählt nur das erste.
    if (nested.onlyFirst) continue;
    const list = (owner as unknown as Record<string, Connection<unknown>>)[nested.field];
    while (list?.pageInfo.hasNextPage) {
      const { node } = await adminQuery<{ node: Record<string, Connection<unknown>> }>(
        `query Rest($id: ID!, $after: String) {
          node(id: $id) { ... on ${nested.owner} { ${listQuery(nested, 100, ", after: $after")} } }
        }`,
        { id: owner.id, after: list.pageInfo.endCursor },
      );
      const rest = node[nested.field]!;
      list.nodes.push(...rest.nodes);
      list.pageInfo = rest.pageInfo;
    }
  }
}

/** Blättert durch eine Liste und halbiert die Seite, wenn sie Shopify zu teuer ist. */
export async function* pages<T>(
  field: string,
  selection: string,
  size: number,
): AsyncGenerator<T[]> {
  let after: string | null = null;
  let first = size;
  for (;;) {
    let list: Connection<T>;
    try {
      ({ list } = await adminQuery<{ list: Connection<T> }>(
        `query Page($first: Int!, $after: String) {
          list: ${field}(first: $first, after: $after) {
            nodes { ${selection} } pageInfo { hasNextPage endCursor }
          }
        }`,
        { first, after },
      ));
    } catch (error) {
      if (error instanceof AdminError && error.code === "MAX_COST_EXCEEDED" && first > 1) {
        first = Math.floor(first / 2);
        continue;
      }
      throw error;
    }
    yield list.nodes;
    if (!list.pageInfo.hasNextPage) return;
    after = list.pageInfo.endCursor;
  }
}

/** Fragt je Veröffentlichung ein Ja/Nein ab; das kostet anders als eine Unterliste nichts extra. */
export const publicationFlags = (prefix: "p" | "c", ids: (string | null)[]) =>
  ids
    .map((id, index) =>
      id ? `${prefix}${index}: publishedOnPublication(publicationId: ${JSON.stringify(id)})` : "",
    )
    .join("\n");

const isInactive = ({ status }: Product) => status === "DRAFT" || status === "ARCHIVED";

/**
 * Bei Entwürfen und archivierten Produkten verneint Shopify jede Veröffentlichung, auch wenn
 * der Kanal zugewiesen ist. Die Zuweisung steht dann nur in der Liste der Kanäle.
 * Varianten sind davon nicht betroffen.
 */
async function completeFlags(products: Product[], channelIds: string[]): Promise<void> {
  const byId = new Map(products.map((product) => [product.id, product]));
  const ids = [...byId.keys()];
  const nested = PRODUCT_LISTS.channelDates!;
  for (let start = 0; channelIds.length && start < ids.length; start += FLAGS_PER_QUERY) {
    const { nodes } = await adminQuery<{
      nodes: ({ id: string; resourcePublicationsV2: Connection<PublicationEntry> } | null)[];
    }>(
      `query Channels($ids: [ID!]!) {
        nodes(ids: $ids) { ... on Product { id ${listQuery(nested, fit(channelIds.length))} } }
      }`,
      { ids: ids.slice(start, start + FLAGS_PER_QUERY) },
    );
    for (const node of nodes) {
      if (!node) continue;
      const product = byId.get(node.id)!;
      await completeLists(node, [nested]);
      for (const { publication, publishDate } of node.resourcePublicationsV2.nodes) {
        const index = channelIds.indexOf(publication.id);
        const isPlanned = publishDate !== null && Date.parse(publishDate) > Date.now();
        if (index >= 0 && !isPlanned) product[`p${index}`] = true;
      }
    }
  }
}

async function loadProducts(
  request: LoadRequest,
  onProgress: (count: number) => void,
): Promise<Product[]> {
  const { parts, channelIds, catalogPublicationIds } = request;
  const lists = choose(PRODUCT_LISTS, request);
  const selection = `id handle title descriptionHtml vendor productType tags createdAt updatedAt
    status templateSuffix isGiftCard onlineStoreUrl
    seo { title description } category { id name fullName } variantsCount { count }
    ${lists.map((nested) => listQuery(nested, nested.first)).join("\n")}
    ${parts.has("channels") ? publicationFlags("p", channelIds) : ""}
    ${parts.has("catalogs") ? publicationFlags("c", catalogPublicationIds) : ""}`;

  const products: Product[] = [];
  for await (const page of pages<Product>("products", selection, PAGE_SIZE)) {
    for (const product of page) await completeLists(product, lists);
    if (parts.has("channels")) {
      await completeFlags(page.filter(isInactive), channelIds);
    }
    products.push(...page);
    onProgress(page.length);
  }
  return products;
}

async function loadVariants(
  request: LoadRequest,
  onProgress: (count: number) => void,
): Promise<Variant[]> {
  const { parts, channelIds } = request;
  const lists = choose(VARIANT_LISTS, request);
  const itemLists = choose(INVENTORY_LISTS, request);
  const selection = `id product { id } position sku price compareAtPrice taxable
    inventoryPolicy inventoryQuantity selectedOptions { name value }
    unitPrice { amount }
    unitPriceMeasurement { quantityValue quantityUnit referenceValue referenceUnit }
    inventoryItem {
      id tracked requiresShipping unitCost { amount }
      countryCodeOfOrigin provinceCodeOfOrigin harmonizedSystemCode
      measurement { weight { value unit } packedDimensions { length width height unit } }
      ${itemLists.map((nested) => listQuery(nested, nested.first)).join("\n")}
    }
    ${lists.map((nested) => listQuery(nested, nested.first)).join("\n")}
    ${parts.has("variantChannels") ? publicationFlags("p", channelIds) : ""}`;

  const variants: Variant[] = [];
  for await (const page of pages<Variant>("productVariants", selection, PAGE_SIZE)) {
    for (const variant of page) {
      await completeLists(variant, lists);
      await completeLists(variant.inventoryItem, itemLists);
    }
    variants.push(...page);
    onProgress(page.length);
  }
  return variants;
}

function groupVariants(products: Product[], variants: Variant[]): Map<string, Variant[]> {
  const byProduct = new Map<string, Variant[]>(products.map((product) => [product.id, []]));
  for (const variant of variants) byProduct.get(variant.product.id)?.push(variant);
  for (const product of products) {
    const own = byProduct.get(product.id)!;
    own.sort((a, b) => a.position - b.position);
    // Eine unvollständige Datei würde beim späteren Import Varianten kosten.
    const expected = product.variantsCount?.count ?? own.length;
    if (expected !== own.length) {
      throw new Error(t().variantsMissing(product.title, expected, own.length));
    }
  }
  return byProduct;
}

async function loadPrices(priceListId: string): Promise<Map<string, CatalogPrice>> {
  interface Price {
    variant: { id: string };
    price: { amount: string };
    compareAtPrice: { amount: string } | null;
  }
  const prices = new Map<string, CatalogPrice>();
  let after: string | null = null;
  do {
    const result: { priceList: { prices: Connection<Price> } | null } = await adminQuery(
      `query Prices($id: ID!, $after: String) {
        priceList(id: $id) {
          prices(first: 250, after: $after, originType: FIXED) {
            nodes { variant { id } price { amount } compareAtPrice { amount } }
            pageInfo { hasNextPage endCursor }
          }
        }
      }`,
      { id: priceListId, after },
    );
    const page: Connection<Price> | undefined = result.priceList?.prices;
    for (const { variant, price, compareAtPrice } of page?.nodes ?? []) {
      prices.set(variant.id, {
        price: price.amount,
        compareAtPrice: compareAtPrice?.amount ?? null,
      });
    }
    after = page?.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;
  } while (after);
  return prices;
}

const GID = /gid:\/\/shopify\/\w+\/[\w-]+/g;

const fileName = (url: string) => decodeURIComponent(new URL(url).pathname.split("/").pop() ?? "");

interface ReferenceNode {
  id: string;
  handle?: string;
  url?: string | null;
  filename?: string;
  image?: { url: string } | null;
}

function referenceName(node: ReferenceNode): string | null {
  if (node.handle) return node.handle;
  if (node.filename) return node.filename;
  const url = node.url ?? node.image?.url;
  return url ? fileName(url) : null;
}

/** Löst Verweise in Metafeldern auf, z. B. eine Datei-ID in ihren Dateinamen. */
export async function loadReferences(metafields: Metafield[]): Promise<Map<string, string>> {
  const ids = new Set<string>();
  for (const { type, value } of metafields) {
    if (type.endsWith("_reference")) for (const [id] of value.matchAll(GID)) ids.add(id);
  }
  const names = new Map<string, string>();
  const all = [...ids];
  for (let start = 0; start < all.length; start += REFERENCES_PER_QUERY) {
    const { nodes } = await adminQuery<{ nodes: (ReferenceNode | null)[] }>(
      `query References($ids: [ID!]!) {
        nodes(ids: $ids) {
          id
          ... on Product { handle }
          ... on Collection { handle }
          ... on GenericFile { url }
          ... on MediaImage { image { url } }
          ... on Video { filename }
          ... on Model3d { filename }
        }
      }`,
      { ids: all.slice(start, start + REFERENCES_PER_QUERY) },
    );
    for (const node of nodes) {
      const name = node && referenceName(node);
      if (name) names.set(node.id, name);
    }
  }
  return names;
}

/** `loaded` zählt Produkte und Varianten zusammen. */
export type OnProgress = (text: string, loaded: number) => void;

export async function loadExportData(
  request: LoadRequest,
  onProgress: OnProgress,
): Promise<ExportData> {
  let loaded = 0;
  const count = (added: number) => onProgress(t().loading, (loaded += added));
  const [products, variants, collections] = await Promise.all([
    loadProducts(request, count),
    request.parts.has("variants") ? loadVariants(request, count) : null,
    request.parts.has("collections") ? loadCollections() : [],
  ]);
  const variantsByProduct = variants
    ? groupVariants(products, variants)
    : new Map<string, Variant[]>();

  const prices = new Map<string, Map<string, CatalogPrice>>();
  if (request.parts.has("prices")) {
    onProgress(t().loadingPrices, loaded);
    for (const id of new Set(request.priceListIds)) prices.set(id, await loadPrices(id));
  }

  const metafields = [...products, ...(variants ?? [])].flatMap(
    (owner) => owner.metafields?.nodes ?? [],
  );
  return {
    products,
    variantsByProduct,
    prices,
    references: await loadReferences(metafields),
    smartCollections: new Set(
      collections.filter(({ isSmart }) => isSmart).map(({ handle }) => handle),
    ),
  };
}
