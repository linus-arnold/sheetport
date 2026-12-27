import { beforeAll, expect, test } from "vitest";
import { columnGroups } from "./columns";
import { toCsv, toExcel } from "./file";
import type { Cell } from "./format";
import { setLanguage } from "./i18n";
import type { ExportData, Product } from "./load";
import { type ProductPreview, buildPreview } from "./preview";
import { parseCsv, readTable } from "./read-file";
import { buildTable } from "./table";
import { data, product, shop, variant } from "./test-data";

beforeAll(() => setLanguage("en"));

const collections = [
  { id: "gid://shopify/Collection/1", handle: "manuell", title: "Manuell", isSmart: false },
  { id: "gid://shopify/Collection/2", handle: "neuheiten", title: "Neuheiten", isSmart: false },
  { id: "gid://shopify/Collection/3", handle: "automatisch", title: "Automatisch", isSmart: true },
];

const exported = () =>
  buildTable(
    columnGroups(shop).flatMap((group) => group.columns),
    data,
    shop,
  );

function previewAll(rows: Record<string, Cell>[], shopData: ExportData = data) {
  const headers = [...new Set(rows.flatMap(Object.keys))];
  const table = {
    area: "products" as const,
    headers,
    rows: rows.map((row, index) => ({
      number: index + 2,
      cells: headers.map((header) => row[header] ?? null),
    })),
  };
  return buildPreview(table, shopData, shop, collections);
}

function preview(...rows: Record<string, Cell>[]): ProductPreview {
  const { products } = previewAll(rows);
  expect(products).toHaveLength(1);
  return products[0]!;
}

const ID = "9576103051593";
const changesOf = ({ changes }: ProductPreview) =>
  changes.map(({ label, before, after }) => [label, before, after]);
const itemsOf = ({ items }: ProductPreview) => items.map(({ action, name }) => [action, name]);

test.each([
  ["Excel", () => toExcel(exported())],
  ["CSV", async () => toCsv(exported())],
])("ein unveränderter Export ergibt keine Änderung: %s", async (_, file) => {
  const table = await readTable(await file());
  expect(table.rows.map((row) => row.number)).toEqual([2, 3, 4]);
  const { products, unknown } = buildPreview(table, data, shop, collections);
  expect(unknown).toEqual([]);
  expect(products).toMatchObject([
    { action: "unchanged", changes: [], items: [], errors: [], warnings: [], rows: [2, 3, 4] },
  ]);
});

test("CSV aus deutschem Excel: Semikolon, Windows-Zeichensatz, Zeilenumbruch in der Zelle", async () => {
  const bytes = Uint8Array.from('Title;Vendor\r\nM\xf6rtel;"a;\r\n""b"""\r\n', (char) =>
    char.charCodeAt(0),
  );
  const table = await readTable(new Blob([bytes]));
  expect(table.rows).toEqual([{ number: 2, cells: ["Mörtel", 'a;\r\n"b"'] }]);
  const german = await readTable(
    new Blob([
      `ID;Variant ID;Variant Price;Variant Taxable\r\n${ID};1;8,50;WAHR\r\n${ID};2;9,90;FALSCH`,
    ]),
  );
  expect(buildPreview(german, data, shop, []).products[0]!.items).toMatchObject([
    {
      name: "2 kg",
      changes: [
        { before: 8.5, after: "9.90" },
        { before: true, after: "FALSCH" },
      ],
    },
  ]);
  expect(parseCsv("a,b\n1,")).toEqual([
    ["a", "b"],
    ["1", ""],
  ]);
});

test("findet Produkte über ID, Handle, Titel und Artikelnummer", () => {
  const identities: Record<string, Cell>[] = [
    { ID },
    { Handle: "moertel" },
    { Title: 'Mörtel "fein"' },
    { "Variant SKU": "002" },
    // Unbekannte ID: dann zählt der Handle.
    { ID: "1", Handle: "moertel" },
  ];
  for (const identity of identities) {
    expect(preview({ ...identity, Vendor: "Neu" })).toMatchObject({
      action: "update",
      changes: [{ before: "Hersteller", after: "Neu" }],
    });
  }
  expect(preview({ ID: "1", Handle: "anders", Title: "X" })).toMatchObject({
    action: "create",
    warnings: ["There is no product with ID 1 in the shop"],
  });
  expect(preview({ ID: "9,57E+12", Title: "X" }).action).toBe("error");
});

test("doppelter Titel ist ein Fehler", () => {
  const twin: Product = { ...product, id: "gid://shopify/Product/2", handle: "zwilling" };
  const twins = { ...data, products: [product, twin] };
  const [result] = previewAll([{ Title: product.title, Vendor: "x" }], twins).products;
  expect(result).toMatchObject({ action: "error" });
  expect(result!.errors[0]).toContain("exists 2 times");
});

test("Befehle auf Produktebene", () => {
  const action = (command: string, identity: Record<string, Cell>) =>
    preview({ ...identity, Command: command, Vendor: "Neu" }).action;
  const known = { ID, Title: "T" };
  const missing = { Title: "Gibt es nicht" };
  expect(
    ["MERGE", "UPDATE", "NEW", "REPLACE", "DELETE", "IGNORE", "", "merge", "X"].map((command) => [
      action(command, known),
      action(command, missing),
    ]),
  ).toEqual([
    ["update", "create"],
    ["update", "error"],
    ["error", "create"],
    ["replace", "create"],
    ["delete", "error"],
    ["skip", "skip"],
    ["update", "create"],
    ["update", "create"],
    ["error", "error"],
  ]);
});

test("leere Zelle leert, fehlende Spalte und [IGNORE] lassen den Wert stehen", () => {
  expect(changesOf(preview({ ID, "Body HTML": null, Status: null, Vendor: null }))).toEqual([
    ["Body HTML", "<p>Text</p>", null],
    ["Vendor", "Hersteller", "Test"],
  ]);
  expect(preview({ ID, "Body HTML": "[IGNORE]" }).action).toBe("unchanged");
  expect(preview({ ID }).action).toBe("unchanged");
});

test("Tags: hinzufügen, entfernen, ersetzen", () => {
  const tags = (command: string | null, value: string | null) =>
    preview({ ID, Tags: value, "Tags Command": command }).changes[0]?.after;
  expect(tags(null, "A, c")).toBe("a, b, c");
  expect(tags("DELETE", "B")).toBe("a");
  expect(tags("REPLACE", "c")).toBe("c");
  expect(tags("REPLACE", "b, a")).toBeUndefined();
  expect(tags("REPLACE", null)).toBeNull();
  expect(tags("MERGE", null)).toBeUndefined();
});

test("Kollektionen werden nur ergänzt", () => {
  const result = preview({ ID, "Custom Collections": "Neuheiten, Automatisch, Grüner Putz" });
  // „automatisch“ enthält das Produkt schon.
  expect(changesOf(result)).toEqual([
    ["Custom Collections", "manuell, automatisch", "manuell, automatisch, neuheiten"],
  ]);
  expect(result.warnings).toHaveLength(1);
  expect(preview({ ID, "Custom Collections": null }).action).toBe("unchanged");
});

test("Varianten: ändern, anlegen, löschen, ersetzen", () => {
  const row = (value: string, extra: Record<string, Cell>) => ({
    ID,
    "Option1 Name": "Größe",
    "Option1 Value": value,
    ...extra,
  });
  const changed = preview(
    row("1 kg", { "Variant Price": "9" }),
    row("5 kg", { "Variant Price": 20 }),
  );
  expect(itemsOf(changed)).toEqual([
    ["update", "1 kg"],
    ["create", "5 kg"],
  ]);
  expect(changed.items[0]!.changes).toMatchObject([
    { label: "Variant Price", before: 8.5, after: "9" },
  ]);

  expect(itemsOf(preview(row("1 kg", { "Variant Command": "DELETE" })))).toEqual([
    ["delete", "1 kg"],
  ]);
  expect(itemsOf(preview(row("1 kg", { "Variant Command": "REPLACE" })))).toEqual([
    ["delete", "2 kg"],
  ]);
  expect(preview(row("5 kg", { "Variant Command": "UPDATE" })).action).toBe("error");
  expect(preview(row("5 kg", {}), row("5 kg", {})).action).toBe("error");
  // Ohne Angabe, welche Variante gemeint ist
  expect(preview({ ID, "Variant Price": 1 }).action).toBe("error");
  expect(
    preview({ ID, "Option1 Name": "Größe", "Option1 Value": null, "Variant Price": 1 }).errors[0],
  ).toContain("unclear");
  // Umbenannte Option bei bekannter Variante
  expect(
    preview({ ID, "Variant ID": "1", "Option1 Name": "Größe", "Option1 Value": "1000 g" }).items,
  ).toMatchObject([{ changes: [{ before: "1 kg", after: "1000 g" }] }]);
});

test("fehlender Wert einer zweiten Option wird gemeldet", () => {
  const two = {
    ...variant(1),
    selectedOptions: [
      { name: "Größe", value: "1 kg" },
      { name: "Farbe", value: "rot" },
    ],
  };
  const shopData = {
    ...data,
    variantsByProduct: new Map([
      [product.id, [two, { ...two, id: "gid://shopify/ProductVariant/9" }]],
    ]),
  };
  const row = { ID, "Option1 Name": "Größe", "Option1 Value": "1 kg", "Option2 Name": "Farbe" };
  const [missing] = previewAll([{ ...row, "Option2 Value": null }], shopData).products;
  expect(missing!.errors[0]).toContain("“Farbe”");
  // Vertauschte Reihenfolge der Optionen ist dieselbe Variante.
  const swapped = {
    ID,
    "Option1 Name": "Farbe",
    "Option1 Value": "rot",
    "Option2 Name": "Größe",
    "Option2 Value": "1 kg",
  };
  expect(previewAll([swapped], shopData).products[0]!.action).toBe("unchanged");
});

test("Artikelnummer ohne führende Null, falsche Zahl und Bestandskorrektur", () => {
  expect(preview({ ID, "Variant ID": "1", "Variant SKU": 1 }).items[0]!.changes).toMatchObject([
    { label: "Variant SKU", before: "001", after: 1 },
  ]);
  expect(preview({ ID, "Variant ID": "1", "Variant Price": "8,50" }).errors[0]).toContain("8,50");
  expect(preview({ ID, Status: "aktiv" }).action).toBe("error");
  expect(
    preview({ ID, "Variant ID": "1", "Inventory Available Adjust: Lager": -2 }).items[0]!.changes,
  ).toMatchObject([{ before: 7, after: 5 }]);
});

test("„Stocked“ lässt den Bestand stehen und nimmt fehlende Varianten am Standort auf", () => {
  const shopData = structuredClone(data);
  const [first, second] = [...shopData.variantsByProduct.values()][0]!;
  first!.inventoryItem.tracked = false;
  second!.inventoryItem.tracked = false;
  second!.inventoryItem.inventoryLevels!.nodes = [];
  const run = (id: string, value: Cell) =>
    previewAll([{ ID, "Variant ID": id, "Inventory Available: Lager": value }], shopData)
      .products[0]!;
  expect(run("1", "Stocked")).toMatchObject({ action: "unchanged", errors: [], warnings: [] });
  expect(run("1", 5).items[0]!.changes).toMatchObject([{ before: 7, after: 5 }]);
  expect(run("1", 5).warnings).toHaveLength(1);
  const added = run("2", "stocked");
  expect(added.items[0]!.changes).toMatchObject([{ before: null, after: 0 }]);
  expect(added.warnings).toEqual([]);
  expect(run("1", "viel").errors).toHaveLength(1);
});

test("„Ohne Kategorie“ gilt auf Englisch und in der Sprache des Shops als unverändert", () => {
  const shopData = structuredClone(data);
  const name = "Nicht kategorisiert";
  shopData.products[0]!.category = {
    id: "gid://shopify/TaxonomyCategory/na",
    name,
    fullName: name,
  };
  for (const text of ["Uncategorized", name]) {
    const row = { ID, "Category: ID": "na", "Category: Name": text, Category: text };
    expect(previewAll([row], shopData)).toMatchObject({
      products: [{ action: "unchanged", errors: [] }],
      ignored: [],
    });
  }
});

test("Barcodes: ergänzen, entfernen, ersetzen", () => {
  const codes = (command: string, value: string | null) =>
    preview({
      ID,
      "Variant ID": "1",
      "Variant Barcodes": value,
      "Variant Barcodes Command": command,
    }).items[0]?.changes[0]?.after;
  expect(codes("MERGE", "neu")).toBe("ean:40\\:1; abc; neu");
  expect(codes("MERGE", "abc")).toBeUndefined();
  expect(codes("DELETE", "abc")).toBe("ean:40\\:1");
  expect(codes("REPLACE", null)).toBeNull();
});

test("Bilder: über den Dateinamen erkennen, ergänzen, entfernen, ersetzen", () => {
  const image = (src: string, extra: Record<string, Cell> = {}) => ({
    ID,
    "Image Src": src,
    ...extra,
  });
  expect(preview(image("https://anders/1.png?v=5")).action).toBe("unchanged");
  expect(itemsOf(preview(image("https://x/neu.png;https://x/2.png")))).toEqual([
    ["create", "neu.png"],
  ]);
  expect(preview(image("https://cdn/1.png", { "Image Alt Text": "Alt" })).items).toMatchObject([
    { action: "update", changes: [{ before: null, after: "Alt" }] },
  ]);
  expect(itemsOf(preview(image("https://cdn/1.png", { "Image Command": "DELETE" })))).toEqual([
    ["delete", "1.png"],
  ]);
  expect(itemsOf(preview(image("https://cdn/1.png", { "Image Command": "REPLACE" })))).toEqual([
    ["delete", "2.png"],
    ["delete", "3.png"],
  ]);
});

test("Handle eines anderen Produkts, getrennte Zeilen, unbekannte Spalten", () => {
  const other: Product = {
    ...product,
    id: "gid://shopify/Product/2",
    handle: "belegt",
    title: "B",
  };
  const two = { ...data, products: [product, other] };
  const { products, unknown } = previewAll(
    [
      { ID, Handle: "belegt", Quatsch: 1, URL: "x" },
      { ID: "2", Vendor: "Hersteller" },
      { ID, Vendor: "Hersteller" },
    ],
    two,
  );
  expect(products.map(({ action }) => action)).toEqual(["error", "unchanged"]);
  expect(products[0]!.warnings[0]).toContain("Row 4");
  expect(unknown).toEqual(["Quatsch"]);
});

test("Metafelder: ohne Definition, Typ im Namen egal, Verweis als Shopify-ID", () => {
  expect(preview({ ID, "Metafield: alt\\.app.x [number_integer]": 3 }).action).toBe("unchanged");
  expect(preview({ ID, "Metafield: custom.blatt": "blatt.pdf" }).action).toBe("unchanged");
  expect(
    preview({ ID, "Metafield: custom.blatt [file_reference]": "gid://shopify/GenericFile/5" })
      .action,
  ).toBe("unchanged");
  expect(changesOf(preview({ ID, "Metafield: custom.blatt [file_reference]": null }))).toEqual([
    ["Blatt (custom.blatt)", "blatt.pdf", null],
  ]);
});
