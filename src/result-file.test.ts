import { expect, test } from "vitest";
import { toCsv, toExcel } from "./file";
import { setLanguage } from "./i18n";
import type { ProductPreview } from "./preview";
import { readTable } from "./read-file";
import { resultSheet } from "./result-file";

setLanguage("de");

const product = (rows: number[], extra: Partial<ProductPreview>) =>
  ({
    title: "",
    rows,
    action: "update",
    changes: [],
    items: [],
    errors: [],
    warnings: [],
    plan: {},
    ...extra,
  }) as ProductPreview;

const table = {
  headers: ["ID", "Import Result", "Title", ""],
  rows: [
    { number: 2, cells: ["1", "alt", "A"] },
    { number: 3, cells: ["1", "alt", null] },
    // Zeile 4 war leer.
    { number: 5, cells: ["2", null, "B"] },
    { number: 6, cells: ["3", null, "C"] },
    { number: 7, cells: ["4", null, "D"] },
    { number: 8, cells: ["5", null, "E"] },
    { number: 9, cells: ["6", null, "F"] },
  ],
};
const products = [
  product([2, 3], {}),
  product([5], { warnings: ["Warnung"] }),
  product([6], { action: "delete" }),
  product([7], {}),
  product([8], { action: "error", plan: null, errors: ["Titel fehlt"] }),
  product([9], { action: "unchanged", plan: null }),
];
const outcomes = new Map([
  [2, { error: null, notes: ["Hinweis"] }],
  [5, { error: "Abgelehnt", notes: [] }],
  [6, { error: null, notes: [] }],
]);
const sheet = resultSheet(table, products, outcomes);

test("ergänzt Ergebnis und Hinweise, Zeilennummern bleiben gleich", () => {
  expect(sheet).toEqual({
    headers: ["ID", "Title", "Import Result", "Import Comment"],
    rows: [
      ["1", "A", "Importiert", "Hinweis"],
      ["1", null, "Importiert", "Hinweis"],
      [null, null, null, null],
      ["2", "B", "Fehlgeschlagen", "Abgelehnt\nWarnung"],
      ["3", "C", "Gelöscht", null],
      ["4", "D", "Nicht bearbeitet", null],
      ["5", "E", "Fehler", "Titel fehlt"],
      ["6", "F", "Unverändert", null],
    ],
  });
});

test("lässt sich als Excel und als deutsche CSV wieder einlesen", async () => {
  const excel = await readTable(await toExcel(sheet));
  expect(excel.headers).toEqual(sheet.headers);
  expect(excel.rows.map(({ number }) => number)).toEqual([2, 3, 5, 6, 7, 8, 9]);
  expect(excel.decimalComma).toBeUndefined();

  const prices = { headers: ["ID", "Variant Price"], rows: [["1; 2", "8,50"]] };
  const csv = await readTable(toCsv(prices, ";"));
  expect(csv.decimalComma).toBe(true);
  expect(csv.rows[0]!.cells).toEqual(["1; 2", "8,50"]);
});
