import { adminQuery } from "./admin";
import { type Messages, t } from "./i18n";

export interface Named {
  id: string;
  name: string;
}

export interface Catalog extends Named {
  priceListId: string | null;
  publicationId: string | null;
}

export interface MetafieldDefinition {
  id: string;
  namespace: string;
  key: string;
  name: string;
  type: string;
}

export interface Location extends Named {
  isFulfillmentService: boolean;
}

export interface Collection {
  id: string;
  handle: string;
  title: string;
  isSmart: boolean;
}

/** Alles, was die Spaltenauswahl über den Shop wissen muss. */
/** Vertriebskanal; `name` steht in der Datei, `localName` zeigt der Admin in seiner Sprache. */
export interface Channel extends Named {
  localName: string;
}

export interface Shop {
  id: string;
  name: string;
  url: string;
  timeZone: string;
  /** Währung des Shops, z. B. `EUR` */
  currency: string;
  channels: Channel[];
  catalogs: Catalog[];
  locations: Location[];
  productMetafields: MetafieldDefinition[];
  variantMetafields: MetafieldDefinition[];
  collectionMetafields: MetafieldDefinition[];
  productCount: number;
  variantCount: number;
  collectionCount: number;
  /** Kennung von Sheetport in Shopify; sie steht an allem, was Sheetport angelegt hat. */
  appId: string | null;
  /** Ob der Shop der App das Schreiben erlaubt hat */
  canWrite: boolean;
  /** Bereiche, die nicht geladen werden konnten, mit Begründung. */
  problems: string[];
}

interface Page<T> {
  list: { nodes: T[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } };
}

async function loadList<T>(field: string, args: string, selection: string): Promise<T[]> {
  const nodes: T[] = [];
  let after: string | null = null;
  do {
    const page: Page<T> = await adminQuery(
      `query List($after: String) {
        list: ${field}(first: 250, after: $after${args}) {
          nodes ${selection}
          pageInfo { hasNextPage endCursor }
        }
      }`,
      { after },
    );
    nodes.push(...page.list.nodes);
    after = page.list.pageInfo.hasNextPage ? page.list.pageInfo.endCursor : null;
  } while (after);
  return nodes;
}

async function loadCatalogs(): Promise<Catalog[]> {
  const catalogs = await loadList<{
    __typename: string;
    id: string;
    title: string;
    priceList: { id: string } | null;
    publication: { id: string } | null;
  }>("catalogs", "", "{ __typename id title priceList { id } publication { id } }");
  return (
    catalogs
      // App-Kataloge sind die Vertriebskanäle, die haben eigene Spalten.
      .filter((catalog) => catalog.__typename !== "AppCatalog")
      .map((catalog) => ({
        id: catalog.id,
        name: catalog.title,
        priceListId: catalog.priceList?.id ?? null,
        publicationId: catalog.publication?.id ?? null,
      }))
  );
}

async function loadDefinitions(ownerType: string): Promise<MetafieldDefinition[]> {
  const definitions = await loadList<{
    id: string;
    namespace: string;
    key: string;
    name: string;
    type: { name: string };
  }>(
    "metafieldDefinitions",
    `, ownerType: ${ownerType}`,
    "{ id namespace key name type { name } }",
  );
  return definitions.map((definition) => ({ ...definition, type: definition.type.name }));
}

export async function loadCollections(): Promise<Collection[]> {
  const collections = await loadList<{
    id: string;
    handle: string;
    title: string;
    ruleSet: { appliedDisjunctively: boolean } | null;
    sources: { shareable?: boolean; inclusion?: { conditions: unknown[] } }[];
  }>(
    "collections",
    "",
    `{ id handle title ruleSet { appliedDisjunctively } sources {
      ... on CollectionConditionsSource { shareable inclusion { conditions { __typename } } }
    } }`,
  );
  return collections.map(({ id, handle, title, ruleSet, sources }) => ({
    id,
    handle,
    title,
    // `ruleSet` fehlt bei allem, was sich nicht mit den früheren Regeln ausdrücken lässt.
    isSmart:
      ruleSet !== null ||
      sources.some(
        ({ shareable, inclusion }) => !inclusion || shareable || inclusion.conditions.length > 0,
      ),
  }));
}

/** Diese Namen übersetzt Shopify. In der Datei stehen sie wie bei Matrixify auf Englisch. */
const CHANNEL_NAMES: Record<string, string> = {
  online_store: "Online Store",
  pos: "Point of Sale",
  buy_button: "Buy Button",
  "buy-button": "Buy Button",
};
/** Falls die Kennung des Kanals anders lautet als erwartet */
const TRANSLATED_NAMES: Record<string, string> = { "Schaltfläche „Kaufen“": "Buy Button" };

export async function loadChannels(): Promise<Channel[]> {
  const publications = await loadList<Named & { channels: { nodes: { handle: string }[] } }>(
    "publications",
    "",
    "{ id name channels(first: 1) { nodes { handle } } }",
  );
  return publications
    .map(({ id, name, channels }) => ({
      id,
      name: CHANNEL_NAMES[channels.nodes[0]?.handle ?? ""] ?? TRANSLATED_NAMES[name] ?? name,
      localName: name,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, "en"));
}

/** Macht aus „Published: Onlineshop“ den Spaltennamen, den Sheetport überall verwendet. */
export function standardHeader(header: string, { channels }: Shop): string {
  const [, prefix, name] = /^((?:Variant )?Published(?: At)?: )(.+)$/.exec(header) ?? [];
  if (!prefix || channels.some((channel) => channel.name === name)) return header;
  const channel = channels.find(({ localName }) => localName === name);
  return channel ? prefix + channel.name : header;
}

const WRITE_SCOPES = ["write_products", "write_inventory", "write_publications"];

/** Kennung von Sheetport selbst und ob es schreiben darf */
async function loadInstallation(): Promise<{ appId: string | null; canWrite: boolean }> {
  try {
    const { currentAppInstallation } = await adminQuery<{
      currentAppInstallation: { app: { id: string }; accessScopes: { handle: string }[] } | null;
    }>("{ currentAppInstallation { app { id } accessScopes { handle } } }");
    const granted = currentAppInstallation?.accessScopes.map(({ handle }) => handle) ?? [];
    return {
      appId: currentAppInstallation?.app?.id ?? null,
      canWrite: WRITE_SCOPES.every((scope) => granted.includes(scope)),
    };
  } catch {
    // Ohne Auskunft gilt: nur lesen.
    return { appId: null, canWrite: false };
  }
}

export async function loadShop(): Promise<Shop> {
  const problems: string[] = [];
  const optional = async <T>(area: keyof Messages["areas"], load: Promise<T[]>): Promise<T[]> => {
    try {
      return await load;
    } catch (error) {
      problems.push(
        `${t().areas[area]}: ${error instanceof Error ? error.message : String(error)}`,
      );
      return [];
    }
  };

  const [
    info,
    { appId, canWrite },
    channels,
    catalogs,
    locations,
    productMetafields,
    variantMetafields,
    collectionMetafields,
  ] = await Promise.all([
    adminQuery<{
      shop: {
        id: string;
        name: string;
        ianaTimezone: string;
        currencyCode: string;
        primaryDomain: { url: string };
      };
      productsCount: { count: number } | null;
      productVariantsCount: { count: number } | null;
      collectionsCount: { count: number } | null;
    }>(`{
        shop { id name ianaTimezone currencyCode primaryDomain { url } }
        productsCount(limit: null) { count }
        productVariantsCount(limit: null) { count }
        collectionsCount(limit: null) { count }
      }`),
    loadInstallation(),
    optional("channels", loadChannels()),
    optional("catalogs", loadCatalogs()),
    optional("locations", loadList<Location>("locations", "", "{ id name isFulfillmentService }")),
    optional("metafields", loadDefinitions("PRODUCT")),
    optional("variantMetafields", loadDefinitions("PRODUCTVARIANT")),
    optional("collectionMetafields", loadDefinitions("COLLECTION")),
  ]);

  return {
    id: info.shop.id,
    name: info.shop.name,
    url: info.shop.primaryDomain.url,
    timeZone: info.shop.ianaTimezone,
    currency: info.shop.currencyCode,
    productCount: info.productsCount?.count ?? 0,
    variantCount: info.productVariantsCount?.count ?? 0,
    collectionCount: info.collectionsCount?.count ?? 0,
    appId,
    canWrite,
    channels,
    catalogs,
    locations,
    productMetafields,
    variantMetafields,
    collectionMetafields,
    problems,
  };
}
