import {
  type CollectionColumn,
  type CollectionRow,
  MANUAL_SELECTION,
  collectionColumnFor,
} from "./collection-columns";
import type {
  CollectionData,
  CollectionPart,
  CollectionRecord,
  ProductRef,
  Source,
  SourceSide,
  SourceType,
  VariantRef,
} from "./collection-data";
import {
  type CollectionPlan,
  type SidePlan,
  type SourcePlan,
  arrange,
  emptySide,
  isEmptySide,
  planFields,
} from "./collection-plan";
import {
  type Condition,
  type Match,
  type Side,
  conditionInput,
  conditionKey,
  describeCondition,
  parseCondition,
  splitList,
} from "./conditions";
import { type Cell, numericId } from "./format";
import { importTexts, t } from "./i18n";
import {
  type Action,
  type Change,
  type EntryPreview,
  IDENTITY,
  type ItemPreview,
  KEEP_WHEN_EMPTY,
  Line,
  ORDER,
  type Preview,
  READ_ONLY,
  fileName,
  plainName,
  show,
  toHandle,
} from "./preview";
import type { ImportTable } from "./read-file";
import type { Shop } from "./shop";
import { METAFIELD_HEADER, compareCells, isEmpty, metafieldOf } from "./values";

type CollectionPreview = EntryPreview<CollectionPlan>;

/** Was der Vergleich außer den Kollektionen über den Shop wissen muss */
export interface CollectionContext {
  data: CollectionData;
  products: ProductRef[];
  /** Alle Varianten, wenn die Datei einzelne nennt */
  variants: VariantRef[];
}

/** Eigene Regeln, nicht Feld gegen Feld verglichen */
const OWN_RULES = /^(ID|Command|Image Alt Text|(Source|Inclusion|Condition|Sort): .+)$/;
const SOURCE_COLUMN = /^(Source|Inclusion|Condition): /;
/** So hießen die Spalten in Matrixifys alten Blättern für Kollektionen. */
const OLD_FORMAT = /^(Rule: .+|Must Match|Product: .+)$/;
const UNTITLED = "Untitled Source";

export function neededCollectionParts(table: ImportTable, shop: Shop): Set<CollectionPart> {
  const parts = new Set<CollectionPart>();
  for (const header of table.headers) {
    for (const part of collectionColumnFor(header, shop)?.parts ?? []) parts.add(part);
  }
  // Neue Produkte kommen in manuell sortierten Kollektionen hinten dazu.
  if (parts.has("order")) parts.add("sources");
  return parts;
}

/** Ob die Datei einzelne Varianten nennt; nur dann müssen alle geladen werden. */
export const namesVariants = ({ headers, rows }: ImportTable): boolean =>
  ["Source: Type", "Condition: Value"].some((header) => {
    const index = headers.indexOf(header);
    const isVariant = header === "Source: Type" ? /^variants?$/i : / \| /;
    return (
      index >= 0 && rows.some(({ cells }) => isVariant.test(String(cells[index] ?? "").trim()))
    );
  });

class Lookup {
  readonly byId = new Map<string, CollectionRecord>();
  readonly byHandle = new Map<string, CollectionRecord>();
  readonly byTitle = new Map<string, CollectionRecord[]>();
  private readonly productByHandle: Map<string, ProductRef>;
  private readonly productById: Map<string, ProductRef>;
  private readonly variantsByProduct = new Map<string, VariantRef[]>();

  constructor(readonly context: CollectionContext) {
    for (const collection of context.data.collections) {
      this.byId.set(numericId(collection.id), collection);
      this.byHandle.set(collection.handle, collection);
      const title = collection.title.trim();
      this.byTitle.set(title, [...(this.byTitle.get(title) ?? []), collection]);
    }
    this.productByHandle = new Map(context.products.map((entry) => [entry.handle, entry]));
    this.productById = new Map(context.products.map((entry) => [numericId(entry.id), entry]));
    for (const variant of context.variants) {
      const own = this.variantsByProduct.get(variant.product.id) ?? [];
      this.variantsByProduct.set(variant.product.id, [...own, variant]);
    }
  }

  collection(name: string): CollectionRecord | undefined {
    return (
      this.byHandle.get(name) ?? this.byId.get(numericId(name)) ?? this.byHandle.get(toHandle(name))
    );
  }

  product(name: string): ProductRef | undefined {
    return (
      this.productByHandle.get(name) ??
      this.productById.get(numericId(name)) ??
      this.productByHandle.get(toHandle(name))
    );
  }

  variants(product: ProductRef): VariantRef[] {
    return this.variantsByProduct.get(product.id) ?? [];
  }
}

interface Group {
  lines: Line[];
  collection: CollectionRecord | undefined;
  errors: string[];
  warnings: string[];
}

/** Sucht die Kollektion zu einer Zeile: erst ID, dann Handle, dann Titel. */
function identify(line: Line, lookup: Lookup): { key: string } & Omit<Group, "lines"> {
  const texts = importTexts("collections");
  const errors: string[] = [];
  const warnings: string[] = [];
  const id = line.text("ID");
  const handle = line.text("Handle");
  const title = line.text("Title");
  const result = (key: string, collection?: CollectionRecord) => ({
    key: collection?.id ?? key,
    collection,
    errors,
    warnings,
  });
  if (id) {
    if (!/^\d+$/.test(id)) {
      errors.push(texts.brokenId("ID", id));
      return result(`id:${id}:${handle || title}`);
    }
    const collection = lookup.byId.get(id);
    if (collection) return result("", collection);
    warnings.push(texts.idNotFound(id));
  }
  if (handle) {
    const normal = toHandle(handle) || handle;
    return result(`handle:${normal}`, lookup.byHandle.get(handle) ?? lookup.byHandle.get(normal));
  }
  if (title) {
    const matches = lookup.byTitle.get(title) ?? [];
    if (matches.length > 1) errors.push(texts.titleNotUnique(title, matches.length));
    return result(`title:${title}`, matches.length === 1 ? matches[0] : undefined);
  }
  errors.push(texts.noIdentity);
  return result(`row:${line.row.number}`);
}

function groupLines(lines: Line[], lookup: Lookup): Group[] {
  const groups = new Map<string, Group>();
  let previous: string | undefined;
  for (const line of lines) {
    const { key, ...found } = identify(line, lookup);
    const group = groups.get(key);
    if (!group) groups.set(key, { ...found, lines: [line] });
    else {
      group.lines.push(line);
      if (previous !== key) {
        group.warnings.push(importTexts("collections").rowsApart(line.row.number));
      }
    }
    previous = key;
  }
  return [...groups.values()];
}

interface SourceGroup {
  key: string;
  lines: Line[];
  type: SourceType | undefined;
  title: string;
}

/** Eine von Hand gewählte Zeile, aufgelöst auf Shopify-IDs */
interface Pick {
  key: string;
  name: string;
  productId: string;
  variantId?: string;
}

const EMPTY_SIDE: SourceSide = { match: null, conditions: [], selections: [] };
const isManual = (line: Line) =>
  line.text("Condition: Field").toLowerCase() === MANUAL_SELECTION.toLowerCase();

class CollectionComparison {
  private readonly texts = importTexts("collections");
  private readonly changes: Change[] = [];
  private readonly items: ItemPreview[] = [];
  private readonly errors: string[];
  private readonly warnings: string[];
  private readonly collection: CollectionRecord | undefined;
  private readonly lines: Line[];
  private readonly first: Line;
  private readonly sources: SourcePlan[] = [];
  private readonly deleteSources: string[] = [];
  private positions: CollectionPlan["positions"] = [];
  /** Produkte, die der Import von Hand hinzufügt */
  private readonly added: ProductRef[] = [];
  /** Von Hand gewählte Produkte, die der Import entfernt */
  private readonly dropped = new Set<string>();

  constructor(
    private readonly group: Group,
    private readonly columns: CollectionColumn[],
    private readonly lookup: Lookup,
    private readonly shop: Shop,
    private readonly decimalComma: boolean,
    private readonly ignored: Set<string>,
    /** Kontrolle nach dem Import: Angelegtes gibt es dann schon. */
    private readonly verify: boolean,
    /** Vorhandene Kollektion, an deren Stelle diese hier neu angelegt wird */
    private readonly replaced?: CollectionRecord,
  ) {
    this.collection = group.collection;
    this.lines = group.lines;
    this.first = group.lines[0]!;
    this.errors = [...group.errors];
    this.warnings = [...new Set(group.warnings)];
  }

  run(): CollectionPreview {
    let action: Action = "unchanged";
    let plan: CollectionPlan | null = null;
    try {
      action = this.compare();
      if (!this.errors.length && !this.verify) plan = this.plan(action);
    } catch (error) {
      this.errors.push(error instanceof Error ? error.message : String(error));
    }
    const failed = this.errors.length > 0 && action !== "skip";
    return {
      title:
        this.collection?.title ||
        this.first.text("Title") ||
        this.first.text("Handle") ||
        this.texts.row(this.first.row.number),
      rows: this.lines.map((line) => line.row.number),
      action: failed ? "error" : action,
      changes: this.changes,
      items: this.items,
      errors: failed ? [...new Set(this.errors)] : [],
      warnings: action === "skip" ? [] : [...new Set(this.warnings)],
      plan: failed ? null : plan,
    };
  }

  private plan(action: Action): CollectionPlan | null {
    const base: CollectionPlan = {
      collectionId: null,
      input: {},
      metafields: [],
      publish: [],
      unpublish: [],
      sources: [],
      deleteSources: [],
      knownSources: [],
      positions: [],
      deleteCollection: null,
      replaces: null,
    };
    if (action === "delete") return { ...base, deleteCollection: this.collection!.id };
    if (action === "replace") return this.replacement();
    if (action !== "create" && action !== "update") return null;
    return {
      ...base,
      ...planFields(this.collection, this.changes, this.shop),
      sources: this.sources,
      deleteSources: this.deleteSources,
      knownSources: this.collection?.sources.map(({ id }) => id) ?? [],
      positions: this.positions,
    };
  }

  /** Beim Ersetzen zählt nur die Datei, also wird sie wie eine neue Kollektion gelesen. */
  private replacement(): CollectionPlan | null {
    const { plan, errors, items } = new CollectionComparison(
      { ...this.group, collection: undefined, errors: [], warnings: [] },
      this.columns,
      this.lookup,
      this.shop,
      this.decimalComma,
      this.ignored,
      false,
      this.collection,
    ).run();
    this.errors.push(...errors);
    this.items.push(...items);
    if (!plan) return null;
    const handle = String(plan.input.handle ?? this.collection!.handle);
    return { ...plan, replaces: { id: this.collection!.id, handle } };
  }

  private compare(): Action {
    const commands = ["MERGE", "UPDATE", "NEW", "REPLACE", "DELETE", "IGNORE"];
    const command = this.replaced ? "NEW" : this.first.command("Command", commands);
    if (command === "IGNORE") return "skip";
    if (this.verify && command === "DELETE" && !this.collection) {
      // Die gelöschte Kollektion fehlt jetzt, genau so soll es sein.
      this.errors.length = 0;
      return "unchanged";
    }
    if (this.errors.length) return "error";
    const exists = this.collection !== undefined;
    if (command === "NEW" && exists && !this.verify) throw new Error(this.texts.alreadyExists);
    if (!exists && (command === "UPDATE" || command === "DELETE")) {
      throw new Error(this.texts.productNotFound(command));
    }
    if (command === "DELETE") return "delete";
    if (!exists && !this.first.text("Title")) throw new Error(this.texts.titleMissing);

    this.compareFields();
    if (command === "REPLACE" && exists && !this.verify) {
      this.warnings.push(this.texts.replaceWarning);
      return "replace";
    }
    this.compareSources();
    this.comparePositions();
    if (!exists) return "create";
    return this.changes.length || this.items.length ? "update" : "unchanged";
  }

  /** Aktueller Wert einer Spalte, genau so wie ihn der Export schreiben würde */
  private current(column: CollectionColumn): Cell {
    if (!this.collection) return null;
    const row: CollectionRow = {
      collection: this.collection,
      source: undefined,
      product: undefined,
      position: 0,
      isTopRow: true,
      number: 0,
      data: this.lookup.context.data,
    };
    return column.value(row);
  }

  private compareFields(): void {
    for (const column of this.columns) {
      if (OWN_RULES.test(column.header)) continue;
      const change = this.compareField(column);
      if (!change) continue;
      if (column.header === "Handle" && this.isHandleTaken(change)) continue;
      this.changes.push(change);
    }
    this.compareAltText();
  }

  private compareField(column: CollectionColumn): Change | null {
    const { header, label } = column;
    const before = this.current(column);
    let after = this.first.cell(header);
    if (typeof after === "string" && after.trim() === "[IGNORE]") return null;
    if (typeof after === "string" && !after.trim()) after = null;
    if (isEmpty(after) && (KEEP_WHEN_EMPTY.test(header) || isEmpty(before))) return null;
    if (header === "Image Src" && this.isSameImage(String(after ?? ""))) return null;
    if (METAFIELD_HEADER.test(header) && typeof after === "string") {
      after = after.replace(
        /gid:\/\/shopify\/\w+\/[\w-]+/g,
        (id) => this.lookup.context.data.references.get(id) ?? id,
      );
    }
    const comparison = compareCells(header, before, after);
    if (comparison === "same") return null;
    if (comparison === "invalid") {
      this.errors.push(this.texts.invalidValue(label, String(after), this.first.row.number));
      return null;
    }
    if (header.startsWith("Published At: ")) {
      this.ignored.add(label);
      return null;
    }
    const value =
      METAFIELD_HEADER.test(header) && !isEmpty(after)
        ? this.referenceIds(header, String(after))
        : null;
    return { header, label, before, after: show(after), ...(value && { value }) };
  }

  private isHandleTaken({ after }: Change): boolean {
    const other = this.lookup.byHandle.get(toHandle(String(after)));
    if (!other || other === this.replaced) return false;
    if (other !== this.collection) {
      this.errors.push(this.texts.handleTaken(String(after), other.title));
    }
    return true;
  }

  private isSameImage(url: string): boolean {
    const current = this.collection?.image?.url;
    if (!url || !current) return false;
    // Nach dem Hochladen heißt die Datei bei Shopify oft etwas anders.
    return (
      this.verify || fileName(url) === fileName(current) || plainName(url) === plainName(current)
    );
  }

  private compareAltText(): void {
    const column = this.columns.find(({ header }) => header === "Image Alt Text");
    const image = this.changes.find(({ header }) => header === "Image Src");
    const hasImage = image ? !isEmpty(image.after) : Boolean(this.collection?.image);
    const change = column && hasImage && this.compareField(column);
    if (change) this.changes.push(change);
  }

  /** Macht aus Handles und Dateinamen wieder Shopify-IDs; `null`, wenn es kein Verweis ist. */
  private referenceIds(header: string, value: string): string | null {
    const { namespace, key, type: headerType } = metafieldOf(header)!;
    const definition = this.shop.collectionMetafields.find(
      (entry) => entry.namespace === namespace && entry.key === key,
    );
    const type = definition?.type ?? headerType;
    if (!type.endsWith("_reference")) return null;
    const find = (entry: string): string => {
      if (entry.startsWith("gid://")) return entry;
      const known = [...this.lookup.context.data.references].filter(([, name]) => name === entry);
      const id = type.endsWith("product_reference")
        ? this.lookup.product(entry)?.id
        : type.endsWith("collection_reference")
          ? this.lookup.collection(entry)?.id
          : // Bei gleichnamigen Dateien wäre die Auswahl geraten.
            known.length === 1
            ? known[0]![0]
            : undefined;
      if (!id) this.errors.push(this.texts.referenceNotFound(entry));
      return id ?? entry;
    };
    return type.startsWith("list.")
      ? JSON.stringify(splitList(value).map(find))
      : find(value.trim());
  }

  // Quellen: Bedingungen und von Hand gewählte Produkte

  /** Verteilt die Zeilen auf Quellen: nach ID, sonst nach Titel, sonst nach Art. */
  private groupSources(): SourceGroup[] {
    const groups = new Map<string, SourceGroup>();
    let previous: SourceGroup | undefined;
    for (const line of this.lines) {
      const text = (header: string) => {
        const value = line.text(header);
        return value === "[IGNORE]" ? "" : value;
      };
      const isFilled = ["Source: ID", "Source: Type", "Source: Title", "Condition: Field"].some(
        text,
      );
      if (!isFilled) {
        const value = line.text("Condition: Value");
        if (value) this.errors.push(t().conditions.fieldMissing(line.row.number));
        continue;
      }
      const typeText = text("Source: Type");
      // Diese Quellen verwaltet die App, die sie angelegt hat.
      if (/^App\b/i.test(typeText)) continue;
      const type = (["Products", "Variants", "Collections"] as const).find((name) =>
        new RegExp(`^${name}?$`, "i").test(typeText),
      );
      if (typeText && !type) {
        throw new Error(this.texts.invalidValue("Source: Type", typeText, line.row.number));
      }
      const id = text("Source: ID");
      const title = text("Source: Title");
      const description = text("Source: Description");
      const isSame = previous && (!type || type === previous.type);
      const key: string = id
        ? `id:${id}`
        : title || description
          ? `title:${type}:${title}\n${description}`
          : isSame
            ? previous!.key
            : `type:${type ?? "Products"}`;
      const group = groups.get(key) ?? { key, lines: [], type, title };
      group.type ??= type;
      group.lines.push(line);
      groups.set(key, group);
      previous = group;
    }
    return [...groups.values()];
  }

  private findSource(group: SourceGroup, claimed: Set<Source>): Source | undefined {
    const free = (this.collection?.sources ?? []).filter((source) => !claimed.has(source));
    const [line] = group.lines;
    const id = line!.text("Source: ID");
    const byId = id ? free.find((source) => numericId(source.id) === id) : undefined;
    if (byId) return byId;
    const own = free.filter(
      (source) => !this.isLocked(source) && source.type === (group.type ?? "Products"),
    );
    if (!group.title) return own[0];
    const description = line!.text("Source: Description");
    const byTitle = own.filter(({ title }) => title === group.title);
    return byTitle.find((source) => (source.description ?? "") === description) ?? byTitle[0];
  }

  private isLocked(source: Source): boolean {
    return source.app !== null || source.shareable;
  }

  private compareSources(): void {
    if (!this.columns.some(({ header }) => SOURCE_COLUMN.test(header))) return;
    const claimed = new Set<Source>();
    const groups = this.groupSources();
    let replaceAll = false;
    for (const group of groups) {
      const source = this.findSource(group, claimed);
      if (source) claimed.add(source);
      if (source && this.isLocked(source)) {
        this.warnings.push(t().conditions.lockedSource(source.title));
        continue;
      }
      if (source && group.type && group.type !== source.type) {
        throw new Error(t().conditions.sourceTypeFixed(source.title));
      }
      const commands = group.lines.map((line) =>
        line.command("Source: Command", ["MERGE", "DELETE", "REPLACE"]),
      );
      if (commands.includes("DELETE")) {
        if (source) this.removeSource(source);
        else if (!this.verify)
          this.errors.push(
            t().conditions.sourceNotFound(group.title || group.key.replace(/^\w+:/, "")),
          );
        continue;
      }
      const replace = commands.includes("REPLACE");
      if (replace) replaceAll = true;
      this.compareSource(group, source, replace);
    }
    if (!replaceAll) return;
    for (const source of this.collection?.sources ?? []) {
      if (!claimed.has(source) && !this.isLocked(source)) this.removeSource(source);
    }
  }

  private removeSource(source: Source): void {
    this.deleteSources.push(source.id);
    this.items.push({ kind: "source", name: source.title, action: "delete", changes: [] });
  }

  private compareSource(group: SourceGroup, source: Source | undefined, replace: boolean): void {
    const type = source?.type ?? group.type ?? "Products";
    const [line] = group.lines;
    const plan: SourcePlan = {
      id: source?.id ?? null,
      type,
      include: emptySide(),
      exclude: emptySide(),
      collectionIds: null,
    };
    if (!source) {
      plan.title = group.title || UNTITLED;
      plan.description = line!.text("Source: Description");
    }
    // Nur über die ID gefunden kann die Datei einen neuen Titel oder Text meinen.
    if (source && numericId(source.id) === line!.text("Source: ID")) {
      for (const [header, key] of [
        ["Source: Title", "title"],
        ["Source: Description", "description"],
      ] as const) {
        const after = line!.text(header);
        const before = source[key] ?? "";
        const isKept = !line!.has(header) || after === "[IGNORE]" || (!after && key === "title");
        if (isKept || after === before) continue;
        plan[key] = after;
        this.changes.push({
          header,
          label: collectionColumnFor(header, this.shop)!.label,
          before: before || null,
          after: after || null,
        });
      }
    }

    const items = this.items.length;
    let left: number;
    if (type === "Collections") left = this.compareSubCollections(group, source, plan, replace);
    else {
      left = 0;
      for (const side of ["include", "exclude"] as const) {
        const lines = group.lines.filter(
          (entry) => this.sideOf(entry) === side && entry.text("Condition: Field"),
        );
        left += this.compareSide(
          lines,
          side,
          type,
          source?.[side] ?? EMPTY_SIDE,
          plan[side],
          replace,
        );
      }
    }
    const touched =
      plan.title !== undefined ||
      plan.description !== undefined ||
      plan.collectionIds !== null ||
      !isEmptySide(plan.include) ||
      !isEmptySide(plan.exclude);
    if (!left) {
      // Eine Quelle ohne Inhalt lehnt Shopify ab.
      if (source && this.items.length > items) this.removeSource(source);
      else if (!source) {
        const isOnlyInfo = group.lines.every((entry) => !entry.text("Condition: Field"));
        const isUseful = !isOnlyInfo || group.title;
        // Fehlerhafte Zeilen sind schon gemeldet.
        if (isUseful && !this.errors.length)
          this.warnings.push(t().conditions.emptySource(plan.title!));
      }
      return;
    }
    if (!touched) return;
    const isNamed = plan.title !== UNTITLED;
    if (!source && (isNamed || this.collection?.sources.length)) {
      this.items.splice(items, 0, {
        kind: "source",
        name: plan.title!,
        action: "create",
        changes: [],
      });
    }
    this.sources.push(plan);
  }

  private sideOf(line: Line): Side {
    const text = line.text("Inclusion: Type");
    if (!text || /^include$/i.test(text)) return "include";
    if (/^exclude$/i.test(text)) return "exclude";
    throw new Error(this.texts.invalidValue("Inclusion: Type", text, line.row.number));
  }

  /** Vergleicht eine Seite einer Quelle und liefert, wie viele Einträge zum Aufnehmen bleiben. */
  private compareSide(
    lines: Line[],
    side: Side,
    type: SourceType,
    now: SourceSide,
    plan: SidePlan,
    replace: boolean,
  ): number {
    const conditions = this.compareConditions(lines, side, now, plan, replace);
    const picks = this.compareSelections(lines, side, type, now, plan, replace);
    const byCollection = conditions.filter(({ field }) => field === "Collection").length;
    if (byCollection && byCollection < conditions.length + picks && !isEmptySide(plan)) {
      this.errors.push(t().conditions.mixedExclusion);
    }
    if (!byCollection) this.compareMatch(lines, side, now, plan, conditions.length);
    // Bei Kollektionen reicht Shopify immer eine.
    else if (plan.create.length) plan.match = "ANY";
    return side === "include" ? conditions.length + picks : 0;
  }

  private compareConditions(
    lines: Line[],
    side: Side,
    now: SourceSide,
    plan: SidePlan,
    replace: boolean,
  ): Condition[] {
    const existing = new Map(now.conditions.map((entry) => [conditionKey(entry), entry]));
    const listed = new Set<string>();
    const created: Condition[] = [];
    const removed: Condition[] = [];
    for (const line of lines) {
      if (isManual(line)) continue;
      const condition = this.condition(line, side);
      if (!condition) continue;
      const key = conditionKey(condition);
      const command = line.command("Condition: Command", ["MERGE", "DELETE"]);
      const match = existing.get(key);
      if (listed.has(key)) continue;
      listed.add(key);
      if (command === "DELETE") {
        if (match) removed.push(match);
        else if (!this.verify) {
          this.warnings.push(t().conditions.conditionNotFound(describeCondition(condition)));
        }
      } else if (!match) {
        if (condition.relation) created.push(condition);
        else this.errors.push(t().conditions.notCreatable(condition.field));
      }
    }
    if (replace) {
      for (const [key, entry] of existing) if (!listed.has(key)) removed.push(entry);
    } else {
      // Wer in der Datei einen Wert ändert, erwartet nicht, dass der alte zusätzlich bleibt.
      for (const entry of created) {
        const similar = [...existing].filter(
          ([key, { field, relation }]) =>
            !listed.has(key) && field === entry.field && relation === entry.relation,
        );
        for (const [, old] of similar) {
          this.warnings.push(t().conditions.conditionStays(describeCondition(old)));
        }
      }
    }
    const add = (condition: Condition, action: "create" | "delete") =>
      this.items.push({
        kind: side === "exclude" ? "exclusion" : "condition",
        name: describeCondition(condition),
        action,
        changes: [],
      });
    for (const condition of removed) {
      plan.remove.push(condition.id!);
      add(condition, "delete");
    }
    for (const condition of created) {
      add(condition, "create");
      try {
        plan.create.push(
          conditionInput(condition, side, this.shop, (name) => this.collectionId(name)),
        );
      } catch (error) {
        this.errors.push(error instanceof Error ? error.message : String(error));
      }
    }
    return [...now.conditions.filter((entry) => !removed.includes(entry)), ...created];
  }

  private condition(line: Line, side: Side): Condition | null {
    try {
      const condition = parseCondition(
        {
          field: line.text("Condition: Field"),
          relation: line.text("Condition: Relation"),
          value: line.cell("Condition: Value"),
          match: line.text("Condition: Match"),
          decimalComma: this.decimalComma,
        },
        side,
        this.shop,
      );
      // Verglichen wird mit dem Handle, in der Datei darf auch die ID stehen.
      if (condition.field === "Collection") {
        condition.values = condition.values.map(
          (name) => this.lookup.collection(name)?.handle ?? name,
        );
      }
      return condition;
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      this.errors.push(`${this.texts.row(line.row.number)}: ${reason}`);
      return null;
    }
  }

  private collectionId(name: string): string {
    const collection = this.lookup.collection(name);
    if (!collection) throw new Error(this.texts.referenceNotFound(name));
    return collection.id;
  }

  private compareMatch(
    lines: Line[],
    side: Side,
    now: SourceSide,
    plan: SidePlan,
    count: number,
  ): void {
    const texts = lines.map((line) => line.text("Inclusion: Match")).filter(Boolean);
    const parsed = texts.map((text): Match => {
      if (/^all( conditions)?$/i.test(text)) return "ALL";
      if (/^any( conditions?)?$/i.test(text)) return "ANY";
      throw new Error(this.texts.invalidValue("Inclusion: Match", text, lines[0]!.row.number));
    });
    if (new Set(parsed).size > 1) throw new Error(t().conditions.matchConflict);
    const [wanted] = parsed;
    if (wanted && count && now.conditions.length && wanted !== now.match) {
      const name = (match: Match | null) => (match ? t().conditions.matches[match] : null);
      this.changes.push({
        header: "Inclusion: Match",
        label: t().conditions.sides[side],
        before: name(now.match),
        after: name(wanted),
      });
      plan.match = wanted;
    } else if (plan.create.length) plan.match = wanted ?? now.match ?? "ALL";
  }

  /** Löst eine Zeile mit „Manual Selection“ auf; Unbekanntes wird ausgelassen und gemeldet. */
  private picks(line: Line, side: Side, type: SourceType, strict: boolean): Pick[] {
    return splitList(line.text("Condition: Value")).flatMap((entry): Pick[] => {
      const [name = "", ...rest] = entry.split(" | ");
      const product = this.lookup.product(name.trim());
      const missing = (text: string) => {
        // Beim Ersetzen würde eine Lücke das vorhandene Produkt aus der Kollektion werfen.
        (strict ? this.errors : this.warnings).push(text);
        return [];
      };
      if (!product) return missing(t().conditions.productNotFound(name));
      const whole = { key: product.id, name: product.handle, productId: product.id };
      if (type !== "Variants" || side === "exclude") return [whole];
      const title = rest.join(" | ").trim();
      const all = this.lookup.variants(product);
      const found = title
        ? all.filter((variant) => variant.title === title || numericId(variant.id) === title)
        : all;
      if (!found.length) return missing(t().conditions.variantNotFound(entry));
      return found.map((variant) => ({
        key: variant.id,
        name: `${product.handle} | ${variant.title}`,
        productId: product.id,
        variantId: variant.id,
      }));
    });
  }

  private compareSelections(
    lines: Line[],
    side: Side,
    type: SourceType,
    now: SourceSide,
    plan: SidePlan,
    replace: boolean,
  ): number {
    const existing = new Map<string, Pick>();
    for (const { product, variantIds } of now.selections) {
      const base = { name: product.handle, productId: product.id };
      if (type !== "Variants" || side === "exclude") {
        existing.set(product.id, { ...base, key: product.id });
        continue;
      }
      for (const id of variantIds ?? this.lookup.variants(product).map((variant) => variant.id)) {
        const title = this.lookup.context.data.variants.get(id)?.title ?? numericId(id);
        existing.set(id, { ...base, key: id, name: `${product.handle} | ${title}`, variantId: id });
      }
    }
    const listed = new Map<string, Pick>();
    const removed = new Map<string, Pick>();
    for (const line of lines.filter(isManual)) {
      const isDelete = line.command("Condition: Command", ["MERGE", "DELETE"]) === "DELETE";
      for (const pick of this.picks(line, side, type, replace)) {
        if (!isDelete) listed.set(pick.key, pick);
        else if (existing.has(pick.key)) removed.set(pick.key, pick);
      }
    }
    if (replace) {
      for (const [key, pick] of existing) if (!listed.has(key)) removed.set(key, pick);
    }
    const added = [...listed.values()].filter(({ key }) => !existing.has(key) && !removed.has(key));
    const kind = side === "exclude" ? "excludedProduct" : "selection";
    for (const { name } of removed.values()) {
      this.items.push({ kind, name, action: "delete", changes: [] });
    }
    for (const { name } of added) this.items.push({ kind, name, action: "create", changes: [] });
    plan.add = byProduct(added);
    plan.drop = byProduct([...removed.values()]);
    if (side === "include") {
      this.added.push(...added.map(({ productId, name }) => ({ id: productId, handle: name })));
      if (type === "Products") for (const key of removed.keys()) this.dropped.add(key);
    }
    return existing.size - removed.size + added.length;
  }

  private compareSubCollections(
    group: SourceGroup,
    source: Source | undefined,
    plan: SourcePlan,
    replace: boolean,
  ): number {
    const existing = new Map((source?.collections ?? []).map((entry) => [entry.id, entry.handle]));
    const next = replace ? new Map<string, string>() : new Map(existing);
    for (const line of group.lines.filter((entry) => entry.text("Condition: Field"))) {
      if (!isManual(line) || this.sideOf(line) === "exclude") {
        throw new Error(t().conditions.onlyCollections(line.row.number));
      }
      const isDelete = line.command("Condition: Command", ["MERGE", "DELETE"]) === "DELETE";
      for (const name of splitList(line.text("Condition: Value"))) {
        const collection = this.lookup.collection(name);
        if (!collection) this.errors.push(this.texts.referenceNotFound(name));
        else if (isDelete) next.delete(collection.id);
        else next.set(collection.id, collection.handle);
      }
    }
    const difference = (a: Map<string, string>, b: Map<string, string>) =>
      [...a].filter(([id]) => !b.has(id)).map(([, handle]) => handle);
    const removed = difference(existing, next);
    const added = difference(next, existing);
    for (const [names, action] of [
      [removed, "delete"],
      [added, "create"],
    ] as const) {
      for (const name of names) this.items.push({ kind: "collection", name, action, changes: [] });
    }
    if (removed.length || added.length) plan.collectionIds = [...next.keys()];
    return next.size;
  }

  // Reihenfolge

  /** Ob ein entferntes Produkt sicher draußen ist; eine andere Quelle kann es noch aufnehmen. */
  private leaves(id: string): boolean {
    const sources = this.collection?.sources ?? [];
    const isOnlyByHand = [...sources, ...this.sources].every(({ type }) => type === "Products");
    const hasConditions =
      sources.some(({ include }) => include.conditions.length) ||
      this.sources.some(({ include }) => include.create.length);
    const selections = sources.filter(({ include }) =>
      include.selections.some(({ product }) => product.id === id),
    );
    return this.dropped.has(id) && isOnlyByHand && !hasConditions && selections.length < 2;
  }

  private comparePositions(): void {
    if (!this.columns.some(({ header }) => header === "Sort: Position")) return;
    const listed = new Map<string, { product: ProductRef; position: number }>();
    for (const line of this.lines) {
      const text = line.text("Sort: Position");
      const id = line.text("Sort: Product ID");
      const handle = line.text("Sort: Product Handle");
      if (!text || text === "[IGNORE]" || (!id && !handle)) continue;
      const position = Number(this.decimalComma ? text.replace(",", ".") : text);
      if (!Number.isFinite(position)) {
        this.errors.push(this.texts.invalidValue("Sort: Position", text, line.row.number));
        continue;
      }
      const product =
        (id && this.lookup.product(id)) || (handle && this.lookup.product(handle)) || undefined;
      if (product) listed.set(product.id, { product, position });
      else this.warnings.push(t().conditions.productNotFound(handle || id));
    }
    if (!listed.size) return;
    const wanted = this.first.text("Sort Order");
    const isManualOrder =
      wanted && wanted !== "[IGNORE]"
        ? wanted.toLowerCase() === "manual"
        : this.collection?.sortOrder === "MANUAL";
    if (!isManualOrder) {
      this.warnings.push(t().conditions.positionsIgnored);
      return;
    }
    const positions = [...listed.values()].map(({ product, position }) => ({
      id: product.id,
      position,
    }));
    const now = this.lookup.context.data.orders.get(this.collection?.id ?? "") ?? [];
    const inside = new Set(now.map(({ id }) => id));
    const before = [...now, ...this.added.filter(({ id }) => !inside.has(id) && inside.add(id))];
    const names = new Map([
      ...before.map(({ id, handle }): [string, string] => [id, handle]),
      ...[...listed.values()].map(({ product }): [string, string] => [product.id, product.handle]),
    ]);
    const order = before.map(({ id }) => id).filter((id) => !this.leaves(id));
    const after = arrange(order, positions);
    // Über Bedingungen oder andere Kollektionen kann ein Produkt erst beim Import dazukommen.
    const mayGrow = !this.collection || this.sources.length > 0 || !now.length;
    const outside = positions.filter(({ id }) => !inside.has(id));
    if (outside.length && !mayGrow) {
      const handles = outside.map(({ id }) => names.get(id)!).join(", ");
      this.warnings.push(t().conditions.notInCollection(handles));
    }
    const isSame = after.every((id, index) => id === order[index]);
    if (isSame && !(outside.length && mayGrow)) return;
    this.positions = positions;
    // Bei einer neuen Kollektion steht die Reihenfolge ohnehin nur in der Datei.
    if (isSame && !this.collection) return;
    const text = (ids: string[]) => ids.map((id) => names.get(id) ?? numericId(id)).join(", ");
    this.changes.push({
      header: "Sort: Position",
      label: t().groups.sorting,
      before: text(now.map(({ id }) => id)) || (this.collection ? null : text(order)) || null,
      after: text(isSame ? [...order, ...outside.map(({ id }) => id)] : after) || null,
    });
  }
}

/** Shopify nimmt je Produkt einen Eintrag, bei Varianten mit allen gewählten zusammen. */
function byProduct(picks: Pick[]): SidePlan["add"] {
  const products = new Map<string, string[]>();
  for (const { productId, variantId } of picks) {
    products.set(productId, [
      ...(products.get(productId) ?? []),
      ...(variantId ? [variantId] : []),
    ]);
  }
  return [...products].map(([productId, variantIds]) => ({
    productId,
    ...(variantIds.length && { variantIds }),
  }));
}

/** Berechnet, was ein Import an den Kollektionen ändern würde. Schreibt nichts. */
export function buildCollectionPreview(
  table: ImportTable,
  context: CollectionContext,
  shop: Shop,
  verify = false,
): Preview<CollectionPlan> {
  const { headers } = table;
  const texts = importTexts("collections");
  if (headers.some((header) => OLD_FORMAT.test(header))) throw new Error(t().conditions.oldFormat);
  if (!IDENTITY.some((header) => headers.includes(header))) {
    throw new Error(texts.noIdentityColumn);
  }
  const columns: CollectionColumn[] = [];
  const unknown: string[] = [];
  for (const header of headers.filter(Boolean)) {
    const isReadOnly = READ_ONLY.test(header) || header === "Products Count";
    if (isReadOnly) continue;
    const column = collectionColumnFor(header, shop);
    if (column) columns.push(column);
    else unknown.push(header);
  }
  const index = new Map(headers.map((header, position) => [header, position]));
  const lookup = new Lookup(context);
  const ignored = new Set<string>();
  const groups = groupLines(
    table.rows.map((row) => new Line(row, index)),
    lookup,
  );
  const products = groups.map((group) =>
    new CollectionComparison(
      group,
      columns,
      lookup,
      shop,
      table.decimalComma ?? false,
      ignored,
      verify,
    ).run(),
  );
  products.sort((a, b) => ORDER.indexOf(a.action) - ORDER.indexOf(b.action));
  return { products, unknown, ignored: [...ignored] };
}
