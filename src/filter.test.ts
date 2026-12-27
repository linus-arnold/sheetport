import { expect, test } from "vitest";
import { columnFor, columnGroups } from "./columns";
import { type Condition, conditionsFor, isComplete, isFilterable, matches } from "./filter";
import { filterData, partsFor } from "./table";
import { data, product, shop } from "./test-data";

const passes = (header: string, condition: Condition, value = "") =>
  filterData(data, [{ header, condition, value }], shop).products.length === 1;
const complete = (header: string, condition: Condition, value = "") =>
  isComplete({ header, condition, value }, columnFor(header, shop));

test("Text: Groß- und Kleinschreibung ist egal, mehrere Werte mit Semikolon", () => {
  expect(passes("Title", "contains", "MÖRTEL")).toBe(true);
  expect(passes("Title", "contains", "Putz; fein")).toBe(true);
  expect(passes("Title", "containsNot", "Putz")).toBe(true);
  expect(passes("Title", "containsNot", "Putz; fein")).toBe(false);
  expect(passes("Title", "startsWith", "fein")).toBe(false);
  expect(passes("Vendor", "is", "hersteller")).toBe(true);
  expect(passes("Vendor", "is", "herst")).toBe(false);
  expect(passes("Vendor", "isNot", "andere; Hersteller")).toBe(false);
});

test("Listen vergleichen jeden Eintrag einzeln", () => {
  expect(passes("Tags", "is", "b")).toBe(true);
  expect(passes("Tags", "is", "a, b")).toBe(false);
  expect(passes("Collections", "is", "manuell")).toBe(true);
  expect(passes("Smart Collections", "is", "manuell")).toBe(false);
});

test("leer und ausgefüllt, auch bei SEO", () => {
  expect(passes("Metafield: description_tag [string]", "empty")).toBe(true);
  expect(passes("Metafield: title_tag [string]", "empty")).toBe(false);
  expect(passes("Metafield: title_tag [string]", "filled")).toBe(true);
  // Drei Bilder, zwei Varianten: Die dritte Zeile hat keine Variante, aber auch keine leere SKU.
  expect(passes("Variant SKU", "empty")).toBe(false);
  expect(passes("Image Alt Text", "empty")).toBe(true);
  const without = { ...data, products: [{ ...product, media: undefined }] };
  const noImage = [{ header: "Image Src", condition: "empty" as const, value: "" }];
  expect(filterData(without, noImage, shop).products).toHaveLength(1);
  expect(filterData(data, noImage, shop).products).toHaveLength(0);
});

test("Varianten: Eine passende reicht, verneint darf keine passen", () => {
  expect(passes("Variant SKU", "is", "002")).toBe(true);
  expect(passes("Variant SKU", "isNot", "002")).toBe(false);
  expect(passes("Variant Price", "is", "8,5")).toBe(true);
  expect(passes("Variant Price", "atLeast", "9")).toBe(false);
  expect(passes("Variant Price", "atMost", "8.50")).toBe(true);
  expect(passes("Total Inventory Qty", "atMost", "7")).toBe(true);
});

test("Datum, Ja/Nein und Status", () => {
  // Erstellt am 27.05.2025
  expect(passes("Created At", "since", "2025-05-27")).toBe(true);
  expect(passes("Created At", "until", "2025-05-27")).toBe(true);
  expect(passes("Created At", "since", "2025-05-28")).toBe(false);
  const column = columnFor("Created At", shop)!;
  const rows = [{ product, isTopRow: true, data } as Parameters<typeof matches>[2][number]];
  const filter = { header: "Created At", condition: "lastDays" as const, value: "7" };
  expect(matches(filter, column, rows, Date.parse("2025-06-03T00:00:00Z"))).toBe(true);
  expect(matches(filter, column, rows, Date.parse("2025-06-04T00:00:00Z"))).toBe(false);
  expect(passes("Published: Online Store", "yes")).toBe(true);
  expect(passes("Gift Card", "no")).toBe(true);
  expect(passes("Status", "is", "active")).toBe(true);
  expect(passes("Status", "isNot", "active")).toBe(false);
});

test("mehrere Filter müssen alle passen", () => {
  const both = [
    { header: "Vendor", condition: "is" as const, value: "Hersteller" },
    { header: "Variant Price", condition: "atLeast" as const, value: "100" },
  ];
  const result = filterData(data, both, shop);
  expect(result.products).toHaveLength(0);
  expect(result.variantsByProduct.size).toBe(0);
});

test("unfertige Filter werden erkannt", () => {
  expect(complete("Title", "contains", " ; ")).toBe(false);
  expect(complete("Title", "empty")).toBe(true);
  expect(complete("Variant Price", "atLeast", "viel")).toBe(false);
  expect(complete("Variant Price", "atLeast", "1;2")).toBe(false);
  expect(complete("Variant Price", "is", "1,5; 2")).toBe(true);
  expect(complete("Created At", "since", "")).toBe(false);
  expect(complete("Created At", "lastDays", "0")).toBe(false);
  expect(complete("Published: Gibt es nicht", "yes")).toBe(false);
  expect(complete("Title", "yes")).toBe(false);
});

test("lädt, was der Filter braucht, auch ohne die Spalte", () => {
  const filter = {
    header: "Inventory Available: Lager",
    condition: "atLeast" as const,
    value: "1",
  };
  expect(partsFor([], [filter], shop)).toEqual(new Set(["variants", "levels"]));
});

test("jede angebotene Spalte lässt sich mit jeder Bedingung prüfen", () => {
  const columns = columnGroups(shop).flatMap((group) => group.columns);
  const offered = columns.filter(isFilterable);
  const left = columns.filter((column) => !isFilterable(column)).map(({ header }) => header);
  expect(left).toContain("Variant Command");
  expect(left).toContain("Inventory On Hand Adjust: Lager");
  for (const { header } of offered) {
    for (const condition of conditionsFor(header)) {
      expect(() => passes(header, condition, "1"), header).not.toThrow();
    }
  }
});
