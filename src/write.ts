import { adminMutation, adminQuery } from "./admin";
import { t } from "./i18n";
import type { Variant } from "./load";
import type { ImageRef, MetafieldPlan, ProductPlan, StockPlan, VariantPlan } from "./plan";

const METAFIELDS_PER_CALL = 25;
const VARIANTS_PER_CALL = 100;
const MEDIA_CHECKS = 20;
const MEDIA_PAUSE_MS = 1500;

interface UserError {
  field?: string[] | null;
  message: string;
}

type Payload = Record<string, unknown> & {
  userErrors?: UserError[];
  mediaUserErrors?: UserError[];
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const chunks = <T>(items: T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, index) =>
    items.slice(index * size, (index + 1) * size),
  );

/** Führt einen Schreibbefehl aus. Shopify meldet Ablehnungen in der Antwort, nicht als HTTP-Fehler. */
async function run<T extends object>(
  query: string,
  variables: Record<string, unknown>,
): Promise<T & Payload> {
  const { result } = await adminMutation<{ result: (T & Payload) | null }>(query, variables);
  const errors = [...(result?.userErrors ?? []), ...(result?.mediaUserErrors ?? [])];
  if (errors.length) throw new Error([...new Set(errors.map(({ message }) => message))].join("; "));
  if (!result) throw new Error(t().noData);
  return result;
}

const PRODUCT_RESULT = `id
  variants(first: 1) { nodes { id inventoryItem { id } } }
  media(last: $mediaCount) { nodes { id } }`;

interface ProductResult {
  product: {
    id: string;
    variants: { nodes: { id: string; inventoryItem: { id: string } }[] };
    media: { nodes: { id: string }[] };
  };
}

async function writeProduct({ productId, input, newImages }: ProductPlan, options: OptionInput[]) {
  const media = newImages;
  const mediaCount = Math.max(1, media.length);
  if (productId) {
    const { product } = await run<ProductResult>(
      `mutation UpdateProduct($product: ProductUpdateInput!, $media: [CreateMediaInput!], $mediaCount: Int!) {
        result: productUpdate(product: $product, media: $media) {
          product { ${PRODUCT_RESULT} }
          userErrors { field message }
        }
      }`,
      { product: { id: productId, ...input }, media, mediaCount },
    );
    return product;
  }
  const { product } = await run<ProductResult>(
    `mutation CreateProduct($product: ProductCreateInput!, $media: [CreateMediaInput!], $mediaCount: Int!) {
      result: productCreate(product: $product, media: $media) {
        product { ${PRODUCT_RESULT} }
        userErrors { field message }
      }
    }`,
    {
      product: { ...input, ...(options.length && { productOptions: options }) },
      media,
      mediaCount,
    },
  );
  return product;
}

interface OptionInput {
  name: string;
  values: { name: string }[];
}

/** Optionen eines neuen Produkts, gesammelt aus seinen Varianten */
function productOptions(variants: VariantPlan[]): OptionInput[] {
  const options = new Map<string, Set<string>>();
  for (const { input } of variants) {
    for (const { optionName, name } of (input.optionValues ?? []) as {
      optionName: string;
      name: string;
    }[]) {
      options.set(optionName, (options.get(optionName) ?? new Set()).add(name));
    }
  }
  return [...options].map(([name, values]) => ({
    name,
    values: [...values].map((value) => ({ name: value })),
  }));
}

/** Ein neues Bild lässt sich erst zuordnen, wenn Shopify es heruntergeladen hat. */
async function waitForMedia(ids: string[]): Promise<void> {
  for (let check = 0; check < MEDIA_CHECKS; check++) {
    const { nodes } = await adminQuery<{ nodes: ({ status?: string } | null)[] }>(
      "query MediaStatus($ids: [ID!]!) { nodes(ids: $ids) { ... on Media { status } } }",
      { ids },
    );
    if (nodes.some((node) => node?.status === "FAILED")) throw new Error(t().import.imageFailed);
    if (nodes.every((node) => node?.status === "READY")) return;
    await sleep(MEDIA_PAUSE_MS);
  }
  throw new Error(t().import.imageSlow);
}

async function writeVariants(
  productId: string,
  variants: VariantPlan[],
  imageId: (image: ImageRef) => string,
): Promise<void> {
  const inputOf = (variant: VariantPlan) => ({
    ...(variant.id && { id: variant.id }),
    ...variant.input,
    ...(variant.image && { mediaId: imageId(variant.image) }),
  });
  const changed = variants.filter(
    (variant) => variant.id && (Object.keys(variant.input).length || variant.image),
  );
  for (const batch of chunks(changed, VARIANTS_PER_CALL)) {
    await run(
      `mutation UpdateVariants($productId: ID!, $variants: [ProductVariantsBulkInput!]!) {
        result: productVariantsBulkUpdate(productId: $productId, variants: $variants) {
          userErrors { field message }
        }
      }`,
      { productId, variants: batch.map(inputOf) },
    );
  }
  const added = variants.filter((variant) => !variant.id);
  for (const batch of chunks(added, VARIANTS_PER_CALL)) {
    const { productVariants } = await run<{
      productVariants: { id: string; inventoryItem: { id: string } }[];
    }>(
      `mutation CreateVariants($productId: ID!, $variants: [ProductVariantsBulkInput!]!) {
        result: productVariantsBulkCreate(productId: $productId, variants: $variants) {
          productVariants { id inventoryItem { id } }
          userErrors { field message }
        }
      }`,
      { productId, variants: batch.map(inputOf) },
    );
    batch.forEach((variant, index) => {
      variant.id = productVariants[index]!.id;
      variant.inventoryItemId = productVariants[index]!.inventoryItem.id;
    });
  }
}

async function writeMetafields(owners: [string, MetafieldPlan[]][]): Promise<void> {
  const all = owners.flatMap(([ownerId, metafields]) =>
    metafields.map((metafield) => ({ ownerId, ...metafield })),
  );
  const set = all.filter(({ value }) => value !== null);
  for (const metafields of chunks(set, METAFIELDS_PER_CALL)) {
    await run(
      `mutation SetMetafields($metafields: [MetafieldsSetInput!]!) {
        result: metafieldsSet(metafields: $metafields) { userErrors { field message } }
      }`,
      { metafields },
    );
  }
  const cleared = all
    .filter(({ value }) => value === null)
    .map(({ ownerId, namespace, key }) => ({ ownerId, namespace, key }));
  for (const metafields of chunks(cleared, METAFIELDS_PER_CALL)) {
    await run(
      `mutation DeleteMetafields($metafields: [MetafieldIdentifierInput!]!) {
        result: metafieldsDelete(metafields: $metafields) { userErrors { field message } }
      }`,
      { metafields },
    );
  }
}

async function writeStock(inventoryItemId: string, stock: StockPlan[]): Promise<void> {
  const known = stock.filter(({ from }) => from !== null);
  let unknown = stock.filter(({ from }) => from === null);
  if (unknown.length) {
    // Shopify führt neue Varianten an manchen Standorten von selbst.
    const { inventoryItem } = await adminQuery<{
      inventoryItem: { inventoryLevels: { nodes: { location: { id: string } }[] } };
    }>(
      `query StockedAt($id: ID!) {
        inventoryItem(id: $id) { inventoryLevels(first: 250) { nodes { location { id } } } }
      }`,
      { id: inventoryItemId },
    );
    const stocked = new Set(inventoryItem.inventoryLevels.nodes.map(({ location }) => location.id));
    known.push(...unknown.filter(({ locationId }) => stocked.has(locationId)));
    unknown = unknown.filter(({ locationId }) => !stocked.has(locationId));
  }
  if (known.length) {
    await run(
      `mutation SetStock($input: InventorySetQuantitiesInput!, $key: String!) {
        result: inventorySetQuantities(input: $input) @idempotent(key: $key) {
          userErrors { field message }
        }
      }`,
      {
        key: crypto.randomUUID(),
        input: {
          name: "available",
          reason: "correction",
          quantities: known.map(({ locationId, quantity, from }) => ({
            inventoryItemId,
            locationId,
            quantity,
            changeFromQuantity: from,
          })),
        },
      },
    );
  }
  for (const { locationId, quantity } of unknown) {
    await run(
      `mutation StockAt($inventoryItemId: ID!, $locationId: ID!, $available: Int, $key: String!) {
        result: inventoryActivate(
          inventoryItemId: $inventoryItemId, locationId: $locationId, available: $available
        ) @idempotent(key: $key) { userErrors { field message } }
      }`,
      { inventoryItemId, locationId, available: quantity, key: crypto.randomUUID() },
    );
  }
}

async function writePublications(id: string, { publish, unpublish }: ProductPlan): Promise<void> {
  const channels = (ids: string[]) => ids.map((publicationId) => ({ publicationId }));
  if (publish.length) {
    await run(
      `mutation Publish($id: ID!, $input: [PublicationInput!]!) {
        result: publishablePublish(id: $id, input: $input) { userErrors { field message } }
      }`,
      { id, input: channels(publish) },
    );
  }
  if (unpublish.length) {
    await run(
      `mutation Unpublish($id: ID!, $input: [PublicationInput!]!) {
        result: publishableUnpublish(id: $id, input: $input) { userErrors { field message } }
      }`,
      { id, input: channels(unpublish) },
    );
  }
}

/** Schreibt ein Produkt. Bricht beim ersten Fehler ab; bis dahin Geschriebenes bleibt. */
export async function writePlan(original: ProductPlan): Promise<void> {
  // Neue IDs werden unterwegs eingetragen, die Vorschau soll davon nichts merken.
  const plan: ProductPlan = {
    ...original,
    variants: original.variants.map((variant) => ({ ...variant })),
  };
  const options = productOptions(plan.variants);
  let productId = plan.productId;
  const mediaIds = new Map<string, string>();
  const needsProduct = !productId || Object.keys(plan.input).length || plan.newImages.length;
  if (needsProduct) {
    const product = await writeProduct(plan, options);
    // Die neuen Bilder hängt Shopify hinten an, in der übergebenen Reihenfolge.
    const added = plan.newImages.length ? product.media.nodes.slice(-plan.newImages.length) : [];
    plan.newImages.forEach(({ originalSource }, index) => {
      if (added[index]) mediaIds.set(originalSource, added[index].id);
    });
    const [standard] = product.variants.nodes;
    // Ohne Optionen hat ein neues Produkt schon seine einzige Variante.
    if (!productId && !options.length && plan.variants[0] && standard) {
      plan.variants[0].id = standard.id;
      plan.variants[0].inventoryItemId = standard.inventoryItem.id;
    }
    if (!productId && options.length) await replaceStandardVariant(product, plan.variants);
    productId = product.id;
  }
  const id = productId!;
  const imageId = (image: ImageRef) => {
    const found = "id" in image ? image.id : mediaIds.get(image.source);
    if (!found) throw new Error(t().import.imageFailed);
    return found;
  };

  const needed = plan.variants.flatMap(({ image }) =>
    image && "source" in image ? [imageId(image)] : [],
  );
  if (needed.length) await waitForMedia([...new Set(needed)]);
  await writeVariants(id, plan.variants, imageId);
  await writeMetafields([
    [id, plan.metafields],
    ...plan.variants.map((variant): [string, MetafieldPlan[]] => [variant.id!, variant.metafields]),
  ]);
  for (const { inventoryItemId, stock } of plan.variants) {
    if (stock.length) await writeStock(inventoryItemId!, stock);
  }
  if (plan.altTexts.length) {
    await run(
      `mutation AltTexts($productId: ID!, $media: [UpdateMediaInput!]!) {
        result: productUpdateMedia(productId: $productId, media: $media) {
          mediaUserErrors { field message }
        }
      }`,
      { productId: id, media: plan.altTexts },
    );
  }
  // Aufsteigend verschoben, landet jedes Bild an seinem Platz.
  if (plan.imagePositions.length) {
    await run(
      `mutation SortImages($id: ID!, $moves: [MoveInput!]!) {
        result: productReorderMedia(id: $id, moves: $moves) { mediaUserErrors { field message } }
      }`,
      {
        id,
        moves: plan.imagePositions.map(({ image, position }) => ({
          id: imageId(image),
          newPosition: String(Math.max(0, position - 1)),
        })),
      },
    );
  }
  const positions = plan.variants
    .filter(({ position }) => position !== null)
    .map((variant) => ({ id: variant.id, position: variant.position }));
  if (positions.length > 1 || (positions.length && plan.productId)) {
    await run(
      `mutation SortVariants($productId: ID!, $positions: [ProductVariantPositionInput!]!) {
        result: productVariantsBulkReorder(productId: $productId, positions: $positions) {
          userErrors { field message }
        }
      }`,
      { productId: id, positions },
    );
  }
  await writePublications(id, plan);
}

/**
 * Mit Optionen legt Shopify beim Anlegen des Produkts gleich die erste Kombination an.
 * Sie bekommt die Werte der passenden Variante aus der Datei.
 */
async function replaceStandardVariant(
  product: ProductResult["product"],
  variants: VariantPlan[],
): Promise<void> {
  const [standard] = product.variants.nodes;
  if (!standard) return;
  const { productVariant } = await adminQuery<{
    productVariant: Pick<Variant, "selectedOptions">;
  }>(
    "query FirstVariant($id: ID!) { productVariant(id: $id) { selectedOptions { name value } } }",
    { id: standard.id },
  );
  const match = variants.find((variant) =>
    productVariant.selectedOptions.every(({ name, value }) =>
      variant.options.some((option) => option.name === name && option.value === value),
    ),
  );
  if (!match) throw new Error(t().import.unexpectedVariant);
  match.id = standard.id;
  match.inventoryItemId = standard.inventoryItem.id;
}
