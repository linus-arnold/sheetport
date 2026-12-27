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
    "shopify:admin/api/2027-01/graphql.json",
    expect.objectContaining({ method: "POST" }),
  );
});

test("meldet GraphQL-Fehler trotz HTTP 200", async () => {
  respond({ errors: [{ message: "Access denied" }] });
  await expect(adminQuery("query { shop { name } }")).rejects.toThrow("Access denied");
});

test("meldet HTTP-Fehler", async () => {
  respond({}, 403);
  await expect(adminQuery("query { shop { name } }")).rejects.toThrow("HTTP 403");
});

test("wartet bei Drosselung und fragt noch einmal", async () => {
  vi.useFakeTimers();
  const throttled = {
    errors: [{ message: "Throttled", extensions: { code: "THROTTLED" } }],
    extensions: {
      cost: {
        requestedQueryCost: 500,
        throttleStatus: { currentlyAvailable: 100, restoreRate: 100 },
      },
    },
  };
  const mock = vi
    .fn()
    .mockResolvedValueOnce(new Response(JSON.stringify(throttled)))
    .mockResolvedValueOnce(new Response(JSON.stringify({ data: { ok: true } })));
  vi.stubGlobal("fetch", mock);
  const result = adminQuery("{ ok }");
  await vi.advanceTimersByTimeAsync(3900);
  expect(mock).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(200);
  expect(await result).toEqual({ ok: true });
  vi.useRealTimers();
});
