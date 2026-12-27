import { beforeEach, expect, test, vi } from "vitest";
import { AREAS, withStandardHeaders, writeEntry } from "./area";
import { collectionGroups } from "./collection-columns";
import { arrange } from "./collection-plan";
import { toCsv, toExcel } from "./file";
import type { Filter } from "./filter";
import type { Cell } from "./format";
import { setLanguage } from "./i18n";
import { readTable } from "./read-file";
import type { Shop } from "./shop";
import { shop as baseShop } from "./test-data";

// biome-ignore lint: Die Nachbildung nimmt beliebige Eingaben der API entgegen.
type Any = any;

const page = (nodes: Any[]) => ({ nodes, pageInfo: { hasNextPage: false, endCursor: null } });
const gid = (type: string, id: number | string) => `gid://shopify/${type}/${id}`;

const shop: Shop = {
  ...baseShop,
  collectionCount: 2,
  productMetafields: [
    {
      id: gid("MetafieldDefinition", 7),
      namespace: "custom",
      key: "farbe",
      name: "Farbe",
      type: "single_line_text_field",
    },
  ],
};

const PRODUCTS = ["apfel", "birne", "kirsche", "pflaume"];
const VARIANTS = PRODUCTS.flatMap((_, product) =>
  ["Klein", "Groß"].map((title, index) => ({
    id: gid("ProductVariant", product * 10 + index),
    title,
    product: { id: gid("Product", product + 1) },
  })),
);
const productRef = (id: string) => ({ id, handle: PRODUCTS[Number(id.split("/").pop()) - 1]! });

/** Nachgebauter Shop; er nimmt und verweigert dasselbe wie das echte Shopify im Testshop. */
class FakeShop {
  collections: Any[] = [];
  calls: { name: string; variables: Any }[] = [];
  private nextId = 100;

  private id = (type: string) => gid(type, this.nextId++);
  find = (handle: string) => this.collections.find((entry) => entry.handle === handle);
  private byId = (id: string) => this.collections.find((entry) => entry.id === id);
  names = () => this.calls.map(({ name }) => name).filter((name) => !/^(Page|Order)$/.test(name));

  fetch = async (_: unknown, { body }: { body: string }) => {
    const { query, variables } = JSON.parse(body);
    const name = /(?:query|mutation) (\w+)/.exec(query)![1]!;
    if (name !== "Page") this.calls.push({ name, variables });
    try {
      return Response.json({ data: structuredClone((this as Any)[name](variables, query)) });
    } catch (error) {
      return Response.json({
        data: { result: { userErrors: [{ message: (error as Error).message }] } },
      });
    }
  };

  Page(_: Any, query: string) {
    const field = /list: (\w+)\(/.exec(query)![1];
    if (field === "products") {
      return { list: page(PRODUCTS.map((_, index) => productRef(gid("Product", index + 1)))) };
    }
    if (field === "productVariants") return { list: page(VARIANTS) };
    return { list: page(this.collections) };
  }

  VariantTitles = ({ ids }: Any) => ({ nodes: VARIANTS.filter(({ id }) => ids.includes(id)) });
  Order = ({ id }: Any) => ({
    collection: { products: page(this.byId(id).order.map(productRef)) },
  });
  CollectionExists = ({ id }: Any) => ({ collection: this.byId(id) ? { id } : null });
  CollectionByHandle = ({ identifier }: Any) => ({
    collection: this.find(identifier.handle) ?? null,
  });

  private condition(side: string, input: Any) {
    const [[key, { relation, matchType, definitionId, value, values }]] = Object.entries<Any>(
      input,
    ) as Any;
    const type = key[0].toUpperCase() + key.slice(1);
    const read =
      type === "ProductCategory"
        ? values.map(({ categoryId, includeDescendants }: Any) => ({
            category: { id: categoryId },
            includeDescendants,
          }))
        : type === "Collection"
          ? values.map((id: string) => ({ handle: this.byId(id).handle }))
          : (values ?? value ?? null);
    const fixed: Any = {
      EQUALS: "ANY",
      STARTS_WITH: "ANY",
      NOT_EQUALS: "ALL",
      DOES_NOT_CONTAIN: "ALL",
    };
    if (matchType && matchType !== (fixed[relation] ?? matchType)) throw new Error("Match type");
    const node: Any = {
      __typename: `CollectionSource${side}Condition${type}`,
      id: this.id(type),
      matchType,
    };
    // Jede Bedingung hat in der Abfrage eigene Namen, hier passt immer der richtige.
    for (let index = 0; index < 20; index++)
      Object.assign(node, { [`r${index}`]: relation, [`v${index}`]: read });
    if (definitionId) node.definition = { namespace: "custom", key: "farbe", ownerType: "PRODUCT" };
    return node;
  }

  private side(side: "Inclusion" | "Exclusion", target: Any, input: Any = {}) {
    if (input.matchType) target.matchType = input.matchType;
    const gone = input.conditionsToDelete ?? [];
    target.conditions = [
      ...target.conditions.filter(({ id }: Any) => !gone.includes(id)),
      ...(input.conditions ?? input.conditionsToCreate ?? []).map((entry: Any) =>
        this.condition(side, entry),
      ),
    ];
    for (const { productId, variantIds } of input.selections ?? input.selectionsToAdd ?? []) {
      const known = target.selections.nodes.find((entry: Any) => entry.product.id === productId);
      if (known) known.variantIds.push(...variantIds);
      else
        target.selections.nodes.push({
          product: productRef(productId),
          variantIds: variantIds ?? null,
        });
    }
    for (const { productId, variantIds } of input.selectionsToRemove ?? []) {
      const known = target.selections.nodes.find((entry: Any) => entry.product.id === productId);
      known.variantIds = variantIds
        ? known.variantIds.filter((id: string) => !variantIds.includes(id))
        : null;
      if (!known.variantIds?.length)
        target.selections.nodes.splice(target.selections.nodes.indexOf(known), 1);
    }
  }

  private fill(source: Any, { title, description, inclusion, exclusion }: Any) {
    if (title !== undefined) source.title = title;
    if (description !== undefined) source.description = description || null;
    this.side("Inclusion", source.inclusion, inclusion);
    this.side("Exclusion", source.exclusion, exclusion);
    const { conditions, selections } = source.inclusion;
    if (!conditions.length && !selections.nodes.length) throw new Error("Quelle ohne Inhalt");
    const missing = selections.nodes.some(({ variantIds }: Any) => !variantIds);
    if (source.targetType === "VARIANTS" && missing) throw new Error("variantIds is required");
  }

  private newSource({ source, subCollections }: Any) {
    if (subCollections) {
      const { title, description = null, collectionIds } = subCollections;
      const collections = collectionIds.map((id: string) => ({ id, handle: this.byId(id).handle }));
      return {
        __typename: "CollectionSubCollectionsSource",
        id: this.id("Sub"),
        title,
        description,
        app: { id: shop.appId },
        collections,
      };
    }
    const empty = () => ({ matchType: null, conditions: [], selections: page([]) });
    const created = {
      __typename: "CollectionConditionsSource",
      id: this.id("Source"),
      description: null,
      app: { id: shop.appId },
      shareable: false,
      targetType: source.targetType,
      inclusion: empty(),
      exclusion: { ...empty(), matchType: "ALL" },
    };
    this.fill(created, source);
    return created;
  }

  private apply(target: Any, input: Any) {
    const {
      sources = [],
      sourcesToCreate = [],
      sourcesToDelete = [],
      sourcesToUpdate = [],
      seo,
      image,
      id: _,
      redirectNewHandle: __,
      ...fields
    } = input;
    // Was im SEO-Teil fehlt, leert Shopify. `null` übergeht es bei Texten.
    if (seo) target.seo = { title: seo.title || null, description: seo.description || null };
    if (image !== undefined)
      target.image = image && {
        width: 1,
        height: 1,
        ...target.image,
        ...(image.src && { url: `https://cdn/${image.src.split("/").pop()}` }),
        altText: image.altText,
      };
    for (const [key, value] of Object.entries(fields)) if (value !== null) target[key] = value;
    target.sources = target.sources.filter(({ id }: Any) => !sourcesToDelete.includes(id));
    for (const { condition, subCollections } of sourcesToUpdate) {
      const { id } = condition ?? subCollections;
      const source = target.sources.find((entry: Any) => entry.id === id);
      if (condition) this.fill(source, condition);
      else
        source.collections = subCollections.collectionIds.map((entry: string) => ({
          id: entry,
          handle: this.byId(entry).handle,
        }));
    }
    target.sources.push(
      ...[...sources, ...sourcesToCreate].map((entry: Any) => this.newSource(entry)),
    );
    // Wie im echten Shop hängen neue Produkte hinten an.
    const members = target.sources.flatMap(
      (source: Any) =>
        source.inclusion?.selections.nodes.map((entry: Any) => entry.product.id) ?? [],
    );
    target.order = [
      ...new Set([...target.order.filter((id: string) => members.includes(id)), ...members]),
    ];
  }

  CreateCollection({ collection }: Any) {
    const target: Any = {
      id: this.id("Collection"),
      handle: collection.title.toLowerCase(),
      descriptionHtml: "",
      sortOrder: "BEST_SELLING",
      templateSuffix: null,
      updatedAt: "2026-01-01T00:00:00Z",
      seo: { title: null, description: null },
      image: null,
      productsCount: { count: 0 },
      metafields: page([]),
      p0: false,
      sources: [],
      order: [],
    };
    if (this.find(collection.handle)) throw new Error("Handle has already been taken");
    this.apply(target, collection);
    this.collections.push(target);
    return { result: { collection: target, userErrors: [] } };
  }

  UpdateCollection({ collection }: Any) {
    const target = this.byId(collection.id);
    this.apply(target, collection);
    return { result: { collection: target, job: { id: "job", done: false }, userErrors: [] } };
  }

  JobStatus = () => ({ job: { done: true } });

  DeleteCollection({ input }: Any) {
    this.collections = this.collections.filter(({ id }) => id !== input.id);
    return { result: { userErrors: [] } };
  }

  SortCollection({ id, operation }: Any) {
    const { productIds, at } = operation.toPosition;
    const target = this.byId(id);
    const others = target.order.filter((entry: string) => !productIds.includes(entry));
    others.splice(at.index, 0, ...productIds);
    target.order = others;
    return { result: { job: null, userErrors: [] } };
  }

  Publish = ({ id }: Any) => this.publish(id, true);
  Unpublish = ({ id }: Any) => this.publish(id, false);
  private publish(id: string, on: boolean) {
    this.byId(id).p0 = on;
    return { result: { userErrors: [] } };
  }

  SetMetafields({ metafields }: Any) {
    for (const { ownerId, ...field } of metafields) this.byId(ownerId).metafields.nodes.push(field);
    return { result: { userErrors: [] } };
  }
}

let fake: FakeShop;

beforeEach(() => {
  setLanguage("de");
  fake = new FakeShop();
  vi.stubGlobal("fetch", fake.fetch);
  // Auf Hintergrundaufgaben von Shopify muss der Test nicht wirklich warten.
  const { setTimeout } = globalThis;
  vi.stubGlobal("setTimeout", (callback: () => void) => setTimeout(callback, 0));
});

type Rows = Record<string, Cell>[];

async function open(rows: Rows) {
  const headers = [...new Set(rows.flatMap(Object.keys))];
  const cells = rows.map((row) => headers.map((header) => row[header] ?? null));
  const table = await readTable(toCsv({ headers, rows: cells }), "collections");
  return AREAS.collections.open(table, shop, () => {});
}

const previewOf = async (...rows: Rows) => {
  const { products } = (await open(rows)).preview();
  expect(products).toHaveLength(1);
  return products[0]!;
};

/** Importiert und prüft, dass die Datei danach nichts mehr ändern würde. */
async function importRows(...rows: Rows) {
  const opened = await open(rows);
  const { products, ignored } = opened.preview();
  expect(products.flatMap(({ errors }) => errors)).toEqual([]);
  expect(ignored).toEqual([]);
  for (const { plan } of products) if (plan) await writeEntry(plan);
  for (const { action, changes, items, errors } of (await opened.verify()).products) {
    expect({ action, changes, items, errors }).toEqual({
      action: "unchanged",
      changes: [],
      items: [],
      errors: [],
    });
  }
  return products;
}

const allHeaders = () =>
  collectionGroups(shop).flatMap(({ columns }) => columns.map(({ header }) => header));
const exportAll = (filters: Filter[] = []) =>
  AREAS.collections.export(allHeaders(), filters, shop, () => {});

const pick = (value: string, more: Record<string, Cell> = {}) => ({
  Handle: "obst",
  "Condition: Field": "Manual Selection",
  "Condition: Value": value,
  ...more,
});
const rule = (field: string, relation: string, value: Cell, more: Record<string, Cell> = {}) => ({
  Handle: "obst",
  "Condition: Field": field,
  "Condition: Relation": relation,
  "Condition: Value": value,
  ...more,
});
const itemsOf = ({ items }: { items: { action: string; name: string }[] }) =>
  items.map(({ action, name }) => [action, name]);

test("Jede Art von Bedingung kommt an und exportiert sich so, dass nichts mehr zu ändern ist", async () => {
  const exclude = { "Inclusion: Type": "Exclude" };
  await importRows({ Handle: "andere", Title: "Andere" });
  await importRows(
    rule("Tag", "Includes", "rot, hell\\, matt", {
      Title: "Obst",
      "Condition: Match": "OR",
      "Inclusion: Match": "any condition",
    }),
    rule("Title", "Does not contain", "alt"),
    rule("Status", "Equals", "active"),
    rule("Category", "Equals", "aa-1 | Kleidung"),
    rule("Category with Subcategories", "Does not equal", "sg-4"),
    rule("Price", "Greater than", 10),
    rule("Compare at price", "Is not empty", null),
    rule("Inventory stock", "Less than", 3),
    rule("Weight", "Greater than", "2.5kg"),
    rule("Metafield: custom.farbe", "Includes", "rot"),
    rule("Vendor", "Contains", "xyz", exclude),
    pick("birne", exclude),
    rule("Price", "Less than", 5, { "Source: Title": "Ohne" }),
    rule("Collection", "Equals", "andere", { "Source: Title": "Ohne", ...exclude }),
  );
  const [source] = fake.find("obst").sources;
  expect(source.inclusion.matchType).toBe("ANY");
  const create = fake.calls.filter(({ name }) => name === "CreateCollection")[1]!;
  expect(create.variables.collection.sources[0].source.inclusion.conditions).toEqual([
    { productTag: { relation: "TAGGED_WITH", matchType: "ANY", values: ["rot", "hell, matt"] } },
    { productTitle: { relation: "DOES_NOT_CONTAIN", matchType: "ALL", values: ["alt"] } },
    { productStatus: { relation: "EQUALS", matchType: "ANY", values: ["ACTIVE"] } },
    {
      productCategory: {
        relation: "EQUALS",
        matchType: "ANY",
        values: [{ categoryId: gid("TaxonomyCategory", "aa-1"), includeDescendants: false }],
      },
    },
    {
      productCategory: {
        relation: "NOT_EQUALS",
        matchType: "ALL",
        values: [{ categoryId: gid("TaxonomyCategory", "sg-4"), includeDescendants: true }],
      },
    },
    {
      variantPrice: { relation: "GREATER_THAN", value: { amount: "10.00", currencyCode: "EUR" } },
    },
    { variantCompareAtPrice: { relation: "IS_SET" } },
    { variantInventory: { relation: "LESS_THAN", value: 3 } },
    { variantWeight: { relation: "GREATER_THAN", value: { value: 2.5, unit: "KILOGRAMS" } } },
    {
      metafieldString: {
        definitionId: gid("MetafieldDefinition", 7),
        relation: "EQUALS",
        matchType: "ANY",
        values: ["rot"],
      },
    },
  ]);

  const table = await exportAll();
  expect(table.productCount).toBe(2);
  const reread = await readTable(await toExcel(table, "Collections"));
  expect(reread.area).toBe("collections");
  const { products, unknown } = (await AREAS.collections.open(reread, shop, () => {})).preview();
  expect(unknown).toEqual([]);
  expect(products.map(({ action, errors, warnings }) => [action, errors, warnings])).toEqual([
    ["unchanged", [], []],
    ["unchanged", [], []],
  ]);
});

test("Felder, SEO, Bild und Kanäle: ändern, leeren und stehen lassen", async () => {
  await importRows({
    Handle: "obst",
    Title: "Obst",
    "Body HTML": "<p>x</p>",
    "Sort Order": "Price Descending",
    "Template Suffix": "breit",
    "Image Src": "https://bilder.de/obst.png",
    "Image Alt Text": "Schale",
    "Metafield: title_tag [string]": "A",
    "Metafield: description_tag [string]": "B",
    "Published: Online Store": true,
    "Metafield: custom.note [single_line_text_field]": "gut",
  });
  const [change] = await importRows({
    Handle: "obst",
    "Metafield: title_tag [string]": "Neu",
    "Body HTML": "",
    "Template Suffix": "",
    "Published: Online Store": false,
    "Sort Order": "",
  });
  expect(change!.changes.map(({ label, before, after }) => [label, before, after])).toEqual([
    ["SEO-Titel", "A", "Neu"],
    ["Beschreibung (HTML)", "<p>x</p>", null],
    ["Theme-Vorlage", "breit", null],
    ["Veröffentlicht: Online Store", true, "FALSE"],
  ]);
  expect(fake.find("obst")).toMatchObject({
    seo: { title: "Neu", description: "B" },
    descriptionHtml: "",
    templateSuffix: "",
    sortOrder: "PRICE_DESC",
    image: { url: "https://cdn/obst.png", altText: "Schale" },
    p0: false,
  });
  await importRows({ Handle: "obst", "Image Src": "https://bilder.de/neu.png" });
  expect(fake.find("obst").image).toMatchObject({ url: "https://cdn/neu.png", altText: "Schale" });
  await importRows({ Handle: "obst", "Image Src": "" });
  expect(fake.find("obst").image).toBeNull();
});

test("Produkte von Hand: hinzufügen, entfernen und sortieren", async () => {
  await importRows(
    pick("apfel", {
      Title: "Obst",
      "Sort Order": "Manual",
      "Sort: Position": 3,
      "Sort: Product Handle": "apfel",
    }),
    pick("birne", { "Sort: Position": 1, "Sort: Product Handle": "birne" }),
    pick("kirsche"),
  );
  const order = () => fake.find("obst").order.map((id: string) => productRef(id).handle);
  expect(order()).toEqual(["birne", "kirsche", "apfel"]);

  const [change] = await importRows(
    pick("birne", { "Condition: Command": "DELETE" }),
    pick("pflaume", { "Sort: Position": 1, "Sort: Product Handle": "pflaume" }),
  );
  expect(itemsOf(change!)).toEqual([
    ["delete", "birne"],
    ["create", "pflaume"],
  ]);
  expect(order()).toEqual(["pflaume", "kirsche", "apfel"]);
  expect(change!.changes.at(-1)).toMatchObject({
    before: "birne, kirsche, apfel",
    after: "pflaume, kirsche, apfel",
  });

  // Nur ein Produkt wegzunehmen ist keine neue Reihenfolge.
  const removal = await previewOf(
    pick("pflaume", { "Condition: Command": "DELETE" }),
    pick("kirsche", { "Sort: Position": 1, "Sort: Product Handle": "kirsche" }),
  );
  expect(removal.changes).toEqual([]);

  const missing = await previewOf(pick("gurke"));
  expect(missing.action).toBe("unchanged");
  expect(missing.warnings).toEqual(["Das Produkt „gurke“ gibt es nicht, es wird ausgelassen"]);
});

test("Eine Quelle ohne Inhalt lehnt Shopify ab, darum wird sie gelöscht", async () => {
  await importRows(pick("apfel", { Title: "Obst" }));
  await importRows(pick("apfel", { "Condition: Command": "DELETE" }));
  expect(fake.find("obst").sources).toEqual([]);
});

test("MERGE ergänzt und warnt vor doppelten Bedingungen, REPLACE lässt nur die Datei übrig", async () => {
  await importRows(rule("Price", "Less than", 10, { Title: "Obst" }), pick("apfel"));
  const merged = await previewOf(rule("Price", "Less than", 20));
  expect(itemsOf(merged)).toEqual([["create", "Preis kleiner als 20.00"]]);
  expect(merged.warnings[0]).toContain("Preis kleiner als 10.00");

  const [replaced] = await importRows(
    rule("Price", "Less than", 20, { "Source: Command": "REPLACE" }),
  );
  expect(itemsOf(replaced!)).toEqual([
    ["delete", "Preis kleiner als 10.00"],
    ["create", "Preis kleiner als 20.00"],
    ["delete", "apfel"],
  ]);
  const [{ inclusion }] = fake.find("obst").sources;
  expect([inclusion.conditions.length, inclusion.selections.nodes.length]).toEqual([1, 0]);

  // Eine Lücke in der Datei darf nichts aus der Kollektion werfen.
  const risky = await previewOf(pick("gurke", { "Source: Command": "REPLACE" }));
  expect(risky).toMatchObject({ action: "error", plan: null });
});

test("Quellen mit Varianten und mit anderen Kollektionen", async () => {
  await importRows({ Handle: "eins", Title: "Eins" }, { Handle: "zwei", Title: "Zwei" });
  const variants = { "Source: Type": "Variants" };
  const sub = { "Source: Type": "Collections", "Source: Title": "Unter" };
  await importRows(
    pick("apfel | Klein", { Title: "Obst", ...variants }),
    pick("birne", variants),
    pick("eins, zwei", sub),
  );
  expect(fake.find("obst").sources[0].inclusion.selections.nodes).toEqual([
    { product: productRef(gid("Product", 1)), variantIds: [gid("ProductVariant", 0)] },
    {
      product: productRef(gid("Product", 2)),
      variantIds: [gid("ProductVariant", 10), gid("ProductVariant", 11)],
    },
  ]);
  const table = await exportAll();
  const value = table.headers.indexOf("Condition: Value");
  expect(table.rows.map((row) => row[value]).filter(Boolean)).toEqual([
    "apfel | Klein",
    "birne | Klein",
    "birne | Groß",
    "eins",
    "zwei",
  ]);
  await importRows(pick("eins", { ...sub, "Condition: Command": "DELETE" }));
  await importRows(pick("birne | Groß", { ...variants, "Condition: Command": "DELETE" }));
  expect(fake.find("obst").sources[1].collections).toHaveLength(1);
});

test("Große Mengen von Produkten gehen in mehreren Schritten hinein", async () => {
  const many = Array.from({ length: 600 }, (_, index) => `p${index}`);
  PRODUCTS.push(...many);
  try {
    await importRows({ ...pick(many.join(", ")), Title: "Obst" });
    expect(fake.find("obst").sources[0].inclusion.selections.nodes).toHaveLength(600);
    expect(fake.names().filter((name) => name === "UpdateCollection")).toHaveLength(2);
  } finally {
    PRODUCTS.length = 4;
  }
});

test("REPLACE legt die Kollektion neu an, DELETE entfernt sie", async () => {
  await importRows(pick("apfel", { Title: "Obst", "Body HTML": "<p>alt</p>" }));
  const { id } = fake.find("obst");
  const [replaced] = await importRows(pick("birne", { Title: "Obst neu", Command: "REPLACE" }));
  expect(replaced!.action).toBe("replace");
  expect(fake.collections).toHaveLength(1);
  expect(fake.find("obst")).toMatchObject({ title: "Obst neu", descriptionHtml: "" });
  expect(fake.find("obst").id).not.toBe(id);
  await importRows({ Handle: "obst", Command: "DELETE" });
  expect(fake.collections).toEqual([]);
});

test("Scheitert das Ersetzen beim Anlegen, bleibt die alte Kollektion stehen", async () => {
  await importRows(pick("apfel", { Title: "Obst" }));
  const { id } = fake.find("obst");
  const { plan } = await previewOf(pick("birne", { Title: "Obst neu", Command: "REPLACE" }));
  const { CreateCollection } = fake;
  fake.CreateCollection = () => {
    throw new Error("Image upload failed");
  };
  await expect(writeEntry(plan!)).rejects.toThrow("Image upload failed");
  fake.CreateCollection = CreateCollection;
  expect(fake.collections.map((entry) => entry.id)).toEqual([id]);
});

test.each([
  [rule("Farbe", "Equals", "rot"), "Zeile 2: „Farbe“ ist keine Bedingung"],
  [rule("Price", "Contains", 3), "„Contains“ geht bei „Price“ nicht. Erlaubt sind: Equals"],
  [rule("Price", "Equals", "billig"), "„billig“ ist für „Price“ nicht gültig"],
  [rule("Tag", "Includes", "a, b"), "„Condition: Match“ ein AND oder OR"],
  [rule("Title", "Contains", "ab"), "„ab“ ist zu kurz"],
  [rule("Title", "Does not contain", "abc, def", { "Condition: Match": "OR" }), "nur AND"],
  [
    rule("Tag, Vendor", "Equals", "abc", { "Inclusion: Type": "Exclude" }),
    "„Tag, Vendor“ kann Shopify keine Produkte ausschließen",
  ],
  [rule("Category", "Equals", "Kleidung > Hosen"), "keine Kategorie-ID"],
  [rule("Title", "Equals", "a", { "Inclusion: Type": "Exclude" }), "keine Produkte ausschließen"],
  [{ Handle: "obst", "Sort Order": "Zufall" }, "„Zufall“ ist für „Sortierung“ nicht gültig"],
])("Fehler stehen schon in der Vorschau: %j", async (row, text) => {
  const { action, errors, warnings, plan } = await previewOf({ Title: "Obst", ...row });
  expect([action, warnings, plan]).toEqual(["error", [], null]);
  expect(errors.join()).toContain(text);
});

test("Kollektionen und anderes zusammen auszuschließen, lehnt schon die Vorschau ab", async () => {
  await importRows({ Handle: "andere", Title: "Andere" });
  const exclude = { "Inclusion: Type": "Exclude" };
  const { errors } = await previewOf(
    rule("Price", "Less than", 10, { Title: "Obst" }),
    rule("Collection", "Equals", "andere", exclude),
    rule("Tag", "Includes", "alt", exclude),
  );
  expect(errors.join()).toContain("eigene Quelle");
});

test("Quellen einer App und unbekannte Bedingungen bleiben unangetastet", async () => {
  await importRows(rule("Price", "Less than", 10, { Title: "Obst" }));
  const target = fake.find("obst");
  target.sources[0].inclusion.conditions.push({
    __typename: "CollectionSourceInclusionConditionUnknown",
    id: "neu",
    name: "Variant option",
  });
  target.sources.push({
    ...structuredClone(target.sources[0]),
    id: "x/9",
    app: { id: "gid/App/5" },
  });
  const table = await exportAll();
  const type = table.headers.indexOf("Source: Type");
  expect(table.rows.at(-1)![type]).toBe("App 5 | Products");
  const { products } = (
    await AREAS.collections.open(await readTable(toCsv(table)), shop, () => {})
  ).preview();
  expect(products[0]).toMatchObject({ action: "unchanged", errors: [], warnings: [] });
});

test("Filter finden Kollektionen, auch nach ihren Bedingungen", async () => {
  await importRows(rule("Price", "Less than", 10, { Title: "Obst" }));
  await importRows({ Handle: "leer", Title: "Leer", "Metafield: description_tag [string]": "x" });
  const titles = async (header: string, condition: Filter["condition"], value = "") => {
    const table = await exportAll([{ header, condition, value }]);
    return [...new Set(table.rows.map((row) => row[table.headers.indexOf("Title")]))];
  };
  expect(await titles("Condition: Field", "is", "price")).toEqual(["Obst"]);
  expect(await titles("Condition: Field", "empty")).toEqual(["Leer"]);
  expect(await titles("Metafield: description_tag [string]", "empty")).toEqual(["Obst"]);
});

test("Eine Produktdatei wird nie als Kollektionen gelesen und umgekehrt", async () => {
  const area = async (header: string, preferred: "products" | "collections") =>
    (await readTable(toCsv({ headers: ["Title", header], rows: [["a", "b"]] }), preferred)).area;
  expect(await area("Vendor", "collections")).toBe("products");
  expect(await area("Variant Price", "collections")).toBe("products");
  expect(await area("Condition: Field", "products")).toBe("collections");
  expect(await area("Body HTML", "collections")).toBe("collections");
  await expect(
    open([{ Title: "a", "Rule: Product Column": "Tag" }]).then((opened) => opened.preview()),
  ).rejects.toThrow("altes Matrixify-Format");
});

test("Übersetzte Kanalnamen meinen dieselbe Spalte", () => {
  const channel = { id: "1", name: "Online Store", localName: "Onlineshop" };
  const german = { ...shop, channels: [channel] };
  const convert = (...headers: string[]) =>
    withStandardHeaders({ area: "products", headers, rows: [] }, german).headers;
  expect(convert("Published: Onlineshop", "Variant Published At: Onlineshop", "Tags")).toEqual([
    "Published: Online Store",
    "Variant Published At: Online Store",
    "Tags",
  ]);
  expect(convert("Published: Online Store", "Published: Fremd")).toEqual([
    "Published: Online Store",
    "Published: Fremd",
  ]);
});

test("Positionen sind Plätze, die übrigen Produkte rücken auf", () => {
  const order = ["a", "b", "c", "d"];
  const at = (id: string, position: number) => ({ id, position });
  expect(arrange(order, [at("a", 3)])).toEqual(["b", "c", "a", "d"]);
  expect(arrange(order, [at("d", 1)])).toEqual(["d", "a", "b", "c"]);
  expect(arrange(order, [at("a", 10), at("b", 20), at("x", 1)])).toEqual(["c", "d", "a", "b"]);
  expect(arrange(order, [at("d", 1.5), at("a", 1.2)])).toEqual(["b", "a", "d", "c"]);
});
