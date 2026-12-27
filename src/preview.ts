import { type Column, type Row, columnFor } from "./columns";
import { splitList } from "./conditions";
import { type Cell, numericId } from "./format";
import { t } from "./i18n";
import type { ExportData, Media, Part, Product, Variant } from "./load";
import { type ImageRef, type ProductPlan, isWritable, emptyPlan, planProduct } from "./plan";
import type { ImportRow, ImportTable } from "./read-file";
import type { Collection, Shop } from "./shop";
import { METAFIELD_HEADER, STOCKED, compareCells, isEmpty, isNumeric } from "./values";

export type Action = "error" | "delete" | "replace" | "create" | "update" | "unchanged" | "skip";

export interface Change {
  header: string;
  label: string;
  before: Cell;
  after: Cell;
  /** Zu schreibender Wert, wenn die Anzeige davon abweicht (Shopify-IDs statt Namen) */
  value?: string;
  /** Einzelne Einträge, wenn die Anzeige eine Aufzählung ist */
  list?: string[];
}

export interface ItemPreview {
  kind:
    | "variant"
    | "image"
    | "source"
    | "condition"
    | "exclusion"
    | "selection"
    | "excludedProduct"
    | "collection";
  name: string;
  action: "create" | "update" | "delete";
  changes: Change[];
  variant?: Variant;
  /** Optionen der Variante, wie sie nach dem Import sein sollen */
  options?: { name: string; value: string }[];
  /** Ob Shopify den Bestand einer neuen Variante mitzählen soll */
  tracked?: boolean;
  /** Neues Bild der Variante */
  image?: ImageRef;
  media?: Media;
  /** Link eines neuen Bilds */
  source?: string;
  mediaType?: string;
}

/** Ein Produkt oder eine Kollektion in der Vorschau; `P` ist der Plan zum Schreiben. */
export interface EntryPreview<P> {
  title: string;
  rows: number[];
  action: Action;
  changes: Change[];
  items: ItemPreview[];
  errors: string[];
  warnings: string[];
  /** `null`, wenn der Import diesen Eintrag auslässt */
  plan: P | null;
}

export type ProductPreview = EntryPreview<ProductPlan>;

export interface Preview<P = ProductPlan> {
  products: EntryPreview<P>[];
  /** Spalten, die Sheetport nicht kennt */
  unknown: string[];
  /** Spalten mit Änderungen, die Sheetport noch nicht schreiben kann */
  ignored: string[];
}

export const IDENTITY = ["ID", "Handle", "Title"];
const COMMANDS = [
  "Command",
  "Tags Command",
  "Image Command",
  "Variant Command",
  "Variant Barcodes Command",
];
/** Eigene Regeln, nicht Feld gegen Feld verglichen */
const LISTS = ["Tags", "Custom Collections", "Variant Barcodes", "Image Src", "Variant Image"];

/** Spalten, die ein Import nie schreibt */
export const READ_ONLY =
  /^(ID \(Ref\)|Handle \(Ref\)|Import Result|Import Comment|Created At|Updated At|URL|Total Inventory Qty|Row #|Top Row|Collections|Smart Collections|Image (Type|Width|Height)|Variant Inventory Item ID|Inventory (Committed|Reserved|Incoming): .+|Variant Unit Price)$/;

/** Leere Zellen ändern hier nichts, weil Shopify die Felder nicht leeren kann. */
export const KEEP_WHEN_EMPTY =
  /^(Title|Handle|Sort Order|Status|Gift Card|Option\d (Name|Value)|Image Position|Inventory Available: .+|Variant (Position|Price|Inventory Policy|Fulfillment Service|Inventory Qty|Weight Unit|Packed Dimension Unit)|.+ Adjust(: .+)?|(Variant )?Published( At)?: .+|Included \/ .+)$/;

const OPTION = /^Option(\d) (Name|Value)$/;
const ADJUST = / Adjust(?=: |$)/;

const isStocked = (cell: Cell) => String(cell).trim().toLowerCase() === STOCKED.toLowerCase();

const IDENTIFYING = ["ID", "Handle", "Title", "Variant ID", "Variant SKU"];

/** Liest eine Zeile der Datei über die Spaltennamen. */
export class Line {
  constructor(
    readonly row: ImportRow,
    private readonly index: Map<string, number>,
  ) {}

  has(header: string): boolean {
    return this.index.has(header);
  }

  cell(header: string): Cell {
    const index = this.index.get(header);
    return index === undefined ? null : (this.row.cells[index] ?? null);
  }

  text(header: string): string {
    const text = String(this.cell(header) ?? "").trim();
    // „[IGNORE]“ ist kein Name und keine Nummer, an der man ein Produkt erkennt.
    return text === "[IGNORE]" && IDENTIFYING.includes(header) ? "" : text;
  }

  command(header: string, allowed: string[], fallback = "MERGE"): string {
    const command = this.text(header).toUpperCase() || fallback;
    if (!allowed.includes(command)) {
      throw new Error(t().import.unknownCommand(header, this.text(header), this.row.number));
    }
    return command;
  }
}

interface Columns {
  product: Column[];
  variant: Column[];
}

interface Sorted extends Columns {
  unknown: string[];
  parts: Set<Part>;
}

function sortColumns(headers: string[], shop: Shop): Sorted {
  const sorted: Sorted = {
    product: [],
    variant: [],
    unknown: [],
    parts: new Set(),
  };
  for (const header of headers.filter(Boolean)) {
    if (READ_ONLY.test(header)) continue;
    const column = columnFor(header, shop);
    if (!column) {
      sorted.unknown.push(header);
      continue;
    }
    for (const part of column.parts) sorted.parts.add(part);
    // Die Korrektur braucht den aktuellen Bestand als Ausgangswert.
    if (header.startsWith("Inventory ")) sorted.parts.add("levels");
    if (header === "ID" || header === "Variant ID") continue;
    if (COMMANDS.includes(header) || LISTS.includes(header)) continue;
    if (column.parts.includes("media")) continue;
    (column.parts.includes("variants") ? sorted.variant : sorted.product).push(column);
  }
  if (headers.includes("Variant SKU")) sorted.parts.add("variants");
  // Zum Schreiben gebraucht: welche Bilder und Kollektionen es schon gibt
  if (headers.includes("Variant Image")) sorted.parts.add("media");
  if (headers.some((header) => /collection_reference\]$/.test(header)))
    sorted.parts.add("collections");
  return sorted;
}

/** Welche Shopdaten der Vergleich mit dieser Datei braucht */
export function neededParts(table: ImportTable, shop: Shop): Set<Part> {
  return sortColumns(table.headers, shop).parts;
}

export const show = (cell: Cell): Cell => (typeof cell === "string" ? cell.trim() : cell);

export const fileName = (url: string): string => {
  const name = url.split(/[?#]/)[0]!.split("/").pop() ?? "";
  try {
    return decodeURIComponent(name).toLowerCase();
  } catch {
    return name.toLowerCase();
  }
};

/** Shopify hängt bei doppelten Dateinamen eine zufällige Kennung an. */
export const plainName = (url: string) =>
  fileName(url).replace(/_[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}(?=\.|$)/, "");

const mediaUrl = (media: Media) =>
  media.image?.url ?? media.originalSource?.url ?? media.originUrl ?? "";

function findMedia(url: string, media: Media[]): Media[] {
  const exact = media.filter((entry) => fileName(mediaUrl(entry)) === fileName(url));
  return exact.length
    ? exact
    : media.filter((entry) => plainName(mediaUrl(entry)) === plainName(url));
}

/** Wie Shopify aus einem Titel den Handle bildet */
export const toHandle = (title: string) =>
  title
    .toLowerCase()
    .replaceAll("ß", "ss")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

class Lookup {
  readonly byId = new Map<string, Product>();
  readonly byHandle = new Map<string, Product>();
  readonly byTitle = new Map<string, Product[]>();
  readonly ownerOfVariant = new Map<string, Product>();
  readonly bySku = new Map<string, Set<Product>>();

  constructor(readonly data: ExportData) {
    for (const product of data.products) {
      this.byId.set(numericId(product.id), product);
      this.byHandle.set(product.handle, product);
      const title = product.title.trim();
      this.byTitle.set(title, [...(this.byTitle.get(title) ?? []), product]);
      for (const variant of data.variantsByProduct.get(product.id) ?? []) {
        this.ownerOfVariant.set(numericId(variant.id), product);
        if (variant.sku) {
          const owners = this.bySku.get(variant.sku) ?? new Set();
          this.bySku.set(variant.sku, owners.add(product));
        }
      }
    }
  }

  /** Shopify wandelt Großbuchstaben, Umlaute und Leerzeichen in einem Handle selbst um. */
  handle(handle: string): Product | undefined {
    return this.byHandle.get(handle) ?? this.byHandle.get(toHandle(handle));
  }

  variants(product: Product | undefined): Variant[] {
    return product ? (this.data.variantsByProduct.get(product.id) ?? []) : [];
  }
}

interface Group {
  lines: Line[];
  product: Product | undefined;
  errors: string[];
  warnings: string[];
}

/** Sucht das Produkt zu einer Zeile: erst ID, dann Handle, dann Titel, dann Variante. */
function identify(line: Line, lookup: Lookup): { key: string } & Omit<Group, "lines"> {
  const errors: string[] = [];
  const warnings: string[] = [];
  const [id, handle, title] = IDENTITY.map((header) => line.text(header)) as [
    string,
    string,
    string,
  ];
  const result = (key: string, product?: Product) => ({
    key: product?.id ?? key,
    product,
    errors,
    warnings,
  });

  if (id) {
    if (!/^\d+$/.test(id)) {
      errors.push(t().import.brokenId("ID", id));
      return result(`id:${id}:${handle || title}`);
    }
    const product = lookup.byId.get(id);
    if (product) return result("", product);
    warnings.push(t().import.idNotFound(id));
  }
  if (handle) return result(`handle:${toHandle(handle) || handle}`, lookup.handle(handle));
  if (title) {
    const matches = lookup.byTitle.get(title) ?? [];
    if (matches.length > 1) errors.push(t().import.titleNotUnique(title, matches.length));
    return result(`title:${title}`, matches.length === 1 ? matches[0] : undefined);
  }
  const variantId = line.text("Variant ID");
  const sku = line.text("Variant SKU");
  const byVariant = lookup.ownerOfVariant.get(variantId);
  if (byVariant) return result("", byVariant);
  const owners = [...(lookup.bySku.get(sku) ?? [])];
  if (owners.length === 1) return result("", owners[0]);
  errors.push(
    owners.length > 1
      ? t().import.skuNotUnique(sku)
      : variantId || sku
        ? t().import.variantNotFound(sku || variantId)
        : t().import.noIdentity,
  );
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
      if (previous !== key) group.warnings.push(t().import.rowsApart(line.row.number));
    }
    previous = key;
  }
  return [...groups.values()];
}

/** Eine Option, wie das Produkt sie nach dem Import hat */
interface OptionTarget {
  name: string;
  /** Heutiger Name im Shop; `null`, wenn die Option neu ist */
  current: string | null;
  /** Spalte in der Datei (0 bis 2), aus der die Werte kommen */
  column: number | undefined;
}

const DEFAULT_VALUE = "Default Title";

/** Produkte ohne Auswahl haben in Shopify genau eine Variante mit diesem festen Wert. */
const hasNoOptions = (variants: Variant[]) =>
  variants.length === 1 && variants[0]!.selectedOptions[0]?.value === DEFAULT_VALUE;

/** Vergleicht Produkt für Produkt. Fehler werden gesammelt, damit man alle auf einmal sieht. */
class ProductComparison {
  private readonly changes: Change[] = [];
  private readonly items: ItemPreview[] = [];
  private readonly collectionIds: string[] = [];
  private readonly errors: string[];
  private readonly warnings: string[];
  private readonly product: Product | undefined;
  private readonly lines: Line[];
  private readonly first: Line;
  private optionTargets: OptionTarget[] = [];
  /** Varianten, die eine Zeile über ID oder Artikelnummer eindeutig nennt */
  private readonly reserved = new Set<Variant>();

  constructor(
    private readonly group: Group,
    private readonly columns: Columns,
    private readonly lookup: Lookup,
    private readonly shop: Shop,
    private readonly collections: Collection[],
    private readonly decimalComma: boolean,
    private readonly ignored: Set<string>,
    /** Kontrolle nach dem Import: Angelegtes gibt es dann schon, Korrekturen sind verrechnet. */
    private readonly verify: boolean,
    /** Vorhandenes Produkt, an dessen Stelle dieses hier neu angelegt wird */
    private readonly replaced?: Product,
  ) {
    this.product = group.product;
    this.lines = group.lines;
    this.first = group.lines[0]!;
    this.errors = [...group.errors];
    this.warnings = [...new Set(group.warnings)];
  }

  run(): ProductPreview {
    let action: Action = "unchanged";
    try {
      action = this.compare();
    } catch (error) {
      this.errors.push(error instanceof Error ? error.message : String(error));
    }
    let plan: ProductPlan | null = null;
    if (!this.errors.length && !this.verify) {
      try {
        plan = this.plan(action);
      } catch (error) {
        this.errors.push(error instanceof Error ? error.message : String(error));
      }
    }
    const failed = this.errors.length > 0 && action !== "skip";
    return {
      title:
        this.product?.title ||
        this.first.text("Title") ||
        this.first.text("Handle") ||
        t().import.row(this.first.row.number),
      rows: this.lines.map((line) => line.row.number),
      action: failed ? "error" : action,
      changes: this.changes,
      items: this.items,
      errors: failed ? [...new Set(this.errors)] : [],
      warnings: action === "skip" ? [] : [...new Set(this.warnings)],
      plan: failed ? null : plan,
    };
  }

  private plan(action: Action): ProductPlan | null {
    if (action === "delete") {
      return { ...emptyPlan(null), deleteProduct: this.product!.id };
    }
    if (action === "replace") return this.replacement();
    if (action !== "create" && action !== "update") return null;
    const plan = planProduct(this.product, this.changes, this.items, this.shop, this.collectionIds);
    const existing = this.lookup.variants(this.product).length;
    const created = plan.variants.filter(({ id }) => !id).length;
    if (existing && plan.deleteVariants.length >= existing) {
      if (!created) throw new Error(t().import.lastVariant);
      plan.deleteVariantsLast = true;
    }
    const sample = this.items.find((item) => item.action === "update" && item.options)?.options;
    for (const { name, current } of this.optionTargets) {
      if (current && current !== name) plan.options.rename.push({ from: current, to: name });
      const value = sample?.find((option) => option.name === name)?.value;
      if (!current && value) plan.options.create.push({ name, value });
    }
    return plan;
  }

  /** Beim Ersetzen zählt nur die Datei, also wird sie wie ein neues Produkt gelesen. */
  private replacement(): ProductPlan | null {
    const { plan, errors } = new ProductComparison(
      { ...this.group, product: undefined, errors: [], warnings: [] },
      this.columns,
      this.lookup,
      this.shop,
      this.collections,
      this.decimalComma,
      this.ignored,
      false,
      this.product,
    ).run();
    this.errors.push(...errors);
    if (!plan) return null;
    const handle = String(plan.input.handle ?? this.product!.handle);
    return { ...plan, replaces: { id: this.product!.id, handle } };
  }

  private compare(): Action {
    const command = this.first.command("Command", [
      "MERGE",
      "UPDATE",
      "NEW",
      "REPLACE",
      "DELETE",
      "IGNORE",
    ]);
    if (command === "IGNORE") return "skip";
    if (this.verify && command === "DELETE" && !this.product) {
      // Das gelöschte Produkt fehlt jetzt, genau so soll es sein.
      this.errors.length = 0;
      return "unchanged";
    }
    if (this.errors.length) return "error";
    const exists = this.product !== undefined;
    if (command === "NEW" && exists && !this.verify) throw new Error(t().import.alreadyExists);
    if (!exists && (command === "UPDATE" || command === "DELETE")) {
      throw new Error(t().import.productNotFound(command));
    }
    if (command === "DELETE") return "delete";
    if (!exists && !this.first.text("Title")) throw new Error(t().import.titleMissing);

    const replace = command === "REPLACE" && exists;
    this.compareProduct(replace);
    this.compareImages(replace);
    this.compareVariants(replace);
    if (replace) {
      this.warnings.push(t().import.replaceWarning);
      return "replace";
    }
    if (!exists) return "create";
    return this.changes.length || this.items.length ? "update" : "unchanged";
  }

  /** Aktueller Wert einer Spalte, genau so wie ihn der Export schreiben würde */
  private current(column: Column, variant?: Variant): Cell {
    if (!this.product) return null;
    const row: Row = {
      product: this.product,
      media: undefined,
      mediaIndex: 0,
      variant,
      isTopRow: true,
      number: 0,
      data: this.lookup.data,
      forImport: true,
    };
    return column.value(row);
  }

  private compareField(line: Line, column: Column, before: Cell): Change | null {
    const { header, label } = column;
    let after = line.cell(header);
    if (typeof after === "string" && after.trim() === "[IGNORE]") return null;
    if (typeof after === "string" && !after.trim()) after = null;
    if (isEmpty(after)) {
      if (KEEP_WHEN_EMPTY.test(header) || isEmpty(before)) return null;
      if (header === "Vendor") after = this.shop.name;
      if (header === "Variant Taxable" || header === "Variant Requires Shipping") after = false;
      if (header === "Variant Weight") after = 0;
    }
    if (header.startsWith("Inventory Available: ") && isStocked(after)) {
      if (!isEmpty(before)) return null;
      after = 0;
    }
    if (METAFIELD_HEADER.test(header) && typeof after === "string") after = this.readable(after);
    if (this.decimalComma && typeof after === "string" && isNumeric(header)) {
      after = after.trim().replace(/^([-+]?\d+),(\d+)$/, "$1.$2");
    }
    const comparison = compareCells(header, before, after);
    if (comparison === "invalid") {
      this.errors.push(t().import.invalidValue(label, String(after), line.row.number));
      return null;
    }
    if (comparison === "same") return null;
    const isMetafield = METAFIELD_HEADER.test(header);
    const value = isMetafield && !isEmpty(after) ? this.referenceIds(header, String(after)) : null;
    const change = { header, label, before, after: show(after), ...(value && { value }) };
    return this.writable(change) ? change : null;
  }

  /** Was Sheetport noch nicht schreiben kann, wird gesammelt gemeldet statt als Änderung gezeigt. */
  private writable({ header, label, after }: Change): boolean {
    if (isWritable(header, this.shop)) return true;
    const isDefault = header === "Variant Fulfillment Service" && after === "manual";
    const byId = header.startsWith("Category") && this.first.has("Category: ID");
    if (!isDefault && !byId) this.ignored.add(label);
    return false;
  }

  /** Macht aus Handles und Dateinamen wieder Shopify-IDs; `null`, wenn es kein Verweis ist. */
  private referenceIds(header: string, value: string): string | null {
    const [, ofVariant, name = "", headerType = ""] = METAFIELD_HEADER.exec(header) ?? [];
    const definitions = ofVariant ? this.shop.variantMetafields : this.shop.productMetafields;
    const type =
      definitions.find((entry) => `${entry.namespace}.${entry.key}` === name.replaceAll("\\.", "."))
        ?.type ?? headerType;
    if (!type.endsWith("_reference")) return null;
    const byName = (entry: string) => {
      const matches = [...this.lookup.data.references].filter(([, known]) => known === entry);
      // Bei gleichnamigen Dateien wäre die Auswahl geraten.
      return matches.length === 1 ? matches[0]![0] : undefined;
    };
    const find = (entry: string): string => {
      if (entry.startsWith("gid://")) return entry;
      const id = type.endsWith("product_reference")
        ? this.lookup.byHandle.get(entry)?.id
        : type.endsWith("collection_reference")
          ? this.collections.find(({ handle }) => handle === entry)?.id
          : byName(entry);
      if (id) return id;
      this.errors.push(t().import.referenceNotFound(entry));
      return entry;
    };
    return type.startsWith("list.")
      ? JSON.stringify(splitList(value).map(find))
      : find(value.trim());
  }

  /** Verweise dürfen als Shopify-ID in der Datei stehen; der Vergleich nutzt die Namen. */
  private readable(value: string): string {
    return value.replace(
      /gid:\/\/shopify\/\w+\/[\w-]+/g,
      (id) => this.lookup.data.references.get(id) ?? id,
    );
  }

  private compareProduct(replace: boolean): void {
    for (const column of this.columns.product) {
      const before = this.current(column);
      if (column.header.startsWith("Category") && this.sameCategory(column.header)) continue;
      const change = this.compareField(this.first, column, before);
      if (!change) continue;
      if (column.header === "Gift Card" && this.product && !replace) {
        this.warnings.push(t().import.giftCardFixed);
        continue;
      }
      if (column.header === "Handle") {
        const other = this.lookup.handle(String(change.after));
        if (other && other === this.product && !replace) continue;
        if (other && other !== this.product && other !== this.replaced) {
          this.errors.push(t().import.handleTaken(String(change.after), other.title));
        }
      }
      this.changes.push(change);
    }
    this.compareTags();
    this.compareCollections();
  }

  /** „Category“ darf Name, Pfad oder ID enthalten. */
  private sameCategory(header: string): boolean {
    const category = this.product?.category;
    const value = this.first.text(header);
    if (!category || !value || header !== "Category") return false;
    const id = numericId(category.id);
    return [category.name, category.fullName, id].includes(value) || value.startsWith(`${id} `);
  }

  private compareTags(): void {
    if (!this.first.has("Tags")) return;
    const before = this.product?.tags ?? [];
    let after = [...before];
    const isSame = (a: string) => (b: string) => a.toLowerCase() === b.toLowerCase();
    let last = "";
    for (const line of this.lines) {
      const command = line.command("Tags Command", ["MERGE", "DELETE", "REPLACE"]);
      const text = line.text("Tags");
      // Produktdaten wiederholen sich in jeder Zeile des Produkts.
      if (text === "[IGNORE]" || `${command}:${text}` === last) continue;
      if (!text && line !== this.first) continue;
      last = `${command}:${text}`;
      const tags = text
        .split(",")
        .map((tag) => tag.trim())
        .filter(Boolean);
      if (command === "REPLACE") after = [];
      if (command === "DELETE") after = after.filter((tag) => !tags.some(isSame(tag)));
      else for (const tag of tags) if (!after.some(isSame(tag))) after.push(tag);
    }
    const key = (tags: string[]) =>
      tags
        .map((tag) => tag.toLowerCase())
        .sort()
        .join("\n");
    if (key(before) !== key(after))
      this.addChange("Tags", before.join(", "), after.join(", "), after);
  }

  private compareCollections(): void {
    const names = splitList(this.first.text("Custom Collections"));
    if (!names.length || names[0] === "[IGNORE]") return;
    const current = (this.product?.collections?.nodes ?? []).map(({ handle }) => handle);
    const added: string[] = [];
    for (const name of names) {
      const collection =
        this.collections.find(({ handle }) => handle === name) ??
        this.collections.find(({ title }) => title === name) ??
        this.collections.find(({ handle }) => handle === toHandle(name));
      const handle = collection?.handle ?? toHandle(name);
      if (current.includes(handle) || added.includes(handle)) continue;
      if (collection?.isSmart) {
        this.warnings.push(t().import.smartCollection(collection.title));
        continue;
      }
      if (!collection) {
        this.warnings.push(t().import.collectionNotFound(name));
        continue;
      }
      added.push(handle);
      this.collectionIds.push(collection.id);
    }
    if (added.length) {
      this.addChange("Custom Collections", current.join(", "), [...current, ...added].join(", "));
    }
  }

  private addChange(header: string, before: string, after: string, list?: string[]): void {
    const { label } = columnFor(header, this.shop)!;
    this.changes.push({
      header,
      label,
      before: before || null,
      after: after || null,
      ...(list && { list }),
    });
  }

  private compareImages(replace: boolean): void {
    if (!this.first.has("Image Src")) return;
    const existing = this.product?.media?.nodes ?? [];
    const listed = new Set<Media>();
    const added = new Set<string>();
    let replaceAll = replace;
    for (const line of this.lines) {
      const sources = line
        .text("Image Src")
        .split(/;\s*(?=https?:)/)
        .map((source) => source.replace(/;$/, "").trim())
        .filter((source) => source && source !== "[IGNORE]");
      if (!sources.length) continue;
      const command = line.command("Image Command", ["MERGE", "DELETE", "REPLACE"]);
      if (command === "REPLACE") replaceAll = true;
      sources.forEach((source, offset) => {
        const matches = findMedia(source, existing);
        if (matches.length > 1) this.warnings.push(t().import.imageNotUnique(fileName(source)));
        const match = matches.find((media) => !listed.has(media)) ?? matches[0];
        const name = fileName(source);
        if (command === "DELETE") {
          if (match) {
            this.items.push({ kind: "image", name, action: "delete", changes: [], media: match });
          } else this.warnings.push(t().import.imageNotFound(name));
          if (match) listed.add(match);
          return;
        }
        const changes = this.imageChanges(line, match, existing, offset);
        if (match) {
          listed.add(match);
          if (changes.length) {
            this.items.push({ kind: "image", name, action: "update", changes, media: match });
          }
        } else if (!added.has(name)) {
          added.add(name);
          this.items.push({
            kind: "image",
            name,
            action: "create",
            changes,
            source,
            mediaType: line.text("Image Type"),
          });
        }
      });
    }
    if (!replaceAll) return;
    for (const media of existing.filter((entry) => !listed.has(entry))) {
      this.items.push({
        kind: "image",
        name: fileName(mediaUrl(media)),
        action: "delete",
        changes: [],
        media,
      });
    }
  }

  private imageChanges(
    line: Line,
    media: Media | undefined,
    existing: Media[],
    offset: number,
  ): Change[] {
    const changes: Change[] = [];
    for (const header of ["Image Position", "Image Alt Text"]) {
      if (!line.has(header)) continue;
      const column = columnFor(header, this.shop)!;
      const before = !media
        ? null
        : header === "Image Position"
          ? // Mehrere Links in einer Zelle zählen ab der angegebenen Position weiter.
            existing.indexOf(media) + 1 - offset
          : media.alt;
      const change = this.compareField(line, column, before);
      if (change) changes.push(change);
    }
    return changes;
  }

  private hasVariant(line: Line): boolean {
    const headers = this.columns.variant.map((column) => column.header);
    return ["Variant ID", "Variant Barcodes", "Variant Image", ...headers].some(
      (header) => !["", "[IGNORE]"].includes(line.text(header)),
    );
  }

  /** Optionen einer Zeile; der Name darf nur in der ersten Zeile des Produkts stehen. */
  private options(line: Line): { name: string; value: string }[] {
    return [1, 2, 3].map((number) => ({
      name: line.text(`Option${number} Name`) || this.first.text(`Option${number} Name`),
      value: line.text(`Option${number} Value`),
    }));
  }

  /** Ordnet die Optionen der Datei denen der Variante zu, zuerst nach Name, sonst nach Position. */
  private optionOf(line: Line, variant: Variant, index: number) {
    const options = this.options(line);
    const name = options[index]?.name.toLowerCase();
    const same = (option: { name: string }) => option.name.toLowerCase() === name;
    const byName = name ? variant.selectedOptions.find(same) : undefined;
    if (byName) return byName;
    const byIndex = variant.selectedOptions[index];
    const claimed = options.some(
      (option) => option.name.toLowerCase() === byIndex?.name.toLowerCase(),
    );
    return claimed ? undefined : byIndex;
  }

  private findVariant(line: Line, variants: Variant[], listed: Set<Variant>): Variant | undefined {
    const id = line.text("Variant ID");
    if (id) {
      if (!/^\d+$/.test(id)) throw new Error(t().import.brokenId("Variant ID", id));
      const match = variants.find((variant) => numericId(variant.id) === id);
      if (match) return match;
      const owner = this.lookup.ownerOfVariant.get(id);
      if (owner && owner !== this.replaced) throw new Error(t().import.foreignVariant(id));
    }
    const sku = line.text("Variant SKU");
    const bySku = sku ? variants.filter((variant) => variant.sku === sku) : [];
    if (bySku.length === 1) return bySku[0];

    const options = this.options(line).filter((option) => option.value);
    if (!options.length) {
      if (bySku.length > 1) throw new Error(t().import.skuNotUnique(sku));
      const [only] = variants;
      // Gelöscht wird nur, was die Zeile eindeutig nennt.
      const isGuess = id !== "" && line.text("Variant Command").toUpperCase() === "DELETE";
      if (only && variants.length === 1 && !isGuess) return only;
      if (this.product) throw new Error(t().import.variantUnclear(line.row.number));
      return undefined;
    }
    const addsOptions = this.optionTargets.some(({ current }) => !current);
    const free = variants.filter((variant) => !listed.has(variant) && !this.reserved.has(variant));
    // Die bisher einzige Variante wird zur ersten Variante aus der Datei.
    if (addsOptions && hasNoOptions(variants)) return free[0];
    const candidates = bySku.length ? bySku : addsOptions ? free : variants;
    const match = candidates.find((variant) =>
      variant.selectedOptions.every((_, index) => {
        const position = this.options(line).findIndex(
          (_, fileIndex) =>
            this.optionOf(line, variant, fileIndex) === variant.selectedOptions[index],
        );
        return this.options(line)[position]?.value === variant.selectedOptions[index]!.value;
      }),
    );
    if (match) return match;
    this.checkOptions(line, variants[0]);
    return undefined;
  }

  /** Eine neue Variante braucht für jede Option des Produkts einen Wert. */
  private checkOptions(line: Line, sample: Variant | undefined): void {
    if (sample) this.targetOptions(line, undefined);
  }

  /** Vergleicht die Optionen der Datei mit denen des Produkts: umbenannt, neu oder gleich. */
  private compareOptions(variants: Variant[]): void {
    const [sample] = variants;
    const isDeleted = (line: Line) => line.text("Variant Command").toUpperCase() === "DELETE";
    const lines = this.lines.filter((line) => this.hasVariant(line) && !isDeleted(line));
    if (!sample) return;
    for (const line of lines) {
      const id = line.text("Variant ID");
      const sku = line.text("Variant SKU");
      const byId = variants.find((variant) => numericId(variant.id) === id);
      const bySku = sku ? variants.filter((variant) => variant.sku === sku) : [];
      const known = byId ?? (bySku.length === 1 ? bySku[0] : undefined);
      if (known) this.reserved.add(known);
    }

    const isValue = (value: string) => value && value !== "[IGNORE]" && value !== DEFAULT_VALUE;
    const columns = [0, 1, 2].map((column) => {
      const options = lines
        .map((line) => this.options(line)[column]!)
        .filter(({ value }) => value !== DEFAULT_VALUE);
      const names = options.map(({ name }) => name).filter((name) => name && name !== "[IGNORE]");
      return { names: [...new Set(names)], isUsed: options.some(({ value }) => isValue(value)) };
    });
    const isPlain = hasNoOptions(variants);
    const targets: OptionTarget[] = isPlain
      ? []
      : sample.selectedOptions.map((option) => {
          const column = [0, 1, 2].find(
            (index) => lines[0] && this.optionOf(lines[0], sample, index) === option,
          );
          const name = column === undefined ? undefined : columns[column]!.names[0];
          return { name: name ?? option.name, current: option.name, column };
        });
    for (const [column, { names, isUsed }] of columns.entries()) {
      if (!isUsed || targets.some((target) => target.column === column)) continue;
      const [name] = names;
      if (!name) throw new Error(t().import.optionWithoutName(column + 1));
      targets.push({ name, current: null, column });
    }
    for (const { name, current, column } of targets) {
      if (name === current) continue;
      if (columns[column!]!.names.length > 1) {
        throw new Error(t().import.optionNames(columns[column!]!.names.join(", ")));
      }
      this.addChange(`Option${column! + 1} Name`, current ?? "", name);
    }
    this.optionTargets = targets;
  }

  /** Optionen einer Variante, wie sie nach dem Import sein sollen */
  private targetOptions(line: Line, variant: Variant | undefined) {
    if (!this.optionTargets.length) return variant?.selectedOptions ?? [];
    const options = this.options(line);
    return this.optionTargets.map(({ name, current, column }) => {
      const isSame = (other: string | null) => (option: { name: string }) =>
        option.name.toLowerCase() === other?.toLowerCase();
      const listed =
        options.find(isSame(name)) ??
        options.find(isSame(current)) ??
        (column === undefined ? undefined : options[column]);
      const fromFile = listed?.value === "[IGNORE]" ? "" : listed?.value;
      const value = fromFile || variant?.selectedOptions.find(isSame(current))?.value;
      if (!value || value === DEFAULT_VALUE) {
        throw new Error(t().import.optionMissing(name, line.row.number));
      }
      return { name, value };
    });
  }

  private compareVariants(replace: boolean): void {
    const variants = this.lookup.variants(this.product);
    const listed = new Set<Variant>();
    const added = new Set<string>();
    let replaceAll = replace;
    let count = 0;
    // Beim Ersetzen entsteht das Produkt neu, seine bisherigen Optionen spielen keine Rolle.
    if (this.product && !replace) this.compareOptions(variants);
    for (const line of this.lines) {
      if (!this.hasVariant(line)) continue;
      count++;
      const command = line.command("Variant Command", ["MERGE", "UPDATE", "DELETE", "REPLACE"]);
      if (command === "REPLACE") replaceAll = true;
      let variant: Variant | undefined;
      try {
        variant = this.findVariant(line, variants, listed);
      } catch (error) {
        if (this.verify && command === "DELETE") continue;
        if (!replace) {
          this.errors.push(error instanceof Error ? error.message : String(error));
          continue;
        }
      }
      if (!variant && command === "DELETE" && this.verify) continue;
      const name = this.variantName(line, variant);
      if (variant) {
        if (listed.has(variant)) this.warnings.push(t().import.variantTwice(name));
        listed.add(variant);
      } else if (command === "UPDATE" || command === "DELETE") {
        this.errors.push(t().import.variantNotFound(name));
        continue;
      }
      if (command === "DELETE") {
        this.items.push({ kind: "variant", name, action: "delete", changes: [], variant });
        continue;
      }
      const changes = this.variantChanges(line, variant);
      const tracked = this.isTracked(line, changes, variant, variants);
      this.checkTracking(changes, tracked, name);
      if (variant) {
        if (changes.length) {
          this.items.push({
            kind: "variant",
            name,
            action: "update",
            changes,
            variant,
            options: replace ? [] : this.targetOptions(line, variant),
            ...this.variantImage(line, variant),
          });
        }
        continue;
      }
      const key = this.options(line)
        .map(({ value }) => value)
        .join("\n");
      if (added.has(key)) this.errors.push(t().import.variantTwice(name));
      added.add(key);
      this.items.push({
        kind: "variant",
        name,
        action: "create",
        changes,
        options: replace ? [] : this.newOptions(line),
        tracked,
        ...this.variantImage(line, undefined),
      });
    }
    const newOption = this.optionTargets.find(({ current }) => !current);
    if (newOption && !replaceAll && variants.some((entry) => !listed.has(entry))) {
      this.errors.push(t().import.optionNeedsAll(newOption.name));
    }
    // Ohne Varianten in der Datei bleibt beim Ersetzen des Produkts keine übrig.
    if (!replaceAll || (!count && !replace)) return;
    for (const variant of variants.filter((entry) => !listed.has(entry))) {
      const name = this.variantName(undefined, variant);
      this.items.push({ kind: "variant", name, action: "delete", changes: [], variant });
    }
  }

  /**
   * Ohne Angabe richtet sich eine neue Variante nach den vorhandenen. Shopify selbst würde
   * bei einem neuen Produkt die erste Variante nicht mitzählen, alle weiteren aber schon.
   */
  private isTracked(
    line: Line,
    changes: Change[],
    variant: Variant | undefined,
    variants: Variant[],
  ): boolean {
    const header = "Variant Inventory Tracker";
    const change = changes.find((entry) => entry.header === header);
    if (change) return !isEmpty(change.after);
    if (variant) return variant.inventoryItem.tracked;
    const isGiven = line.has(header) && line.text(header) !== "[IGNORE]";
    return !isGiven && !this.replaced && (variants[0]?.inventoryItem.tracked ?? false);
  }

  /** Ohne Bestandsverfolgung speichert Shopify die Zahl, zählt aber nicht mit. */
  private checkTracking(changes: Change[], tracked: boolean, name: string): void {
    const setsStock = changes.some(
      ({ header, before, after }) =>
        /^(Inventory Available|Variant Inventory (Qty|Adjust)$)/.test(header) &&
        Number(before ?? 0) !== Number(after),
    );
    if (setsStock && !tracked) this.warnings.push(t().import.notTracked(name));
  }

  /** Optionen einer neuen Variante */
  private newOptions(line: Line) {
    if (this.optionTargets.length) return this.targetOptions(line, undefined);
    const filled = this.options(line).filter(({ value }) => value && value !== DEFAULT_VALUE);
    const expected = this.options(this.first).filter(({ value }) => value).length;
    const isShort = this.first.text("Option1 Value") && filled.length < expected;
    if (filled.some(({ name }) => !name) || isShort) {
      throw new Error(t().import.optionIncomplete(line.row.number));
    }
    return filled;
  }

  private variantImage(line: Line, variant: Variant | undefined): { image?: ImageRef } {
    if (!this.variantImageChange(line, variant)) return {};
    const url = line.text("Variant Image");
    const [existing] = findMedia(url, this.product?.media?.nodes ?? []);
    if (existing) return { image: { id: existing.id } };
    // Dasselbe Bild kann in der Datei auch als Produktbild stehen, mit anderem Zusatz im Link.
    const listed = this.items.find(
      ({ source }) => source !== undefined && fileName(source) === fileName(url),
    );
    return { image: { source: listed?.source ?? url } };
  }

  private variantName(line: Line | undefined, variant: Variant | undefined): string {
    const values =
      variant?.selectedOptions.map(({ value }) => value) ??
      (line ? this.options(line).map(({ value }) => value) : []);
    const name = values.filter((value) => value && value !== "Default Title").join(" / ");
    return name || variant?.sku || line?.text("Variant SKU") || t().import.onlyVariant;
  }

  private variantChanges(line: Line, variant: Variant | undefined): Change[] {
    const changes: Change[] = [];
    for (const column of this.columns.variant) {
      // Der Name einer Option gehört zum Produkt, siehe compareOptions.
      if (OPTION.exec(column.header)?.[2] === "Name") continue;
      const change = ADJUST.test(column.header)
        ? this.adjustment(line, column, variant)
        : this.compareField(line, column, this.currentOfVariant(line, column, variant));
      if (change) changes.push(change);
    }
    const barcodes = this.barcodeChange(line, variant);
    if (barcodes) changes.push(barcodes);
    const image = this.variantImageChange(line, variant);
    if (image) changes.push(image);
    return changes;
  }

  private currentOfVariant(line: Line, column: Column, variant: Variant | undefined): Cell {
    if (!variant) return null;
    const [, number, part] = OPTION.exec(column.header) ?? [];
    if (!number) return this.current(column, variant);
    const option = this.optionOf(line, variant, Number(number) - 1);
    return (part === "Name" ? option?.name : option?.value) ?? null;
  }

  /** Korrekturspalten enthalten den Unterschied, gezeigt wird der neue Bestand. */
  private adjustment(line: Line, column: Column, variant: Variant | undefined): Change | null {
    const change = this.compareField(line, column, null);
    if (!change) return null;
    const delta = Number(change.after);
    if (!delta || this.verify) return null;
    if (this.replaced) throw new Error(t().import.adjustWithReplace);
    const header =
      column.header === "Variant Inventory Adjust"
        ? "Variant Inventory Qty"
        : column.header.replace(ADJUST, "");
    // Leer heißt: An diesem Standort wird die Variante noch nicht geführt.
    const before = variant ? this.current(columnFor(header, this.shop)!, variant) : null;
    return { ...change, before, after: Number(before ?? 0) + delta };
  }

  private barcodeChange(line: Line, variant: Variant | undefined): Change | null {
    if (!line.has("Variant Barcodes")) return null;
    const text = line.text("Variant Barcodes");
    const command = line.command("Variant Barcodes Command", ["MERGE", "DELETE", "REPLACE"]);
    if (text === "[IGNORE]" || (!text && command !== "REPLACE")) return null;
    const column = columnFor("Variant Barcodes", this.shop)!;
    const parse = (list: string) =>
      new Map(
        list
          .split(/(?<!\\);/)
          .map((entry) => entry.trim())
          .filter(Boolean)
          .map((entry) => {
            const [, type, value] = /^(\w+):(.*)$/.exec(entry) ?? [null, "", entry];
            return [value!.trim(), type ? `${type.toLowerCase()}:${value!.trim()}` : value!];
          }),
      );
    const before = String((variant && this.current(column, variant)) ?? "");
    const listed = parse(text);
    const after = command === "REPLACE" ? new Map<string, string>() : parse(before);
    for (const [value, entry] of listed) {
      if (command === "DELETE") after.delete(value);
      // Ohne Typ in der Datei bleibt der vorhandene Typ stehen.
      else after.set(value, entry === value ? (after.get(value) ?? entry) : entry);
    }
    const next = [...after.values()].join("; ");
    const isSame = next.split("; ").sort().join() === before.split("; ").sort().join();
    return isSame
      ? null
      : { header: column.header, label: column.label, before: before || null, after: next || null };
  }

  private variantImageChange(line: Line, variant: Variant | undefined): Change | null {
    const url = line.text("Variant Image");
    if (!url || url === "[IGNORE]") return null;
    const media = variant?.media?.nodes[0];
    if (media && findMedia(url, [media]).length) return null;
    return {
      header: "Variant Image",
      label: columnFor("Variant Image", this.shop)!.label,
      before: media ? fileName(mediaUrl(media)) : null,
      after: fileName(url),
    };
  }
}

export const ORDER: Action[] = [
  "error",
  "delete",
  "replace",
  "create",
  "update",
  "unchanged",
  "skip",
];

/** Berechnet, was ein Import ändern würde. Schreibt nichts. */
export function buildPreview(
  table: ImportTable,
  data: ExportData,
  shop: Shop,
  collections: Collection[],
  verify = false,
): Preview {
  const { headers } = table;
  if (![...IDENTITY, "Variant ID", "Variant SKU"].some((header) => headers.includes(header))) {
    throw new Error(t().import.noIdentityColumn);
  }
  const { unknown, ...columns } = sortColumns(headers, shop);
  const index = new Map(headers.map((header, position) => [header, position]));
  const lookup = new Lookup(data);
  const ignored = new Set<string>();
  const groups = groupLines(
    table.rows.map((row) => new Line(row, index)),
    lookup,
  );
  const products = groups.map((group) =>
    new ProductComparison(
      group,
      columns,
      lookup,
      shop,
      collections,
      table.decimalComma ?? false,
      ignored,
      verify,
    ).run(),
  );
  products.sort((a, b) => ORDER.indexOf(a.action) - ORDER.indexOf(b.action));
  return { products, unknown, ignored: [...ignored] };
}
