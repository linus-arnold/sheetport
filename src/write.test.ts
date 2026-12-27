import { beforeEach, expect, test, vi } from "vitest";
import type { Cell } from "./format";
import { setLanguage } from "./i18n";
import type { ExportData, Product, Variant } from "./load";
import { buildPreview } from "./preview";
import { data, product, shop, variant } from "./test-data";
import { writePlan } from "./write";

// biome-ignore lint: Die Nachbildung nimmt beliebige Eingaben der API entgegen.
type Any = any;

const page = <T>(nodes: T[]) => ({ nodes, pageInfo: { hasNextPage: false, endCursor: null } });
const collections = [
  { id: "gid://shopify/Collection/2", handle: "neuheiten", title: "Neuheiten", isSmart: false },
];
const twoOptions = {
  ...shop,
  channels: [...shop.channels, { id: "gid://shopify/Publication/2", name: "POS" }],
};

/**
 * Nachgebauter Shop: wendet Schreibbefehle auf seine Daten an, so wie es die
 * Shopify-Dokumentation beschreibt. Damit lässt sich prüfen, ob nach dem Import
 * wirklich das im Shop steht, was die Vorschau angekündigt hat.
 */
class FakeShop {
  data: ExportData = structuredClone(data);
  calls: { name: string; variables: Any }[] = [];
  private nextId = 1000;

  id = (type: string) => `gid://shopify/${type}/${this.nextId++}`;
  product = (id: string) => this.data.products.find((entry) => entry.id === id)!;
  variants = (id: string) => this.data.variantsByProduct.get(id)!;
  variant = (id: string) =>
    [...this.data.variantsByProduct.values()].flat().find((entry) => entry.id === id)!;

  fetch = async (_: unknown, { body }: { body: string }) => {
    const { query, variables } = JSON.parse(body);
    const name = /(?:query|mutation) (\w+)/.exec(query)![1]!;
    this.calls.push({ name, variables });
    return Response.json({ data: (this as Any)[name](variables) });
  };

  private newVariant(productId: string, options: Any[]): Variant {
    const entry: Variant = {
      ...structuredClone(variant(1)),
      id: this.id("ProductVariant"),
      product: { id: productId },
      position: this.variants(productId).length + 1,
      sku: "",
      price: "0.00",
      selectedOptions: options.map(({ name, value }) => ({ name, value })),
      barcodes: page([]),
      media: page([]),
      metafields: page([]),
    };
    entry.inventoryItem = {
      ...entry.inventoryItem,
      id: this.id("InventoryItem"),
      tracked: false,
      inventoryLevels: page([]),
      measurement: {
        weight: null,
        packedDimensions: { length: 0, width: 0, height: 0, unit: "CENTIMETERS" },
      },
    };
    return entry;
  }

  private applyProduct(target: Any, { media, product: input }: Any) {
    const {
      seo,
      category,
      collectionsToJoin = [],
      productOptions: _,
      id: __,
      redirectNewHandle: ___,
      giftCard,
      ...fields
    } = input;
    Object.assign(target, fields);
    if (giftCard !== undefined) target.isGiftCard = giftCard;
    if (seo) Object.assign(target.seo, seo);
    if (category !== undefined)
      target.category = category && { id: category, name: "", fullName: "" };
    for (const id of collectionsToJoin) {
      target.collections.nodes.push({
        handle: collections.find((entry) => entry.id === id)!.handle,
        ruleSet: null,
      });
    }
    for (const { originalSource, alt = null, mediaContentType } of media) {
      target.media.nodes.push({
        id: this.id("MediaImage"),
        mediaContentType,
        alt,
        image: { url: originalSource, width: 1, height: 1 },
      });
    }
  }

  private productResult(id: string, count: number) {
    return {
      result: {
        product: {
          id,
          variants: { nodes: this.variants(id).slice(0, 1) },
          media: { nodes: this.product(id).media!.nodes.slice(-count) },
        },
        userErrors: [],
      },
    };
  }

  CreateProduct({ mediaCount, ...input }: Any) {
    const id = this.id("Product");
    const target: Product = {
      ...structuredClone(product),
      id,
      handle: "",
      title: "",
      descriptionHtml: "",
      vendor: "Test",
      productType: "",
      tags: [],
      templateSuffix: null,
      seo: { title: null, description: null },
      category: null,
      p0: false,
      c0: false,
      variantsCount: null,
      collections: page([]),
      media: page([]),
      metafields: page([]),
      status: "ACTIVE",
    };
    this.applyProduct(target, input);
    target.handle ||= target.title.toLowerCase();
    this.data.products.push(target);
    this.data.variantsByProduct.set(id, []);
    const options = (input.product.productOptions ?? []).map((option: Any) => ({
      name: option.name,
      value: option.values[0].name,
    }));
    this.variants(id).push(
      this.newVariant(id, options.length ? options : [{ name: "Title", value: "Default Title" }]),
    );
    return this.productResult(id, mediaCount);
  }

  UpdateProduct({ mediaCount, ...input }: Any) {
    this.applyProduct(this.product(input.product.id), input);
    return this.productResult(input.product.id, mediaCount);
  }

  FirstVariant = ({ id }: Any) => ({ productVariant: this.variant(id) });
  MediaStatus = ({ ids }: Any) => ({ nodes: ids.map(() => ({ status: "READY" })) });

  private applyVariant(target: Any, input: Any) {
    const { inventoryItem = {}, optionValues = [], mediaId, barcodes, id: _, ...fields } = input;
    Object.assign(target, fields);
    if (barcodes)
      target.barcodes = page(barcodes.map(({ value, type = null }: Any) => ({ value, type })));
    for (const { optionName, name } of optionValues) {
      const option = target.selectedOptions.find((entry: Any) => entry.name === optionName);
      if (!option) throw new Error(`Option ${optionName} gibt es nicht`);
      option.value = name;
    }
    if (mediaId) {
      const media = this.product(target.product.id).media!.nodes.find(
        (entry) => entry.id === mediaId,
      );
      if (!media) throw new Error(`Bild ${mediaId} gehört nicht zum Produkt`);
      target.media = page([media]);
    }
    const { sku, cost, measurement, ...item } = inventoryItem;
    if (sku !== undefined) target.sku = sku;
    if (cost !== undefined) target.inventoryItem.unitCost = cost && { amount: cost };
    Object.assign(target.inventoryItem.measurement, measurement);
    Object.assign(target.inventoryItem, item);
  }

  UpdateVariants({ variants }: Any) {
    for (const input of variants) this.applyVariant(this.variant(input.id), input);
    return { result: { userErrors: [] } };
  }

  CreateVariants({ productId, variants }: Any) {
    const names = this.variants(productId)[0]!.selectedOptions.map(({ name }) => name);
    const created = variants.map((input: Any) => {
      const entry = this.newVariant(
        productId,
        names.map((name) => ({ name, value: "" })),
      );
      this.variants(productId).push(entry);
      this.applyVariant(entry, input);
      if (entry.selectedOptions.some(({ value }) => !value)) throw new Error("Optionswert fehlt");
      return entry;
    });
    return { result: { productVariants: created, userErrors: [] } };
  }

  private owner = (id: string): Any =>
    id.includes("/Product/") ? this.product(id) : this.variant(id);

  SetMetafields({ metafields }: Any) {
    expect(metafields.length).toBeLessThanOrEqual(25);
    for (const { ownerId, namespace, key, type, value } of metafields) {
      const list = (this.owner(ownerId).metafields ??= page([])).nodes;
      const known = list.find((entry: Any) => entry.namespace === namespace && entry.key === key);
      for (const id of value.match(/gid:[^"]+/g) ?? []) {
        this.data.references.set(id, this.product(id).handle);
      }
      if (known) known.value = value;
      else list.push({ namespace, key, type, value });
    }
    return { result: { userErrors: [] } };
  }

  DeleteMetafields({ metafields }: Any) {
    for (const { ownerId, namespace, key } of metafields) {
      const { metafields: list } = this.owner(ownerId);
      list.nodes = list.nodes.filter(
        (entry: Any) => entry.namespace !== namespace || entry.key !== key,
      );
    }
    return { result: { userErrors: [] } };
  }

  private item = (id: string) =>
    [...this.data.variantsByProduct.values()].flat().find((entry) => entry.inventoryItem.id === id)!
      .inventoryItem;

  StockedAt = ({ id }: Any) => ({ inventoryItem: this.item(id) });

  SetStock({ input }: Any) {
    for (const { inventoryItemId, locationId, quantity, changeFromQuantity } of input.quantities) {
      const level = this.item(inventoryItemId).inventoryLevels!.nodes.find(
        (entry) => entry.location.id === locationId,
      )!;
      const available = level.quantities.find(({ name }) => name === "available")!;
      if (changeFromQuantity !== null && changeFromQuantity !== available.quantity) {
        return { result: { userErrors: [{ message: "Stale" }] } };
      }
      available.quantity = quantity;
    }
    return { result: { userErrors: [] } };
  }

  StockAt({ inventoryItemId, locationId, available }: Any) {
    this.item(inventoryItemId).inventoryLevels!.nodes.push({
      location: { id: locationId, fulfillmentService: null },
      quantities: [{ name: "available", quantity: available }],
    });
    return { result: { userErrors: [] } };
  }

  AltTexts({ productId, media }: Any) {
    for (const { id, alt } of media)
      this.product(productId).media!.nodes.find((entry) => entry.id === id)!.alt = alt;
    return { result: { mediaUserErrors: [] } };
  }

  SortImages({ id, moves }: Any) {
    const { nodes } = this.product(id).media!;
    for (const move of moves) {
      const [entry] = nodes.splice(
        nodes.findIndex((node) => node.id === move.id),
        1,
      );
      nodes.splice(Number(move.newPosition), 0, entry!);
    }
    return { result: { mediaUserErrors: [] } };
  }

  SortVariants({ productId, positions }: Any) {
    const list = this.variants(productId);
    for (const { id, position } of positions) {
      const [entry] = list.splice(
        list.findIndex((node) => node.id === id),
        1,
      );
      list.splice(position - 1, 0, entry!);
    }
    list.forEach((entry, index) => (entry.position = index + 1));
    return { result: { userErrors: [] } };
  }

  private setPublished(id: string, input: Any[], on: boolean) {
    for (const { publicationId } of input) {
      const index = twoOptions.channels.findIndex((channel) => channel.id === publicationId);
      this.product(id)[`p${index}`] = on;
    }
    return { result: { userErrors: [] } };
  }

  Publish = ({ id, input }: Any) => this.setPublished(id, input, true);
  Unpublish = ({ id, input }: Any) => this.setPublished(id, input, false);
}

let fake: FakeShop;

beforeEach(() => {
  setLanguage("en");
  fake = new FakeShop();
  vi.stubGlobal("fetch", fake.fetch);
});

function previewOf(rows: Record<string, Cell>[], verify = false) {
  const headers = [...new Set(rows.flatMap(Object.keys))];
  const table = {
    headers,
    rows: rows.map((row, index) => ({
      number: index + 2,
      cells: headers.map((header) => row[header] ?? null),
    })),
  };
  return buildPreview(table, fake.data, twoOptions, collections, verify);
}

/** Importiert und prüft, dass die Datei danach nichts mehr ändern würde. */
async function importRows(...rows: Record<string, Cell>[]) {
  const { products, ignored } = previewOf(rows);
  expect(products.flatMap(({ errors }) => errors)).toEqual([]);
  expect(ignored).toEqual([]);
  for (const { plan } of products) if (plan) await writePlan(plan);
  for (const { action, changes, items, errors } of previewOf(rows, true).products) {
    expect({ action, changes, items, errors }).toEqual({
      action: "unchanged",
      changes: [],
      items: [],
      errors: [],
    });
  }
  return fake.calls.map(({ name }) => name);
}

const ID = "9576103051593";

test("ändert Produktfelder, Tags, SEO, Kollektion und Kanäle", async () => {
  await importRows({
    ID,
    Handle: "neuer-handle",
    Title: "Neuer Titel",
    "Body HTML": "<p>Neu</p>",
    Vendor: "Andere GmbH",
    Type: "Putz",
    Tags: "b, c",
    "Tags Command": "REPLACE",
    Status: "Draft",
    "Template Suffix": "spezial",
    "Category: ID": "aa-2",
    "Custom Collections": "neuheiten",
    "Metafield: title_tag [string]": "Titel für Google",
    "Metafield: description_tag [string]": "Text",
    "Published: Online Store": "FALSE",
    "Published: POS": "TRUE",
  });
  expect(fake.calls[0]!.variables.product).toMatchObject({
    id: product.id,
    tags: ["b", "c"],
    status: "DRAFT",
    redirectNewHandle: true,
    category: "gid://shopify/TaxonomyCategory/aa-2",
    collectionsToJoin: ["gid://shopify/Collection/2"],
  });
});

test("schreibt nur geänderte Felder", async () => {
  const calls = await importRows({
    ID,
    Title: product.title,
    Vendor: "Neu",
    "Variant ID": "1",
    "Variant Price": 8.5,
  });
  expect(calls).toEqual(["UpdateProduct"]);
  expect(fake.calls[0]!.variables.product).toEqual({ id: product.id, vendor: "Neu" });
});

test("ändert alle Felder einer Variante", async () => {
  await importRows({
    ID,
    "Variant ID": "1",
    "Option1 Name": "Größe",
    "Option1 Value": "1000 g",
    "Variant Price": "9.95",
    "Variant Compare At Price": 12,
    "Variant SKU": "NEU-1",
    "Variant Barcodes": "ean:4006381333931; upc:036000291452",
    "Variant Barcodes Command": "REPLACE",
    "Variant Taxable": false,
    "Variant Inventory Policy": "continue",
    "Variant Inventory Tracker": null,
    "Variant Cost": 4.2,
    "Variant Requires Shipping": false,
    "Variant Weight": 1000,
    "Variant Weight Unit": "g",
    "Variant Packed Length": 10,
    "Variant Packed Width": 20,
    "Variant Packed Height": 5,
    "Variant Packed Dimension Unit": "cm",
    "Variant Country of Origin": "DE",
    "Variant Province of Origin": "BY",
    "Variant HS Code": "321490",
    "Variant Unit Price: Total Measure Value": 1,
    "Variant Unit Price: Total Measure Unit": "kg",
    "Variant Unit Price: Base Measure Value": 1,
    "Variant Unit Price: Base Measure Unit": "kg",
    "Variant Metafield: custom.farbe [single_line_text_field]": "rot",
    "Inventory Available: Lager": 3,
    "Variant Position": 2,
    "Variant Image": "https://cdn/2.png",
  });
  expect(fake.variant("gid://shopify/ProductVariant/1")).toMatchObject({
    price: "9.95",
    position: 2,
  });
});

test("legt Varianten an und setzt Bestand als Korrektur nur einmal", async () => {
  const row = (value: string, extra: Record<string, Cell>) => ({
    ID,
    "Option1 Name": "Größe",
    "Option1 Value": value,
    ...extra,
  });
  await importRows(
    row("1 kg", { "Inventory Available Adjust: Lager": -2 }),
    row("5 kg", {
      "Variant Price": 20,
      "Variant SKU": "005",
      "Inventory Available Adjust: Lager": 4,
    }),
  );
  const stock = fake
    .variants(product.id)
    .map(({ inventoryItem }) => inventoryItem.inventoryLevels!.nodes[0]?.quantities[0]?.quantity);
  expect(stock).toEqual([5, 7, 4]);
});

test("Bilder: neu an erster Stelle, Alternativtext, Bild einer Variante", async () => {
  await importRows(
    {
      ID,
      "Image Src": "https://x/neu.jpg",
      "Image Position": 1,
      "Image Alt Text": "Neu",
      "Variant ID": "1",
      "Variant Image": "https://x/neu.jpg?v=2",
    },
    { ID, "Image Src": "https://cdn/1.png", "Image Position": 2, "Image Alt Text": "Eins" },
  );
  expect(fake.product(product.id).media!.nodes.map(({ image }) => image!.url)).toEqual([
    "https://x/neu.jpg",
    "https://cdn/1.png",
    "https://cdn/2.png",
    "https://cdn/3.png",
  ]);
});

test("Metafelder: Verweis als Handle, Liste, löschen, alter Typname", async () => {
  await importRows({
    ID,
    "Metafield: custom.blatt [file_reference]": null,
    "Metafield: custom.passt_zu [list.product_reference]": "moertel",
    "Metafield: custom.punkte [list.single_line_text_field]": '["a","b"]',
    "Metafield: custom.alt [string]": "x",
  });
  const set = fake.calls.find(({ name }) => name === "SetMetafields")!.variables.metafields;
  expect(set.map(({ type, value }: Any) => [type, value])).toEqual([
    ["list.product_reference", `["${product.id}"]`],
    ["list.single_line_text_field", '["a","b"]'],
    ["single_line_text_field", "x"],
  ]);
});

test("legt ein Produkt mit zwei Optionen an", async () => {
  const row = (size: string, color: string, price: number, extra: Record<string, Cell> = {}) => ({
    Command: "NEW",
    Handle: "neu",
    Title: "Neu",
    Vendor: "V",
    Status: "Draft",
    "Option1 Name": "Größe",
    "Option1 Value": size,
    "Option2 Name": "Farbe",
    "Option2 Value": color,
    "Variant Price": price,
    "Variant SKU": `${size}-${color}`,
    "Inventory Available: Lager": 1,
    "Published: Online Store": false,
    ...extra,
  });
  const calls = await importRows(
    row("1 kg", "rot", 1, { "Image Src": "https://x/a.jpg", "Image Position": 1 }),
    row("1 kg", "blau", 2, { "Image Src": "https://x/b.jpg", "Image Position": 2 }),
    row("5 kg", "rot", 3),
  );
  expect(calls.filter((name) => name === "CreateProduct")).toHaveLength(1);
  const created = fake.data.products.at(-1)!;
  expect(fake.variants(created.id).map(({ sku, price }) => [sku, price])).toEqual([
    ["1 kg-rot", "1"],
    ["1 kg-blau", "2"],
    ["5 kg-rot", "3"],
  ]);
});

test("legt ein Produkt ohne Optionen an", async () => {
  await importRows({
    Title: "Einfach",
    "Variant Price": 5,
    "Variant SKU": "E",
    "Variant Weight": 1,
    "Variant Weight Unit": "kg",
  });
  expect(fake.variants(fake.data.products.at(-1)!.id)).toHaveLength(1);
});

test("inzwischen geänderter Bestand wird nicht überschrieben", async () => {
  const { products } = previewOf([{ ID, "Variant ID": "1", "Inventory Available: Lager": 3 }]);
  fake.variant(
    "gid://shopify/ProductVariant/1",
  ).inventoryItem.inventoryLevels!.nodes[0]!.quantities[0]!.quantity = 6;
  await expect(writePlan(products[0]!.plan!)).rejects.toThrow("Stale");
});

test("Löschen und Ersetzen wird nie geschrieben", () => {
  const image = { ID, "Image Src": "https://cdn/1.png" };
  const rows: Record<string, Cell>[] = [
    { ID, Command: "DELETE" },
    { ID, Command: "REPLACE", Title: "x" },
    { ...image, "Image Command": "DELETE" },
    { ...image, "Image Command": "REPLACE" },
    { ID, "Variant ID": "1", "Variant Command": "DELETE" },
    { ID, "Variant ID": "1", "Variant Command": "REPLACE" },
  ];
  for (const row of rows) {
    const [result] = previewOf([row]).products;
    expect(result!.plan).toBeNull();
    expect(result!.warnings.join()).toContain("not possible yet");
  }
});

test("Unvollständige Angaben fallen schon in der Vorschau auf", () => {
  const errors = (row: Record<string, Cell>) => previewOf([row]).products[0]!.errors.join();
  const one = { ID, "Variant ID": "1" };
  expect(errors({ ...one, "Variant Packed Length": 5 })).toContain("Package dimensions");
  expect(errors({ ...one, "Variant Unit Price: Total Measure Value": 5 })).toContain("unit price");
  expect(errors({ ...one, "Inventory Available: Lager": 1.5 })).toContain("whole number");
  expect(errors({ ID, "Image Src": "bild.png" })).toContain("not a link");
  expect(errors({ ID, "Metafield: custom.x [product_reference]": "fehlt" })).toContain("not found");
  expect(errors({ ID, "Metafield: custom.unbekannt": "x" })).toContain("type");
});
