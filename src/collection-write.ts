import { adminQuery } from "./admin";
import { loadOrder } from "./collection-data";
import {
  type CollectionPlan,
  type SelectionInput,
  type SidePlan,
  type SourcePlan,
  arrange,
  isEmptySide,
} from "./collection-plan";
import { t } from "./i18n";
import { chunks, replaceEntry, run, sleep, writeMetafields, writePublications } from "./write";

/** So viele Einträge nimmt Shopify in einer Liste höchstens an. */
const SELECTIONS_PER_CALL = 250;
const PRODUCTS_PER_MOVE = 1000;
const JOB_CHECKS = 60;
const JOB_PAUSE_MS = 500;

interface Job {
  id: string;
  done: boolean;
}

interface CollectionResult {
  collection: { id: string; sources: { id: string }[] };
  job?: Job | null;
}

/** Große Änderungen erledigt Shopify im Hintergrund. */
async function waitForJob(job: Job | null | undefined): Promise<void> {
  if (!job || job.done) return;
  for (let check = 0; check < JOB_CHECKS; check++) {
    await sleep(JOB_PAUSE_MS);
    const { job: current } = await adminQuery<{ job: { done: boolean } | null }>(
      "query JobStatus($id: ID!) { job(id: $id) { done } }",
      { id: job.id },
    );
    // Fertige Aufträge räumt Shopify irgendwann weg.
    if (!current || current.done) return;
  }
  throw new Error(t().conditions.jobSlow);
}

const slice = (selections: SelectionInput[], round: number) =>
  selections.slice(round * SELECTIONS_PER_CALL, (round + 1) * SELECTIONS_PER_CALL);

function newSource({ type, title, description, include, exclude, collectionIds }: SourcePlan) {
  const names = { title, ...(description && { description }) };
  if (type === "Collections") return { subCollections: { ...names, collectionIds } };
  const side = ({ match, create, add }: SidePlan) => ({
    ...(match && { matchType: match }),
    ...(create.length && { conditions: create }),
    ...(add.length && { selections: slice(add, 0) }),
  });
  return {
    source: {
      ...names,
      targetType: type.toUpperCase(),
      inclusion: side(include),
      ...(!isEmptySide(exclude) && { exclusion: side(exclude) }),
    },
  };
}

function changedSource(source: SourcePlan, round: number) {
  const { id, type, title, description, include, exclude, collectionIds } = source;
  const names = {
    id,
    ...(round === 0 && title !== undefined && { title }),
    ...(round === 0 && description !== undefined && { description }),
  };
  if (type === "Collections") {
    return { subCollections: { ...names, ...(collectionIds && { collectionIds }) } };
  }
  const side = ({ match, create, remove, add, drop }: SidePlan) => {
    const input = {
      ...(round === 0 && {
        ...(match && { matchType: match }),
        ...(create.length && { conditionsToCreate: create }),
        ...(remove.length && { conditionsToDelete: remove }),
      }),
      ...(slice(add, round).length && { selectionsToAdd: slice(add, round) }),
      ...(slice(drop, round).length && { selectionsToRemove: slice(drop, round) }),
    };
    return Object.keys(input).length ? input : undefined;
  };
  const [inclusion, exclusion] = [side(include), side(exclude)];
  return {
    condition: { ...names, ...(inclusion && { inclusion }), ...(exclusion && { exclusion }) },
  };
}

const rounds = ({ include, exclude }: SourcePlan) =>
  Math.ceil(
    Math.max(...[include, exclude].flatMap(({ add, drop }) => [add.length, drop.length])) /
      SELECTIONS_PER_CALL,
  );

async function updateCollection(id: string, input: object): Promise<CollectionResult> {
  const result = await run<CollectionResult>(
    `mutation UpdateCollection($collection: CollectionUpdateInput!) {
      result: collectionUpdate(collection: $collection) {
        collection { id sources { id } } job { id done } userErrors { field message }
      }
    }`,
    { collection: { id, ...input } },
  );
  await waitForJob(result.job);
  return result;
}

async function createCollection(input: object): Promise<CollectionResult> {
  return run<CollectionResult>(
    `mutation CreateCollection($collection: CollectionCreateInput!) {
      result: collectionCreate(collection: $collection) {
        collection { id sources { id } } userErrors { field message }
      }
    }`,
    { collection: input },
  );
}

const deleteCollection = (id: string) =>
  run(
    `mutation DeleteCollection($input: CollectionDeleteInput!) {
      result: collectionDelete(input: $input) { userErrors { field message } }
    }`,
    { input: { id } },
  );

/** Schreibt alles außer den Vertriebskanälen und trägt die ID einer neuen Kollektion ein. */
async function writeContent(plan: CollectionPlan): Promise<void> {
  const created = plan.sources.filter(({ id }) => !id);
  const changed = plan.sources.filter(({ id }) => id);
  const isNew = !plan.collectionId;
  let result: CollectionResult | null = null;
  if (isNew) {
    result = await createCollection({
      ...plan.input,
      ...(created.length && { sources: created.map(newSource) }),
    });
    plan.collectionId = result.collection.id;
  } else {
    const input = {
      ...plan.input,
      ...(plan.deleteSources.length && { sourcesToDelete: plan.deleteSources }),
      ...(created.length && { sourcesToCreate: created.map(newSource) }),
      ...(changed.length && {
        sourcesToUpdate: changed.map((source) => changedSource(source, 0)),
      }),
    };
    if (Object.keys(input).length) result = await updateCollection(plan.collectionId!, input);
  }
  const id = plan.collectionId!;
  if (created.length) {
    // Neue Quellen hängt Shopify hinten an, in der übergebenen Reihenfolge.
    const added = result!.collection.sources.slice(-created.length);
    created.forEach((source, index) => (source.id = added[index]?.id ?? null));
  }
  for (let round = 1; round < Math.max(0, ...plan.sources.map(rounds)); round++) {
    const more = plan.sources.filter((source) => rounds(source) > round);
    if (more.some((source) => !source.id)) throw new Error(t().noData);
    await updateCollection(id, {
      sourcesToUpdate: more.map((source) => changedSource(source, round)),
    });
  }
  await writeMetafields([[id, plan.metafields]]);
}

async function writeOrder(id: string, positions: CollectionPlan["positions"]): Promise<void> {
  if (!positions.length) return;
  const order = (await loadOrder(id)).map((product) => product.id);
  const target = arrange(order, positions);
  if (target.every((product, index) => product === order[index])) return;
  for (const [index, productIds] of chunks(target, PRODUCTS_PER_MOVE).entries()) {
    const { job } = await run<{ job: Job | null }>(
      `mutation SortCollection($id: ID!, $operation: CollectionReorderOperationInput!) {
        result: collectionReorderProducts(id: $id, operation: $operation) {
          job { id done } userErrors { field message }
        }
      }`,
      {
        id,
        operation: { toPosition: { productIds, at: { index: index * PRODUCTS_PER_MOVE } } },
      },
    );
    await waitForJob(job);
  }
}

/** Schreibt eine Kollektion. Bricht beim ersten Fehler ab; bis dahin Geschriebenes bleibt. */
export async function writeCollection(original: CollectionPlan): Promise<string[]> {
  // Neue IDs werden unterwegs eingetragen, die Vorschau soll davon nichts merken.
  const plan: CollectionPlan = {
    ...original,
    sources: original.sources.map((source) => ({ ...source })),
  };
  if (plan.deleteCollection) {
    await deleteCollection(plan.deleteCollection);
    return [];
  }
  if (plan.replaces) {
    await replaceEntry(plan.replaces, {
      create: async (handle) => {
        plan.input = { ...plan.input, handle };
        await writeContent(plan);
      },
      createdId: () => plan.collectionId,
      remove: deleteCollection,
      exists: async (id) => {
        const { collection } = await adminQuery<{ collection: { id: string } | null }>(
          "query CollectionExists($id: ID!) { collection(id: $id) { id } }",
          { id },
        );
        return collection !== null;
      },
      find: async (handle) => {
        const { collection } = await adminQuery<{ collection: { id: string } | null }>(
          `query CollectionByHandle($identifier: CollectionIdentifierInput!) {
            collection: collectionByIdentifier(identifier: $identifier) { id }
          }`,
          { identifier: { handle } },
        );
        return collection?.id;
      },
    });
    await updateCollection(plan.collectionId!, { handle: plan.replaces.handle });
  } else await writeContent(plan);
  await writePublications(plan.collectionId!, plan);
  await writeOrder(plan.collectionId!, plan.positions);
  return [];
}
