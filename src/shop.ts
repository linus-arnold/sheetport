import { adminQuery } from "./admin";

export interface Named {
  id: string;
  name: string;
}

export interface Catalog extends Named {
  priceListId: string | null;
  publicationId: string | null;
}

export interface MetafieldDefinition {
  namespace: string;
  key: string;
  name: string;
  type: string;
}

/** Alles, was die Spaltenauswahl über den Shop wissen muss. */
export interface Shop {
  name: string;
  url: string;
  timeZone: string;
  channels: Named[];
  catalogs: Catalog[];
  locations: Named[];
  productMetafields: MetafieldDefinition[];
  variantMetafields: MetafieldDefinition[];
  collections: Named[];
  vendors: string[];
  types: string[];
  tags: string[];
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
  return catalogs
    // App-Kataloge sind die Vertriebskanäle, die haben eigene Spalten.
    .filter((catalog) => catalog.__typename !== "AppCatalog")
    .map((catalog) => ({
      id: catalog.id,
      name: catalog.title,
      priceListId: catalog.priceList?.id ?? null,
      publicationId: catalog.publication?.id ?? null,
    }));
}

async function loadDefinitions(ownerType: string): Promise<MetafieldDefinition[]> {
  const definitions = await loadList<{
    namespace: string;
    key: string;
    name: string;
    type: { name: string };
  }>("metafieldDefinitions", `, ownerType: ${ownerType}`, "{ namespace key name type { name } }");
  return definitions.map((definition) => ({ ...definition, type: definition.type.name }));
}

export async function loadShop(): Promise<Shop> {
  const problems: string[] = [];
  const optional = async <T>(label: string, load: Promise<T[]>): Promise<T[]> => {
    try {
      return await load;
    } catch (error) {
      problems.push(`${label}: ${error instanceof Error ? error.message : String(error)}`);
      return [];
    }
  };

  const [
    { shop },
    channels,
    catalogs,
    locations,
    productMetafields,
    variantMetafields,
    collections,
    vendors,
    types,
    tags,
  ] = await Promise.all([
    adminQuery<{
      shop: { name: string; ianaTimezone: string; primaryDomain: { url: string } };
    }>("{ shop { name ianaTimezone primaryDomain { url } } }"),
    optional("Vertriebskanäle", loadList<Named>("publications", "", "{ id name }")),
    optional("Kataloge", loadCatalogs()),
    optional("Standorte", loadList<Named>("locations", "", "{ id name }")),
    optional("Metafelder", loadDefinitions("PRODUCT")),
    optional("Varianten-Metafelder", loadDefinitions("PRODUCTVARIANT")),
    optional(
      "Kollektionen",
      loadList<{ id: string; title: string }>("collections", ", sortKey: TITLE", "{ id title }"),
    ),
    optional("Hersteller", loadList<string>("productVendors", "", "")),
    optional("Produkttypen", loadList<string>("productTypes", "", "")),
    optional("Tags", loadList<string>("productTags", "", "")),
  ]);

  return {
    name: shop.name,
    url: shop.primaryDomain.url,
    timeZone: shop.ianaTimezone,
    channels,
    catalogs,
    locations,
    productMetafields,
    variantMetafields,
    collections: collections.map(({ id, title }) => ({ id, name: title })),
    vendors: vendors.filter(Boolean),
    types: types.filter(Boolean),
    tags,
    problems,
  };
}
