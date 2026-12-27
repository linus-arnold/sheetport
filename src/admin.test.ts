import { afterEach, expect, test, vi } from "vitest";
import { adminQuery } from "./admin";

const respond = (body: unknown, status = 200) => {
  const mock = vi.fn(async () => new Response(JSON.stringify(body), { status }));
  vi.stubGlobal("fetch", mock);
  return mock;
};

afterEach(() => vi.unstubAllGlobals());

test("liefert die Daten der Admin-API", async () => {
  const mock = respond({ data: { shop: { name: "Test" } } });
  expect(await adminQuery("query { shop { name } }")).toEqual({ shop: { name: "Test" } });
  expect(mock).toHaveBeenCalledWith(
    "shopify:admin/api/2026-10/graphql.json",
    expect.objectContaining({ method: "POST" }),
  );
});

test("meldet GraphQL-Fehler trotz HTTP 200", async () => {
  respond({ errors: [{ message: "Access denied" }] });
  await expect(adminQuery("query { shop { name } }")).rejects.toThrow("Access denied");
});

test("meldet HTTP-Fehler", async () => {
  respond({}, 500);
  await expect(adminQuery("query { shop { name } }")).rejects.toThrow("HTTP 500");
});
