import { beforeEach, expect, test, vi } from "vitest";
import type { Cell } from "./format";
import { setLanguage } from "./i18n";
import type { ExportData, Product, Variant } from "./load";
import { buildPreview } from "./preview";
import { data, product, shop, variant } from "./test-data";
import { failedMedia, writePlan } from "./write";

// biome-ignore lint: Die Nachbildung nimmt beliebige Eingaben der API entgegen.
type Any = any;

const page = <T>(nodes: T[]) => ({ nodes, pageInfo: { hasNextPage: false, endCursor: null } });
const collections = [
  { id: "gid://shopify/Collection/2", handle: "neuheiten", title: "Neuheiten", isSmart: false },
];
const twoOptions = {
  ...shop,
  channels: [
    ...shop.channels,
    { id: "gid://shopify/Publication/2", name: "POS", localName: "POS" },
  ],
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
    // Was im SEO-Teil fehlt, leert Shopify.
    if (seo) target.seo = { title: null, description: null, ...seo };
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

  private productResult(id: string, withMedia: boolean) {
    return {
      result: {
        product: {
          id,
          variants: { nodes: this.variants(id).slice(0, 1) },
          ...(withMedia && { media: this.product(id).media }),
        },
        userErrors: [],
      },
    };
  }

  CreateProduct({ withMedia, ...input }: Any) {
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
    if (this.data.products.some(({ handle }) => handle === target.handle)) {
      return { result: { product: null, userErrors: [{ message: "Handle taken" }] } };
    }
    this.data.products.push(target);
    this.data.variantsByProduct.set(id, []);
    const options = (input.product.productOptions ?? []).map((option: Any) => ({
      name: option.name,
      value: option.values[0].name,
    }));
    this.variants(id).push(
      this.newVariant(id, options.length ? options : [{ name: "Title", value: "Default Title" }]),
    );
    return this.productResult(id, withMedia);
  }

  ProductByHandle = ({ identifier }: Any) => ({
    product: this.data.products.find(({ handle }) => handle === identifier.handle) ?? null,
  });
  ProductExists = ({ id }: Any) => ({ product: this.product(id) ?? null });
  ProductOptions = ({ id }: Any) => ({
    product: {
      options: this.variants(id)[0]!.selectedOptions.map(({ name }) => ({ id: `o:${name}`, name })),
    },
  });

  RenameOption({ productId, option }: Any) {
    for (const entry of this.variants(productId)) {
      entry.selectedOptions.find(({ name }) => `o:${name}` === option.id)!.name = option.name;
    }
    return { result: { userErrors: [] } };
  }

  CreateOptions({ productId, options }: Any) {
    for (const entry of this.variants(productId)) {
      const kept = entry.selectedOptions.filter(({ value }) => value !== "Default Title");
      const added = options.map(({ name, values }: Any) => ({ name, value: values[0].name }));
      entry.selectedOptions = [...kept, ...added];
    }
    return { result: { userErrors: [] } };
  }

  DeleteVariants({ productId, variantsIds }: Any) {
    const rest = this.variants(productId).filter(({ id }) => !variantsIds.includes(id));
    if (!rest.length) throw new Error("Letzte Variante gelöscht");
    rest.forEach((entry, index) => (entry.position = index + 1));
    this.data.variantsByProduct.set(productId, rest);
    return { result: { userErrors: [] } };
  }

  DeleteImages({ productId, mediaIds }: Any) {
    const { media } = this.product(productId);
    media!.nodes = media!.nodes.filter(({ id }) => !mediaIds.includes(id));
    return { result: { mediaUserErrors: [] } };
  }

  DeleteProduct({ input }: Any) {
    this.data.products = this.data.products.filter(({ id }) => id !== input.id);
    this.data.variantsByProduct.delete(input.id);
    return { result: { userErrors: [] } };
  }

  /** Shopify lehnt zwei Varianten mit denselben Optionen ab. */
  private checkUnique(productId: string) {
    const keys = this.variants(productId).map((entry) => JSON.stringify(entry.selectedOptions));
    if (new Set(keys).size < keys.length) throw new Error("Variante doppelt");
  }

  UpdateProduct({ withMedia, ...input }: Any) {
    this.applyProduct(this.product(input.product.id), input);
    return this.productResult(input.product.id, withMedia);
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

  UpdateVariants({ productId, variants }: Any) {
    for (const input of variants) this.applyVariant(this.variant(input.id), input);
    this.checkUnique(productId);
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
      // Wie bei Shopify: Nachträglich angelegte Varianten zählen von selbst mit, die erste nicht.
      entry.inventoryItem.tracked = true;
      this.applyVariant(entry, input);
      if (entry.selectedOptions.some(({ value }) => !value)) throw new Error("Optionswert fehlt");
      return entry;
    });
    this.checkUnique(productId);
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
    area: "products" as const,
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

/** Produkt ohne Auswahl: eine einzige Standardvariante */
function withoutOptions() {
  const [only] = fake.variants(product.id);
  only!.selectedOptions = [{ name: "Title", value: "Default Title" }];
  fake.data.variantsByProduct.set(product.id, [only!]);
  return only!;
}

const optionsOf = (id = product.id) =>
  fake
    .variants(id)
    .map(({ selectedOptions }) =>
      selectedOptions.map(({ name, value }) => `${name}=${value}`).join(","),
    );

test("benennt eine Option um", async () => {
  const calls = await importRows(
    { ID, "Option1 Name": "Gebindegröße", "Option1 Value": "1 kg" },
    { ID, "Option1 Name": "Gebindegröße", "Option1 Value": "2 kg" },
  );
  expect(calls).toEqual(["ProductOptions", "RenameOption"]);
  expect(optionsOf()).toEqual(["Gebindegröße=1 kg", "Gebindegröße=2 kg"]);
});

test("legt Optionen für ein Produkt ohne Auswahl an, die Standardvariante bleibt erhalten", async () => {
  const { id } = withoutOptions();
  const row = (value: string, price: number) => ({
    ID,
    "Variant ID": "999",
    "Option1 Name": "Gebindegröße",
    "Option1 Value": value,
    "Variant Price": price,
  });
  await importRows(row("1 kg", 3), row("5 kg", 9), row("25 kg", 30));
  expect(optionsOf()).toEqual(["Gebindegröße=1 kg", "Gebindegröße=5 kg", "Gebindegröße=25 kg"]);
  expect(fake.variants(product.id)[0]).toMatchObject({ id, price: "3" });
});

test("die Standardvariante bekommt die Zeile mit ihrer Artikelnummer", async () => {
  const { id } = withoutOptions();
  const row = (value: string, sku: string) => ({
    ID,
    "Option1 Name": "Größe",
    "Option1 Value": value,
    "Variant SKU": sku,
  });
  await importRows(row("5 kg", "neu"), row("1 kg", "001"));
  expect(fake.variant(id).selectedOptions).toEqual([{ name: "Größe", value: "1 kg" }]);
});

test("ergänzt eine zweite Option", async () => {
  const row = (size: string, color: string) => ({
    ID,
    "Option1 Name": "Größe",
    "Option1 Value": size,
    "Option2 Name": "Farbe",
    "Option2 Value": color,
  });
  const rows = [row("1 kg", "rot"), row("1 kg", "blau"), row("2 kg", "rot")];
  expect(previewOf(rows.slice(0, 1)).products[0]!.errors.join()).toContain("all variants");
  await importRows(...rows);
  expect(optionsOf().sort()).toEqual([
    "Größe=1 kg,Farbe=blau",
    "Größe=1 kg,Farbe=rot",
    "Größe=2 kg,Farbe=rot",
  ]);
});

test("löscht ein Produkt, Varianten und Bilder", async () => {
  await importRows({ ID, "Variant ID": "1", "Variant Command": "DELETE" });
  expect(optionsOf()).toEqual(["Größe=2 kg"]);
  await importRows({ ID, "Image Src": "https://cdn/2.png", "Image Command": "DELETE" });
  await importRows({ ID, "Image Src": "https://cdn/3.png", "Image Command": "REPLACE" });
  expect(fake.product(product.id).media!.nodes.map(({ image }) => image!.url)).toEqual([
    "https://cdn/3.png",
  ]);
  await importRows({ ID, Command: "DELETE" });
  expect(fake.data.products).toEqual([]);
});

test("ersetzt alle Varianten, auch wenn keine alte übrig bleibt", async () => {
  await importRows({
    ID,
    "Variant Command": "REPLACE",
    "Option1 Name": "Größe",
    "Option1 Value": "7 kg",
    "Variant Price": 5,
  });
  expect(optionsOf()).toEqual(["Größe=7 kg"]);
});

test("löscht nie die letzte Variante und rät beim Löschen nicht", () => {
  const remove = (id: string) => ({ ID, "Variant ID": id, "Variant Command": "DELETE" });
  const all = previewOf([remove("1"), remove("2")]).products[0]!;
  expect(all.errors.join()).toContain("at least one variant");
  withoutOptions();
  const unknown = previewOf([remove("999")]).products[0]!;
  expect(unknown.action).toBe("error");
});

const replaceRow = {
  ID,
  Command: "REPLACE",
  Title: "Ganz neu",
  "Variant ID": "1",
  "Option1 Name": "Farbe",
  "Option1 Value": "rot",
  "Variant Price": 5,
  "Image Src": "https://cdn/1.png",
};

test("ersetzt ein Produkt: erst neu anlegen, dann das alte löschen", async () => {
  const [result] = previewOf([replaceRow]).products;
  expect(result).toMatchObject({ action: "replace", errors: [] });
  await writePlan(result!.plan!);
  const names = fake.calls.map(({ name }) => name);
  expect(names.indexOf("DeleteProduct")).toBeGreaterThan(names.indexOf("MediaStatus"));
  expect(names.indexOf("MediaStatus")).toBeGreaterThan(names.indexOf("CreateProduct"));
  expect(fake.data.products).toHaveLength(1);
  const [created] = fake.data.products;
  expect(created).toMatchObject({ handle: "moertel", title: "Ganz neu", tags: [] });
  expect(created!.id).not.toBe(product.id);
  expect(optionsOf(created!.id)).toEqual(["Farbe=rot"]);
  const adjust = { ...replaceRow, "Inventory Available Adjust: Lager": 2 };
  fake = new FakeShop();
  expect(previewOf([adjust]).products[0]!.errors.join()).toContain("Adjust");
});

test("misslingt das Ersetzen, bleibt das alte Produkt stehen", async () => {
  const { plan } = previewOf([replaceRow]).products[0]!;
  fake.UpdateVariants = () => ({ result: { userErrors: [{ message: "Nein" }] } }) as Any;
  await expect(writePlan(plan!)).rejects.toThrow("Nein");
  expect(fake.data.products.map(({ id }) => id)).toEqual([product.id]);
});

test("räumt die Kopie weg, auch wenn Shopifys Antwort beim Anlegen fehlt", async () => {
  const { plan } = previewOf([replaceRow]).products[0]!;
  const create = fake.CreateProduct.bind(fake);
  fake.CreateProduct = (variables: Any) => {
    create(variables);
    throw new Error("Antwort fehlt");
  };
  await expect(writePlan(plan!)).rejects.toThrow("Antwort fehlt");
  expect(fake.data.products.map(({ id }) => id)).toEqual([product.id]);
});

test("[IGNORE] bei der Artikelnummer erscheint nicht als Name der Variante", () => {
  withoutOptions();
  const row = { ID, "Variant SKU": "[IGNORE]", "Variant Price": 5 };
  const [item] = previewOf([row]).products[0]!.items;
  expect(item).toMatchObject({ name: "001", changes: [{ header: "Variant Price" }] });
});

test("[IGNORE] in Variantenspalten macht aus einer Bildzeile keine Variante", async () => {
  await importRows(
    { Handle: "neu", Title: "Neu", "Variant Price": 5, "Image Src": "https://x/a.png" },
    { Handle: "neu", "Variant Price": "[IGNORE]", "Image Src": "https://x/b.png" },
  );
  expect(fake.data.products.at(-1)!.media!.nodes).toHaveLength(2);
});

test("Leerzeichen am Rand sind keine Änderung", () => {
  const [entry] = previewOf([{ ID, Title: ` ${product.title} `, Vendor: "Hersteller " }]).products;
  expect(entry!.action).toBe("unchanged");
});

test("findet ein Produkt auch über einen Handle, den Shopify umgewandelt hat", () => {
  fake.data.products[0]!.handle = "grosser-moertel-u";
  const [entry] = previewOf([{ Handle: "Großer Moertel Ü", Vendor: "X" }]).products;
  expect(entry).toMatchObject({ action: "update", changes: [{ header: "Vendor" }] });
});

test("alle Varianten eines neuen Produkts zählen den Bestand gleich", async () => {
  const row = { Handle: "neu", Title: "Neu", "Option1 Name": "Größe" };
  await importRows({ ...row, "Option1 Value": "S" }, { ...row, "Option1 Value": "M" });
  const variants = fake.variants(fake.data.products.at(-1)!.id);
  expect(variants.map(({ inventoryItem }) => inventoryItem.tracked)).toEqual([false, false]);
});

test("eine neue Variante zählt den Bestand wie die vorhandenen", async () => {
  await importRows({ ID, "Option1 Value": "9 kg", "Variant Price": 1 });
  expect(fake.variants(product.id).at(-1)!.inventoryItem.tracked).toBe(true);
});

test("warnt bei Bestand ohne Bestandsverfolgung", () => {
  const row = { Handle: "neu", Title: "Neu", "Inventory Available: Lager": 5 };
  expect(previewOf([row]).products[0]!.warnings).toHaveLength(1);
  const tracked = { ...row, "Variant Inventory Tracker": "shopify" };
  expect(previewOf([tracked]).products[0]!.warnings).toEqual([]);
});

test.each([
  { Title: "X".repeat(256) },
  { "Variant Country of Origin": "XX" },
  { "Metafield: gt.zahl [number_integer]": 1 },
  { "Metafield: custom.zahl [number_integer]": 1.5 },
] as Record<string, Cell>[])(
  "meldet schon in der Vorschau, was Shopify ablehnen würde: %o",
  (row) => {
    const [entry] = previewOf([{ ID, "Variant ID": "1", ...row }]).products;
    expect(entry!.errors).toHaveLength(1);
  },
);

test("meldet Bilder, die Shopify nicht laden konnte", async () => {
  fake.MediaStatus = ({ ids }: Any) => ({
    nodes: ids.map((id: string) => ({ status: id === "b" ? "FAILED" : "READY" })),
  });
  expect(await failedMedia(["a", "b"])).toEqual(new Set(["b"]));
});

test("reißt beim Löschen des alten Produkts die Verbindung ab, bleibt das neue", async () => {
  const { plan } = previewOf([replaceRow]).products[0]!;
  const remove = fake.DeleteProduct.bind(fake);
  fake.DeleteProduct = (variables: Any) => {
    remove(variables);
    throw new Error("Verbindung weg");
  };
  await writePlan(plan!);
  expect(fake.data.products).toMatchObject([{ title: "Ganz neu", handle: "moertel" }]);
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

test("Nur der SEO-Titel in der Datei lässt die SEO-Beschreibung stehen", async () => {
  await importRows({ ID, "Metafield: description_tag [string]": "Text" });
  await importRows({ ID, "Metafield: title_tag [string]": "Neu" });
  expect(fake.data.products[0]!.seo).toEqual({ title: "Neu", description: "Text" });
});
