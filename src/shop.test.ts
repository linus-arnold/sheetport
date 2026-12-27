import { afterEach, expect, test, vi } from "vitest";
import { loadChannels, loadCollections } from "./shop";

afterEach(() => vi.unstubAllGlobals());

test("erkennt automatische Kollektionen auch ohne frühere Regeln", async () => {
  const source = (conditions: number, shareable = false) => ({
    shareable,
    inclusion: { conditions: Array(conditions).fill({}) },
  });
  const nodes = [
    { handle: "von-hand", ruleSet: null, sources: [source(0)] },
    { handle: "leer", ruleSet: null, sources: [] },
    { handle: "regeln", ruleSet: { appliedDisjunctively: false }, sources: [source(1)] },
    { handle: "neue-bedingungen", ruleSet: null, sources: [source(0), source(2)] },
    { handle: "von-einer-app", ruleSet: null, sources: [source(0, true)] },
    { handle: "aus-kollektionen", ruleSet: null, sources: [{}] },
  ];
  vi.stubGlobal("fetch", async () =>
    Response.json({ data: { list: { nodes, pageInfo: { hasNextPage: false, endCursor: null } } } }),
  );
  const smart = (await loadCollections()).filter(({ isSmart }) => isSmart);
  expect(smart.map(({ handle }) => handle)).toEqual([
    "regeln",
    "neue-bedingungen",
    "von-einer-app",
    "aus-kollektionen",
  ]);
});

test("Kanäle heißen in jeder Sprache gleich und stehen alphabetisch", async () => {
  const channel = (name: string, handle: string) => ({
    id: handle,
    name,
    channels: { nodes: [{ handle }] },
  });
  const nodes = [
    channel("Onlineshop", "online_store"),
    channel("Shop", "shop-72"),
    channel("Schaltfläche „Kaufen“", "unbekannt"),
  ];
  vi.stubGlobal("fetch", async () =>
    Response.json({ data: { list: { nodes, pageInfo: { hasNextPage: false, endCursor: null } } } }),
  );
  expect((await loadChannels()).map(({ name }) => name)).toEqual([
    "Buy Button",
    "Online Store",
    "Shop",
  ]);
});
