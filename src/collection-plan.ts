import { SORT_ORDERS } from "./collection-columns";
import type { CollectionRecord, SourceType } from "./collection-data";
import type { Match } from "./conditions";
import { importTexts } from "./i18n";
import { MAX_TITLE, type MetafieldPlan, PUBLISHED, isTrue, metafieldPlan, text } from "./plan";
import type { Change } from "./preview";
import type { Shop } from "./shop";
import { METAFIELD_HEADER, isEmpty, metafieldOf } from "./values";

/** Von Hand gewähltes Produkt in der Form der Admin-API */
export interface SelectionInput {
  productId: string;
  variantIds?: string[];
}

export interface SidePlan {
  match?: Match;
  create: Record<string, unknown>[];
  remove: string[];
  add: SelectionInput[];
  drop: SelectionInput[];
}

export interface SourcePlan {
  /** `null` bei einer neuen Quelle */
  id: string | null;
  type: SourceType;
  title?: string;
  description?: string;
  include: SidePlan;
  exclude: SidePlan;
  /** Vollständige neue Liste der Unterkollektionen; `null` lässt sie unverändert. */
  collectionIds: string[] | null;
}

/** Alles, was für eine Kollektion geschrieben wird, fertig in der Form der Admin-API. */
export interface CollectionPlan {
  collectionId: string | null;
  input: Record<string, unknown>;
  metafields: MetafieldPlan[];
  publish: string[];
  unpublish: string[];
  sources: SourcePlan[];
  deleteSources: string[];
  /** Quellen, die es vor dem Import schon gab */
  knownSources: string[];
  /** Gewünschte Plätze; einsortiert wird erst, wenn alle Produkte in der Kollektion sind. */
  positions: { id: string; position: number }[];
  /** Die Kollektion wird nur gelöscht. */
  deleteCollection: string | null;
  /** Vorhandene Kollektion, die nach dem Anlegen der neuen gelöscht wird */
  replaces: { id: string; handle: string } | null;
}

export const emptySide = (): SidePlan => ({ create: [], remove: [], add: [], drop: [] });

export const isEmptySide = ({ match, create, remove, add, drop }: SidePlan): boolean =>
  !match && !create.length && !remove.length && !add.length && !drop.length;

/**
 * Setzt die genannten Produkte auf ihre Plätze; alle anderen füllen die Lücken in ihrer
 * bisherigen Reihenfolge. Lücken und Kommazahlen in den Positionen sind erlaubt.
 */
export function arrange(order: string[], positions: { id: string; position: number }[]): string[] {
  const inside = new Set(order);
  const placed = positions
    .filter(({ id }) => inside.has(id))
    .sort((a, b) => a.position - b.position);
  const slots = new Array<string | undefined>(order.length);
  let last = -1;
  placed.forEach(({ id, position }, index) => {
    const latest = order.length - (placed.length - index);
    last = Math.min(Math.max(last + 1, Math.ceil(position) - 1), latest);
    slots[last] = id;
  });
  const named = new Set(placed.map(({ id }) => id));
  const others = order.filter((id) => !named.has(id));
  return Array.from(slots, (id) => id ?? others.shift()!);
}

const FIELDS: Record<string, string> = {
  Handle: "handle",
  Title: "title",
  "Body HTML": "descriptionHtml",
  "Template Suffix": "templateSuffix",
};

/** Übersetzt die geänderten Felder in Schreibbefehle; wirft, wenn etwas nicht aufgeht. */
export function planFields(
  collection: CollectionRecord | undefined,
  changes: Change[],
  shop: Shop,
): Pick<CollectionPlan, "collectionId" | "input" | "metafields" | "publish" | "unpublish"> {
  const texts = importTexts("collections");
  const input: Record<string, unknown> = {};
  const metafields: MetafieldPlan[] = [];
  const publish: string[] = [];
  const unpublish: string[] = [];
  const seo: Partial<CollectionRecord["seo"]> = {};
  const image: { src?: string; altText?: string } = {};
  for (const change of changes) {
    const { header, after } = change;
    const field = FIELDS[header];
    const channel = PUBLISHED.exec(header)?.[1];
    if (header === "Title" && text(after).length > MAX_TITLE) {
      throw new Error(texts.titleTooLong(text(after).length));
    }
    // Shopify übergeht `null` stillschweigend, geleert wird mit einem leeren Text.
    if (field) input[field] = isEmpty(after) ? "" : String(after);
    else if (header === "Sort Order") {
      input.sortOrder = Object.keys(SORT_ORDERS).find(
        (key) => SORT_ORDERS[key]!.toLowerCase() === text(after).toLowerCase(),
      );
    } else if (header === "Image Src") {
      if (isEmpty(after)) input.image = null;
      else {
        if (!/^https?:\/\//i.test(text(after))) throw new Error(texts.noImageLink(text(after)));
        image.src = text(after);
        // Ein neues Bild bringt sonst keinen Alternativtext mit.
        image.altText ??= collection?.image?.altText ?? "";
      }
    } else if (header === "Image Alt Text") image.altText = text(after);
    else if (METAFIELD_HEADER.test(header)) {
      const { namespace, key } = metafieldOf(header)!;
      if (namespace === "global" && key === "title_tag") seo.title = text(after);
      else if (namespace === "global" && key === "description_tag") seo.description = text(after);
      else metafields.push(metafieldPlan(change, collection, shop.collectionMetafields));
    } else if (channel) {
      const { id } = shop.channels.find(({ name }) => name === channel)!;
      if (isTrue(after)) publish.push(id);
      // Eine neue Kollektion ist noch nirgends veröffentlicht.
      else if (collection) unpublish.push(id);
    }
  }
  if (Object.keys(image).length) input.image = image;
  // Ein weggelassener Teil gilt bei Shopify als leer, darum geht immer beides mit.
  if (Object.keys(seo).length) input.seo = { ...collection?.seo, ...seo };
  if (collection && "handle" in input) input.redirectNewHandle = true;
  return { collectionId: collection?.id ?? null, input, metafields, publish, unpublish };
}
