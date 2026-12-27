import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  type ExportChoice,
  deletePreset,
  loadLatest,
  loadPresets,
  saveLatest,
  savePreset,
} from "./storage";

const choice: ExportChoice = {
  headers: ["ID", "Title"],
  filters: [{ header: "Vendor", condition: "is", value: "x" }],
  format: "csv",
};

let stored: Map<string, string>;
beforeEach(() => {
  stored = new Map();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
  });
});
afterEach(() => vi.unstubAllGlobals());

test("merkt sich die letzte Auswahl je Shop", () => {
  expect(loadLatest("a")).toBeNull();
  expect(saveLatest("a", { ...choice, preset: "SEO" })).toBe(true);
  expect(loadLatest("a")).toEqual({ ...choice, preset: "SEO" });
  expect(loadLatest("b")).toBeNull();
});

test("Vorlagen speichern, ersetzen und löschen", () => {
  savePreset("a", { name: "SEO", choice: { ...choice, preset: "alt" } });
  savePreset("a", { name: "Preise", choice });
  savePreset("a", { name: "SEO", choice: { ...choice, format: "xlsx" } });
  expect(loadPresets("a")).toEqual([
    { name: "Preise", choice },
    { name: "SEO", choice: { ...choice, format: "xlsx" } },
  ]);
  deletePreset("a", "Preise");
  expect(loadPresets("a").map(({ name }) => name)).toEqual(["SEO"]);
  expect(loadPresets("b")).toEqual([]);
});

test("kaputte Einträge und gesperrter Speicher legen die App nicht lahm", () => {
  stored.set("sheetport.export.a", "{kaputt");
  stored.set("sheetport.presets.a", '[null, {"name": "x"}, {"name": 1, "choice": {}}]');
  expect(loadLatest("a")).toBeNull();
  expect(loadPresets("a")).toEqual([]);
  vi.stubGlobal("localStorage", {
    getItem: () => {
      throw new Error("gesperrt");
    },
    setItem: () => {
      throw new Error("gesperrt");
    },
  });
  expect(loadLatest("a")).toBeNull();
  expect(saveLatest("a", choice)).toBe(false);
});
