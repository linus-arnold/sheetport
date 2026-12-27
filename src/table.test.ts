import { expect, test } from "vitest";
import { columnGroups } from "./columns";
import { toCsv, toExcel } from "./file";
import { setLanguage } from "./i18n";
import type { Connection, ExportData, Product, Variant } from "./load";
import type { Shop } from "./shop";
import { buildTable } from "./table";

const list = <T>(...nodes: T[]): Connection<T> => ({
  nodes,
  pageInfo: { hasNextPage: false, endCursor: null },
});

const shop: Shop = {
  name: "Test",
  url: "https://example.com",
  timeZone: "Europe/Berlin",
  channels: [{ id: "gid://shopify/Publication/1", name: "Online Store" }],
  catalogs: [{ id: "k", name: "Schweiz", priceListId: "pl", publicationId: "pub" }],
  locations: [{ id: "gid://shopify/Location/1", name: "Lager", isFulfillmentService: false }],
  productMetafields: [{ namespace: "custom", key: "blatt", name: "Blatt", type: "file_reference" }],
  variantMetafields: [],
  productCount: 1,
  variantCount: 2,
  problems: [],
};

const variant = (position: number): Variant => ({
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

const product: Product = {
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
    { namespace: "custom", key: "blatt", type: "file_reference", value: "gid://shopify/GenericFile/5" },
    { namespace: "alt.app", key: "x", type: "number_integer", value: "3" },
    { namespace: "global", key: "title_tag", type: "string", value: "SEO" },
  ),
};

const data: ExportData = {
  products: [product],
  variantsByProduct: new Map([[product.id, [variant(1), variant(2)]]]),
  prices: new Map([
    ["pl", new Map([[variant(2).id, { price: "9.90", compareAtPrice: null }]])],
  ]),
  references: new Map([["gid://shopify/GenericFile/5", "blatt.pdf"]]),
};

const table = buildTable(
  columnGroups(shop).flatMap((group) => group.columns),
  data,
  shop,
);

const column = (header: string) => {
  const index = table.headers.indexOf(header);
  expect(index, header).toBeGreaterThanOrEqual(0);
  return table.rows.map((row) => row[index]);
};

test("Bilder und Varianten teilen sich die Zeilen", () => {
  expect(column("Row #")).toEqual([1, 2, 3]);
  expect(column("Top Row")).toEqual([true, null, null]);
  expect(column("Image Position")).toEqual([1, 2, 3]);
  expect(column("Variant ID")).toEqual(["1", "2", null]);
  expect(column("ID")).toEqual(Array(3).fill("9576103051593"));
  expect(column("Body HTML")).toEqual(["<p>Text</p>", null, null]);
});

test("Werte haben das Format von Matrixify", () => {
  expect(column("Created At")[0]).toBe("2025-05-27 15:33:51 +0200");
  expect(column("Updated At")[0]).toBe("2025-11-12 05:46:29 +0100");
  expect(column("Status")[0]).toBe("Active");
  expect(column("Category: ID")[0]).toBe("aa-1");
  expect(column("URL")[0]).toBe("https://example.com/products/moertel");
  expect(column("Collections")[0]).toBe("manuell, automatisch");
  expect(column("Custom Collections")[0]).toBe("manuell");
  expect(column("Smart Collections")[0]).toBe("automatisch");
  expect(column("Published: Online Store")[0]).toBe(true);
  expect(column("Variant Barcodes")[0]).toBe("ean:40\\:1; abc");
  expect(column("Variant SKU")[0]).toBe("001");
  expect(column("Variant Price")[0]).toBe(8.5);
  expect(column("Variant Inventory Qty")[0]).toBe(0);
  expect(column("Variant Fulfillment Service")[0]).toBe("manual");
  expect(column("Variant Weight Unit")[0]).toBe("kg");
  expect(column("Variant Packed Length")[0]).toBeNull();
  expect(column("Inventory Available: Lager")[0]).toBe(7);
  expect(column("Included / Schweiz")).toEqual([true, null, null]);
  expect(column("Price / Schweiz")).toEqual([null, 9.9, null]);
});

test("Metafelder: Verweise als Name, undefinierte als eigene Spalte, SEO nicht doppelt", () => {
  expect(column("Metafield: custom.blatt [file_reference]")[0]).toBe("blatt.pdf");
  expect(column("Metafield: alt\\.app.x [number_integer]")[0]).toBe("3");
  expect(table.headers.filter((header) => header.includes("title_tag"))).toHaveLength(1);
  expect(table.headers.some((header) => header.includes("*"))).toBe(false);
  expect(new Set(table.headers).size).toBe(table.headers.length);
});

test("CSV maskiert Anführungszeichen und beginnt mit BOM", async () => {
  const bytes = new Uint8Array(await toCsv(table).arrayBuffer());
  expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
  expect(new TextDecoder().decode(bytes)).toContain('"Mörtel ""fein"""');
});

test("Excel lehnt zu lange Texte ab, statt sie zu kürzen", () => {
  expect(() =>
    toExcel({ headers: ["Body HTML"], rows: [["x".repeat(32_768)]], productCount: 1 }),
  ).toThrow("Body HTML");
});

test("Auswahl ist übersetzt, die Datei bleibt englisch", () => {
  const labels = () => {
    const columns = columnGroups(shop).flatMap((group) => group.columns);
    return new Map(columns.map((column) => [column.header, column.label]));
  };
  setLanguage("en");
  const english = labels();
  setLanguage("de");
  const german = labels();
  expect([...german.keys()]).toEqual([...english.keys()]);
  expect(german.get("Title")).toBe("Titel");
  expect(german.get("Published: Online Store")).toBe("Veröffentlicht: Online Store");
  expect(german.get("Price / Schweiz")).toBe("Preis / Schweiz");
  const sameInBoth = ["ID", "Tags", "Status"];
  const untranslated = [...german].filter(
    ([header, label]) => label === english.get(header) && !header.includes("custom."),
  );
  expect(untranslated.map(([header]) => header)).toEqual(sameInBoth);
});
