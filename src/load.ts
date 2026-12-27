import { AdminError, adminQuery } from "./admin";

/** Zusatzdaten, die nur geladen werden, wenn eine gewählte Spalte sie braucht. */
export type Part =
  | "collections"
  | "media"
  | "channels"
  | "catalogs"
  | "metafields"
  | "variants"
  | "barcodes"
  | "variantImage"
  | "variantChannels"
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
  totalInventory: number;
  seo: { title: string | null; description: string | null };
  category: { id: string; name: string; fullName: string } | null;
  variantsCount: { count: number } | null;
  collections?: Connection<{ handle: string; ruleSet: { appliedDisjunctively: boolean } | null }>;
  media?: Connection<Media>;
  resourcePublicationsV2?: Connection<PublicationEntry>;
  metafields?: Connection<Metafield>;
  /** `c0`, `c1` … = im Katalog mit diesem Index enthalten. */
  [catalogAlias: `c${number}`]: boolean;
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
}

export interface LoadRequest {
  search: string;
  parts: ReadonlySet<Part>;
  catalogPublicationIds: (string | null)[];
  priceListIds: string[];
}

const PRODUCTS_PER_PAGE = 50;
const PRODUCTS_PER_VARIANT_QUERY = 50;
const VARIANTS_PER_PAGE = 100;
const REFERENCES_PER_QUERY = 100;
const PARALLEL_QUERIES = 3;

/** Unterliste eines Objekts, z. B. die Bilder eines Produkts. */
interface Nested {
  owner: "Product" | "ProductVariant" | "InventoryItem";
  field: string;
  args: string;
  selection: string;
  first: number;
}

const METAFIELD = "namespace key type value";
const PUBLICATION = "isPublished publishDate publication { id }";
const MEDIA = `mediaContentType alt
  ... on MediaImage { image { url width height } }
  ... on Video { originalSource { url width height } }
  ... on Model3d { originalSource { url } }
  ... on ExternalVideo { originUrl }`;

const PRODUCT_LISTS: Partial<Record<Part, Nested>> = {
  collections: {
    owner: "Product",
    field: "collections",
    args: "",
    selection: "handle ruleSet { appliedDisjunctively }",
    first: 25,
  },
  media: { owner: "Product", field: "media", args: ", sortKey: POSITION", selection: MEDIA, first: 25 },
  channels: {
    owner: "Product",
    field: "resourcePublicationsV2",
    args: ", onlyPublished: false",
    selection: PUBLICATION,
    first: 20,
  },
  metafields: { owner: "Product", field: "metafields", args: "", selection: METAFIELD, first: 50 },
};

const VARIANT_LISTS: Partial<Record<Part, Nested>> = {
  barcodes: {
    owner: "ProductVariant",
    field: "barcodes",
    args: "",
    selection: "type value",
    first: 20,
  },
  variantImage: { owner: "ProductVariant", field: "media", args: "", selection: MEDIA, first: 1 },
  variantChannels: {
    owner: "ProductVariant",
    field: "resourcePublicationsV2",
    args: ", onlyPublished: false",
    selection: PUBLICATION,
    first: 20,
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
    first: 10,
  },
  levels: {
    owner: "InventoryItem",
    field: "inventoryLevels",
    args: "",
    selection: `location { id fulfillmentService { handle } }
      quantities(names: ["available", "on_hand", "committed", "reserved", "damaged", "safety_stock", "quality_control", "incoming"]) { name quantity }`,
    first: 10,
  },
};

const choose = (lists: Partial<Record<Part, Nested>>, parts: ReadonlySet<Part>) =>
  (Object.entries(lists) as [Part, Nested][])
    .filter(([part]) => parts.has(part))
    .map(([, nested]) => nested);

const listQuery = (nested: Nested, first: number, after = "") =>
  `${nested.field}(first: ${first}${after}${nested.args}) {
    nodes { ${nested.selection} } pageInfo { hasNextPage endCursor }
  }`;

/** Lädt den Rest nach, wenn eine Unterliste länger war als die erste Seite. */
async function completeLists(owner: { id: string }, lists: Nested[]): Promise<void> {
  for (const nested of lists) {
    // Das Bild der Variante ist absichtlich nur der erste Eintrag.
    if (nested.first === 1) continue;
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
async function* pages<T>(
  field: string,
  search: string,
  selection: string,
  size: number,
): AsyncGenerator<T[]> {
  let after: string | null = null;
  let first = size;
  for (;;) {
    let list: Connection<T>;
    try {
      ({ list } = await adminQuery<{ list: Connection<T> }>(
        `query Page($first: Int!, $after: String, $search: String) {
          list: ${field}(first: $first, after: $after, query: $search) {
            nodes { ${selection} } pageInfo { hasNextPage endCursor }
          }
        }`,
        { first, after, search },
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

async function inParallel<T>(items: T[], work: (item: T) => Promise<void>): Promise<void> {
  const queue = [...items];
  const worker = async () => {
    for (let item = queue.shift(); item !== undefined; item = queue.shift()) await work(item);
  };
  await Promise.all(Array.from({ length: PARALLEL_QUERIES }, worker));
}

function chunks<T>(items: T[], size: number): T[][] {
  const result: T[][] = [];
  for (let i = 0; i < items.length; i += size) result.push(items.slice(i, i + size));
  return result;
}

const numericId = (gid: string) => gid.slice(gid.lastIndexOf("/") + 1);

async function loadProducts(
  { search, parts, catalogPublicationIds }: LoadRequest,
  onProgress: (count: number) => void,
): Promise<Product[]> {
  const lists = choose(PRODUCT_LISTS, parts);
  const inCatalog = parts.has("catalogs")
    ? catalogPublicationIds.map((id, index) =>
        id ? `c${index}: publishedOnPublication(publicationId: ${JSON.stringify(id)})` : "",
      )
    : [];
  const selection = `id handle title descriptionHtml vendor productType tags createdAt updatedAt
    status templateSuffix isGiftCard onlineStoreUrl totalInventory
    seo { title description } category { id name fullName } variantsCount { count }
    ${lists.map((nested) => listQuery(nested, nested.first)).join("\n")}
    ${inCatalog.join("\n")}`;

  const products: Product[] = [];
  for await (const page of pages<Product>("products", search, selection, PRODUCTS_PER_PAGE)) {
    for (const product of page) await completeLists(product, lists);
    products.push(...page);
    onProgress(products.length);
  }
  return products;
}

async function loadVariants(
  products: Product[],
  parts: ReadonlySet<Part>,
  onProgress: (count: number) => void,
): Promise<Map<string, Variant[]>> {
  const lists = choose(VARIANT_LISTS, parts);
  const itemLists = choose(INVENTORY_LISTS, parts);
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
    ${lists.map((nested) => listQuery(nested, nested.first)).join("\n")}`;

  const byProduct = new Map<string, Variant[]>(products.map((product) => [product.id, []]));
  let count = 0;
  await inParallel(chunks(products, PRODUCTS_PER_VARIANT_QUERY), async (batch) => {
    const search = `product_ids:${batch.map((product) => numericId(product.id)).join(",")}`;
    for await (const page of pages<Variant>(
      "productVariants",
      search,
      selection,
      VARIANTS_PER_PAGE,
    )) {
      for (const variant of page) {
        await completeLists(variant, lists);
        await completeLists(variant.inventoryItem, itemLists);
        byProduct.get(variant.product.id)?.push(variant);
      }
      count += page.length;
      onProgress(count);
    }
  });

  for (const product of products) {
    const variants = byProduct.get(product.id)!;
    variants.sort((a, b) => a.position - b.position);
    // Eine unvollständige Datei würde beim späteren Import Varianten kosten.
    if (product.variantsCount && product.variantsCount.count !== variants.length) {
      throw new Error(
        `„${product.title}“ hat ${product.variantsCount.count} Varianten, Shopify hat aber ` +
          `${variants.length} geliefert. Bitte in ein paar Minuten noch einmal exportieren.`,
      );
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
async function loadReferences(metafields: Metafield[]): Promise<Map<string, string>> {
  const ids = new Set<string>();
  for (const { type, value } of metafields) {
    if (type.endsWith("_reference")) for (const [id] of value.matchAll(GID)) ids.add(id);
  }
  const names = new Map<string, string>();
  await inParallel(chunks([...ids], REFERENCES_PER_QUERY), async (batch) => {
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
      { ids: batch },
    );
    for (const node of nodes) {
      const name = node && referenceName(node);
      if (name) names.set(node.id, name);
    }
  });
  return names;
}

export async function loadExportData(
  request: LoadRequest,
  onProgress: (text: string) => void,
): Promise<ExportData> {
  const products = await loadProducts(request, (count) => onProgress(`${count} Produkte geladen`));
  const { parts } = request;
  const variantsByProduct = parts.has("variants")
    ? await loadVariants(products, parts, (count) => onProgress(`${count} Varianten geladen`))
    : new Map<string, Variant[]>();

  const prices = new Map<string, Map<string, CatalogPrice>>();
  if (parts.has("prices")) {
    onProgress("Katalogpreise werden geladen");
    for (const id of new Set(request.priceListIds)) prices.set(id, await loadPrices(id));
  }

  const metafields = [
    ...products.flatMap((product) => product.metafields?.nodes ?? []),
    ...[...variantsByProduct.values()].flat().flatMap((variant) => variant.metafields?.nodes ?? []),
  ];
  return { products, variantsByProduct, prices, references: await loadReferences(metafields) };
}
