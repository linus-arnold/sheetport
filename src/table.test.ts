import { expect, test } from "vitest";
import { columnFor, columnGroups } from "./columns";
import { toCsv, toExcel } from "./file";
import { setLanguage } from "./i18n";
import { buildTable, partsFor } from "./table";
import { data, shop } from "./test-data";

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
  expect(column("Variant Inventory Qty")).toEqual([1, 2, null]);
  expect(column("Total Inventory Qty")).toEqual([3, 3, 3]);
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

test("Produktangaben mit viel Text stehen nur in der ersten Zeile", () => {
  expect(column("Metafield: title_tag [string]")).toEqual(["SEO", null, null]);
  expect(column("Metafield: custom.blatt [file_reference]")).toEqual(["blatt.pdf", null, null]);
});

test("Ohne Bestandsverfolgung steht nur da, dass es die Variante am Standort gibt", () => {
  const untracked = structuredClone(data);
  const [first, second] = [...untracked.variantsByProduct.values()][0]!;
  first!.inventoryItem.tracked = false;
  first!.inventoryItem.inventoryLevels!.nodes[0]!.quantities.push({ name: "on_hand", quantity: 9 });
  second!.inventoryItem.tracked = false;
  second!.inventoryItem.inventoryLevels!.nodes = [];
  const headers = [
    "Inventory Available: Lager",
    "Inventory On Hand: Lager",
    "Variant Inventory Qty",
    "Total Inventory Qty",
  ];
  const { rows } = buildTable(
    headers.map((header) => columnFor(header, shop)!),
    untracked,
    shop,
  );
  expect(rows).toEqual([
    ["Stocked", null, null, 3],
    [null, null, null, 3],
  ]);
});

test("Was nur für Summen oder Filter geladen wurde, bekommt keine eigenen Zeilen", () => {
  const columns = ["ID", "Total Inventory Qty"].map((header) => columnFor(header, shop)!);
  expect(buildTable(columns, data, shop).rows).toEqual([["9576103051593", 3]]);
  expect(partsFor(columns, [], shop).has("variants")).toBe(true);
});

test("Spalten stehen in derselben Reihenfolge wie bei Matrixify", () => {
  const order = [
    "Published: Online Store",
    "Published At: Online Store",
    "Category: ID",
    "Variant Unit Price",
    "Inventory Available: Lager",
    "Included / Schweiz",
    "Metafield: title_tag [string]",
    "Metafield: custom.blatt [file_reference]",
  ];
  expect(table.headers.filter((header) => order.includes(header))).toEqual(order);
});

test("CSV maskiert Anführungszeichen und beginnt mit BOM", async () => {
  const bytes = new Uint8Array(await toCsv(table).arrayBuffer());
  expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
  expect(new TextDecoder().decode(bytes)).toContain('"Mörtel ""fein"""');
});

test("Excel lehnt zu lange Texte ab, statt sie zu kürzen", () => {
  expect(() => toExcel({ headers: ["Body HTML"], rows: [["x".repeat(32_768)]] })).toThrow(
    "Body HTML",
  );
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
