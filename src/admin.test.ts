import { afterEach, beforeEach, expect, test, vi } from "vitest";

let adminQuery: typeof import("./admin").adminQuery;
let adminMutation: typeof import("./admin").adminMutation;

// Das Modul merkt sich, bis wann es warten muss. Jeder Test beginnt ohne Vorgeschichte.
beforeEach(async () => {
  vi.resetModules();
  ({ adminQuery, adminMutation } = await import("./admin"));
});

const respond = (body: unknown, status = 200) => {
  const mock = vi.fn(async () => new Response(JSON.stringify(body), { status }));
  vi.stubGlobal("fetch", mock);
  return mock;
};

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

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
        throttleStatus: { currentlyAvailable: 100, maximumAvailable: 2000, restoreRate: 100 },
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
});

/** Punktekonto wie bei Shopify: 2000 Punkte, 100 kommen pro Sekunde dazu. */
function shopifyWithBudget(cost: number, withCostInfo: boolean, onThrottle = () => {}) {
  let available = 2000;
  let last = Date.now();
  return async () => {
    available = Math.min(2000, available + (Date.now() - last) / 10);
    last = Date.now();
    const status = {
      extensions: {
        cost: {
          requestedQueryCost: cost,
          throttleStatus: { currentlyAvailable: available, maximumAvailable: 2000, restoreRate: 100 },
        },
      },
    };
    if (available < cost) {
      onThrottle();
      const errors = [{ message: "Throttled", extensions: { code: "THROTTLED" } }];
      return Response.json({ errors, ...(withCostInfo && status) });
    }
    available -= cost;
    status.extensions.cost.throttleStatus.currentlyAvailable = available;
    return Response.json({ data: { ok: true }, ...(withCostInfo && status) });
  };
}

test.each([true, false])(
  "drei gleichzeitige Reihen teurer Abfragen kommen durch (Kostenangabe: %s)",
  async (withCostInfo) => {
    vi.useFakeTimers();
    let throttled = 0;
    vi.stubGlobal("fetch", shopifyWithBudget(900, withCostInfo, () => throttled++));
    let done = 0;
    const worker = async () => {
      for (let i = 0; i < 20; i++) {
        await adminQuery("{ ok }");
        done++;
      }
    };
    const all = Promise.all([worker(), worker(), worker()]);
    await vi.advanceTimersByTimeAsync(15 * 60_000);
    await all;
    expect(done).toBe(60);
    // Mit Kostenangabe wartet die App von selbst; nur der Start ist noch unbekannt.
    if (withCostInfo) expect(throttled).toBeLessThanOrEqual(1);
  },
);

test("gibt auf, wenn Shopify minutenlang nichts mehr beantwortet", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("fetch", async () =>
    Response.json({ errors: [{ message: "Throttled", extensions: { code: "THROTTLED" } }] }),
  );
  const result = expect(adminQuery("{ ok }")).rejects.toMatchObject({ code: "THROTTLED" });
  await vi.advanceTimersByTimeAsync(4 * 60_000);
  await result;
});

test("wiederholt eine Abfrage nach einem einzelnen HTTP-Aussetzer", async () => {
  vi.useFakeTimers();
  const answers = [new Response("", { status: 422 }), Response.json({ data: { ok: true } })];
  vi.stubGlobal("fetch", async () => answers.shift());
  const result = expect(adminQuery("{ ok }")).resolves.toEqual({ ok: true });
  await vi.advanceTimersByTimeAsync(5000);
  await result;
});

test("wiederholt einen Schreibbefehl nach einem Serverfehler nicht", async () => {
  const mock = respond({}, 502);
  await expect(adminMutation("mutation { x }", {})).rejects.toThrow("HTTP 502");
  expect(mock).toHaveBeenCalledTimes(1);
});
