import { afterEach, expect, test, vi } from "vitest";
import { loadExportData } from "./load";

interface Request {
  query: string;
  variables: { first?: number; after?: string | null; ids?: string[] };
}

const list = (nodes: unknown[], endCursor: string | null = null) => ({
  nodes,
  pageInfo: { hasNextPage: endCursor !== null, endCursor },
});

/** Beantwortet Anfragen der Reihe nach mit dem Ergebnis von `answer`. */
function serve(answer: (request: Request) => unknown) {
  vi.stubGlobal("fetch", async (_url: string, init: { body: string }) =>
    Response.json(answer(JSON.parse(init.body) as Request)),
  );
}

const request = {
  channelIds: [],
  locationCount: 1,
  catalogPublicationIds: [],
  priceListIds: [],
};

afterEach(() => vi.unstubAllGlobals());

test("blättert durch Produkte und lädt lange Unterlisten nach", async () => {
  serve(({ query, variables }) => {
    if (query.includes("query Rest")) {
      return variables.after === "m1"
        ? { data: { node: { media: list([{ alt: "2" }], "m2") } } }
        : { data: { node: { media: list([{ alt: "3" }]) } } };
    }
    return variables.after
      ? { data: { list: list([{ id: "b", media: list([]) }]) } }
      : { data: { list: list([{ id: "a", media: list([{ alt: "1" }], "m1") }], "p1") } };
  });
  const { products } = await loadExportData({ ...request, parts: new Set(["media"]) }, () => {});
  expect(products.map((product) => product.id)).toEqual(["a", "b"]);
  expect(products[0]!.media!.nodes.map((media) => media.alt)).toEqual(["1", "2", "3"]);
});

test("verkleinert die Seite, wenn die Abfrage zu teuer ist", async () => {
  const sizes: number[] = [];
  serve(({ variables }) => {
    sizes.push(variables.first!);
    return variables.first! > 20
      ? { errors: [{ message: "zu teuer", extensions: { code: "MAX_COST_EXCEEDED" } }] }
      : { data: { list: list([]) } };
  });
  await loadExportData({ ...request, parts: new Set() }, () => {});
  expect(sizes).toEqual([250, 125, 62, 31, 15]);
});

test("bricht ab, wenn Shopify nicht alle Varianten liefert", async () => {
  const id = "gid://shopify/Product/1";
  serve(({ query }) => ({
    data: {
      list: query.includes("list: productVariants")
        ? list([{ id: "v1", position: 1, product: { id }, inventoryItem: { id: "i1" } }])
        : list([{ id, title: "Mörtel", variantsCount: { count: 2 } }]),
    },
  }));
  await expect(
    loadExportData({ ...request, parts: new Set(["variants"]) }, () => {}),
  ).rejects.toThrow(/Mörtel.* 2 .* 1\b/);
});

test("ersetzt Datei-IDs in Metafeldern durch Dateinamen", async () => {
  const file = "gid://shopify/GenericFile/5";
  const metafield = { namespace: "a", key: "b", type: "list.file_reference", value: `["${file}"]` };
  serve(({ query, variables }) => {
    if (query.includes("query References")) {
      expect(variables.ids).toEqual([file]);
      return { data: { nodes: [{ id: file, url: "https://cdn/x/M%C3%B6rtel.pdf?v=1" }] } };
    }
    return { data: { list: list([{ id: "p", metafields: list([metafield]) }]) } };
  });
  const { references } = await loadExportData(
    { ...request, parts: new Set(["metafields"]) },
    () => {},
  );
  expect(references.get(file)).toBe("Mörtel.pdf");
});

test("liest die Kanäle von Entwürfen aus der Liste, weil Shopify sie sonst verneint", async () => {
  const [shop, pos] = ["gid://shopify/Publication/1", "gid://shopify/Publication/2"];
  serve(({ query, variables }) => {
    if (query.includes("query Channels")) {
      expect(variables.ids).toEqual(["b"]);
      const entry = { isPublished: false, publishDate: null, publication: { id: shop } };
      return { data: { nodes: [{ id: "b", resourcePublicationsV2: list([entry]) }] } };
    }
    const flags = { p0: false, p1: false };
    return {
      data: {
        list: list([
          { id: "a", status: "ACTIVE", ...flags },
          { id: "b", status: "DRAFT", ...flags },
        ]),
      },
    };
  });
  const { products } = await loadExportData(
    { ...request, channelIds: [shop, pos], parts: new Set(["channels"]) },
    () => {},
  );
  expect(products.map(({ p0, p1 }) => [p0, p1])).toEqual([
    [false, false],
    [true, false],
  ]);
});
