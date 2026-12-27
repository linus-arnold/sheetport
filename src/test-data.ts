/** Erfundener Shop für die Tests */
import type { Connection, ExportData, Product, Variant } from "./load";
import type { Shop } from "./shop";

export const list = <T>(...nodes: T[]): Connection<T> => ({
  nodes,
  pageInfo: { hasNextPage: false, endCursor: null },
});

export const shop: Shop = {
  id: "gid://shopify/Shop/1",
  name: "Test",
  url: "https://example.com",
  timeZone: "Europe/Berlin",
  currency: "EUR",
  channels: [{ id: "gid://shopify/Publication/1", name: "Online Store", localName: "Onlineshop" }],
  catalogs: [{ id: "k", name: "Schweiz", priceListId: "pl", publicationId: "pub" }],
  locations: [{ id: "gid://shopify/Location/1", name: "Lager", isFulfillmentService: false }],
  productMetafields: [
    {
      id: "gid://shopify/MetafieldDefinition/1",
      namespace: "custom",
      key: "blatt",
      name: "Blatt",
      type: "file_reference",
    },
  ],
  variantMetafields: [],
  collectionMetafields: [],
  productCount: 1,
  variantCount: 2,
  collectionCount: 0,
  appId: "gid://shopify/App/1",
  canWrite: true,
  problems: [],
};

export const variant = (position: number): Variant => ({
  id: `gid://shopify/ProductVariant/${position}`,
  product: { id: "gid://shopify/Product/9576103051593" },
  position,
  sku: `00${position}`,
  price: "8.50",
  compareAtPrice: null,
  taxable: true,
  inventoryPolicy: "DENY",
  inventoryQuantity: 0,
  selectedOptions: [{ name: "Größe", value: `${position} kg` }],
  unitPrice: null,
  unitPriceMeasurement: null,
  inventoryItem: {
    id: `gid://shopify/InventoryItem/${position}`,
    tracked: true,
    requiresShipping: true,
    unitCost: null,
    countryCodeOfOrigin: null,
    provinceCodeOfOrigin: null,
    harmonizedSystemCode: null,
    measurement: {
      weight: { value: 1.5, unit: "KILOGRAMS" },
      packedDimensions: { length: 0, width: 0, height: 0, unit: "CENTIMETERS" },
    },
    inventoryLevels: list({
      location: { id: "gid://shopify/Location/1", fulfillmentService: null },
      quantities: [{ name: "available", quantity: 7 }],
    }),
  },
  barcodes: list({ type: "EAN", value: "40:1" }, { type: null, value: "abc" }),
});

export const product: Product = {
  id: "gid://shopify/Product/9576103051593",
  handle: "moertel",
  title: 'Mörtel "fein"',
  descriptionHtml: "<p>Text</p>",
  vendor: "Hersteller",
  productType: "",
  tags: ["a", "b"],
  createdAt: "2025-05-27T13:33:51Z",
  updatedAt: "2025-11-12T04:46:29Z",
  status: "ACTIVE",
  templateSuffix: null,
  isGiftCard: false,
  onlineStoreUrl: null,
  totalInventory: 7,
  seo: { title: "SEO", description: null },
  category: { id: "gid://shopify/TaxonomyCategory/aa-1", name: "Kleidung", fullName: "A > B" },
  variantsCount: { count: 2 },
  c0: true,
  p0: true,
  collections: list(
    { handle: "manuell", ruleSet: null },
    { handle: "automatisch", ruleSet: { appliedDisjunctively: false } },
  ),
  media: list(
    ...[1, 2, 3].map((n) => ({
      id: `gid://shopify/MediaImage/${n}`,
      mediaContentType: "IMAGE",
      alt: null,
      image: { url: `https://cdn/${n}.png`, width: 10, height: 20 },
    })),
  ),
  resourcePublicationsV2: list({
    isPublished: true,
    publishDate: "2025-01-01T00:00:00Z",
    publication: { id: "gid://shopify/Publication/1" },
  }),
  metafields: list(
    {
      namespace: "custom",
      key: "blatt",
      type: "file_reference",
      value: "gid://shopify/GenericFile/5",
    },
    { namespace: "alt.app", key: "x", type: "number_integer", value: "3" },
    { namespace: "global", key: "title_tag", type: "string", value: "SEO" },
  ),
};

export const data: ExportData = {
  products: [product],
  variantsByProduct: new Map([[product.id, [variant(1), variant(2)]]]),
  prices: new Map([["pl", new Map([[variant(2).id, { price: "9.90", compareAtPrice: null }]])]]),
  references: new Map([["gid://shopify/GenericFile/5", "blatt.pdf"]]),
};
