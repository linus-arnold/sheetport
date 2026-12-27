import { banner, button, element, message, primaryButton, progressView } from "./dom";
import type { Cell } from "./format";
import { t } from "./i18n";
import type { ExportData } from "./load";
import {
  type Action,
  type Change,
  type ItemPreview,
  type Preview,
  type ProductPreview,
  buildPreview,
  neededParts,
} from "./preview";
import { type ImportTable, readTable } from "./read-file";
import { type Collection, type Shop, loadCollections } from "./shop";
import { loadFor } from "./table";

const PRODUCTS_PER_PAGE = 50;
const MAX_TEXT = 160;
const CONTEXT = 30;

type Filter = Action | "all" | "warnings";

interface Loaded {
  table: ImportTable;
  data: ExportData;
  collections: Collection[];
}

/** Lange Texte zeigen nur die Stelle rund um den ersten Unterschied. */
function excerpt(text: string, other: string): string {
  if (text.length <= MAX_TEXT) return text;
  let start = 0;
  while (start < text.length && text[start] === other[start]) start++;
  start = Math.max(0, Math.min(start - CONTEXT, text.length - MAX_TEXT));
  const end = start + MAX_TEXT;
  return `${start ? "…" : ""}${text.slice(start, end)}${end < text.length ? "…" : ""}`;
}

const cellText = (cell: Cell) =>
  typeof cell === "boolean" ? String(cell).toUpperCase() : String(cell ?? "");

function valueCell(cell: Cell, other: Cell, className: string): HTMLElement {
  const text = cellText(cell);
  return text
    ? element("td", { class: className }, excerpt(text, cellText(other)))
    : element("td", { class: "value-empty" }, t().import.empty);
}

function changeTable(changes: Change[]): HTMLElement {
  const head = [t().import.field, t().import.before, t().import.after];
  return element(
    "table",
    { class: "changes" },
    element(
      "thead",
      {},
      element("tr", {}, ...head.map((text) => element("th", { scope: "col" }, text))),
    ),
    element(
      "tbody",
      {},
      ...changes.map(({ label, before, after }) =>
        element(
          "tr",
          {},
          element("th", { scope: "row" }, label),
          valueCell(before, after, "value-before"),
          valueCell(after, before, "value-after"),
        ),
      ),
    ),
  );
}

const badge = (action: Action) =>
  element("span", { class: `action action-${action}` }, t().import.actions[action]);

function itemNode({ kind, name, action, changes }: ItemPreview): HTMLElement {
  return element(
    "div",
    { class: "item" },
    element("div", { class: "item-head" }, badge(action), `${t().import[kind]}: ${name}`),
    ...(changes.length ? [changeTable(changes)] : []),
  );
}

const messages = (className: string, texts: string[]) =>
  texts.length
    ? [element("ul", { class: className }, ...texts.map((text) => element("li", {}, text)))]
    : [];

function counts({ changes, items }: ProductPreview): string {
  const variants = items.filter((item) => item.kind === "variant").length;
  const images = items.length - variants;
  return [
    changes.length && t().import.fields(changes.length),
    variants && t().import.variants(variants),
    images && t().import.images(images),
  ]
    .filter(Boolean)
    .join(" · ");
}

function rowRange(rows: number[]): string {
  const [first, last] = [rows[0]!, rows.at(-1)!];
  return t().import.rows(first === last ? String(first) : `${first}–${last}`);
}

function productNode(product: ProductPreview): HTMLElement {
  const details = document.createElement("details");
  details.className = "product";
  details.append(
    element(
      "summary",
      {},
      badge(product.action),
      element("span", { class: "product-title" }, product.title),
      element("span", { class: "product-info" }, counts(product) || rowRange(product.rows)),
    ),
  );
  // Tausende Tabellen auf einmal wären langsam, darum erst beim Aufklappen.
  details.addEventListener(
    "toggle",
    () => {
      const { changes, items } = product;
      details.append(
        element(
          "div",
          { class: "product-body" },
          element("p", { class: "hint" }, rowRange(product.rows)),
          ...(changes.length ? [changeTable(changes)] : []),
          ...items.map(itemNode),
          ...(changes.length || items.length ? [] : [element("p", {}, t().import.nothingHere)]),
        ),
      );
    },
    { once: true },
  );
  // Fehler und Warnungen stehen außerhalb, damit sie auch zugeklappt zu sehen sind.
  return element(
    "div",
    { class: "product-card" },
    details,
    ...messages("errors", product.errors),
    ...messages("warnings", product.warnings),
  );
}

const WRITES: Action[] = ["delete", "replace", "create", "update"];

/** Ablagefeld auf der Startseite und die eigene Seite, die sich nach dem Ablegen öffnet. */
export class ImportView {
  /** Bereich auf der Startseite */
  readonly start = element("s-section");
  readonly page = element("div", { class: "page" });
  onToggle: () => void = () => {};
  private loaded: Loaded | null = null;
  private error: string | null = null;
  private busy: HTMLElement | null = null;
  private fileName = "";
  private filter: Filter = "all";
  /** Zählt Dateien, damit eine überholte Ladung nichts mehr anzeigt. */
  private run = 0;

  constructor(private readonly shop: Shop) {
    // Neben dem Feld abgelegt würde der Browser die Datei sonst öffnen und die App verlassen.
    for (const type of ["dragover", "drop"]) {
      window.addEventListener(type, (event) => event.preventDefault());
    }
  }

  get isOpen(): boolean {
    return Boolean(this.busy || this.error || this.loaded);
  }

  render(): void {
    this.start.setAttribute("heading", t().import.title);
    this.start.replaceChildren(this.dropZone());

    const back = button(t().import.back, () => this.close(), { icon: "arrow-left" });
    const content = this.busy
      ? [this.busy]
      : this.error
        ? [banner("critical", t().import.failed, this.error)]
        : this.loaded
          ? this.result(this.loaded)
          : [];
    this.page.replaceChildren(
      element("div", { class: "page-head" }, back, element("h2", {}, this.fileName)),
      ...content,
    );
    this.onToggle();
  }

  private dropZone(): HTMLElement {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".xlsx,.csv";
    input.addEventListener("change", () => this.open(input.files?.[0]));
    const zone = element(
      "label",
      { class: "drop-zone" },
      input,
      element("strong", {}, t().import.drop),
      element("span", {}, t().import.choose),
    );
    const highlight = (on: boolean) => zone.classList.toggle("drop-zone-over", on);
    zone.addEventListener("dragover", () => highlight(true));
    zone.addEventListener("dragleave", () => highlight(false));
    zone.addEventListener("drop", (event) => {
      highlight(false);
      void this.open(event.dataTransfer?.files[0]);
    });
    return zone;
  }

  private async open(file: File | undefined): Promise<void> {
    if (!file) return;
    const run = ++this.run;
    this.loaded = null;
    this.error = null;
    this.filter = "all";
    this.fileName = file.name;
    const { productCount, variantCount } = this.shop;
    try {
      const reading = progressView(1);
      reading.show(t().import.reading);
      this.busy = reading.node;
      this.render();
      const table = await readTable(file);
      const parts = neededParts(table, this.shop);

      const progress = progressView(productCount + (parts.has("variants") ? variantCount : 0));
      progress.show(t().import.loadingShop, 0);
      this.busy = progress.node;
      this.render();
      const [data, collections] = await Promise.all([
        loadFor(parts, this.shop, (_, loaded) => progress.show(t().import.loadingShop, loaded)),
        parts.has("collections") ? loadCollections() : [],
      ]);
      if (run === this.run) this.loaded = { table, data, collections };
    } catch (error) {
      if (run === this.run) this.error = message(error);
    }
    if (run !== this.run) return;
    this.busy = null;
    this.render();
  }

  private result({ table, data, collections }: Loaded): HTMLElement[] {
    let preview: Preview;
    try {
      preview = buildPreview(table, data, this.shop, collections);
    } catch (error) {
      return [banner("critical", t().import.failed, message(error))];
    }
    const { products, unknown } = preview;
    const list = element("div", { class: "products" });
    const showProducts = () => list.replaceChildren(...this.productNodes(this.filtered(products), 0));
    showProducts();

    return [
      ...(unknown.length
        ? [banner("warning", t().import.unknownColumns, unknown.join(", "))]
        : []),
      element(
        "s-section",
        { heading: t().import.fileSummary(table.rows.length, products.length) },
        element("div", { class: "import" }, this.filters(products, showProducts), list),
      ),
      this.importBar(products),
    ];
  }

  private importBar(products: ProductPreview[]): HTMLElement {
    const pending = products.filter(({ action }) => WRITES.includes(action)).length;
    const failed = products.filter(({ action }) => action === "error").length;
    const start = primaryButton(t().import.start);
    // Schreiben kommt erst, wenn es an einem Testshop geprüft ist.
    start.disabled = true;
    return element(
      "div",
      { class: "action-bar" },
      element(
        "div",
        { class: "action-controls" },
        element(
          "span",
          {},
          pending ? t().import.pending(pending) : t().import.nothingHere,
          ...(failed ? [` · ${t().import.leftOut(failed)}`] : []),
        ),
        element("span", { class: "action-note" }, t().import.notYet),
        start,
      ),
    );
  }

  private close(): void {
    // Eine noch laufende Ladung gilt damit als überholt.
    this.run++;
    this.loaded = null;
    this.error = null;
    this.busy = null;
    this.render();
  }

  private filtered(products: ProductPreview[]): ProductPreview[] {
    if (this.filter === "all") return products;
    if (this.filter === "warnings") return products.filter(({ warnings }) => warnings.length);
    return products.filter(({ action }) => action === this.filter);
  }

  private filters(products: ProductPreview[], onChange: () => void): HTMLElement {
    const actions = Object.keys(t().import.actions) as Action[];
    const options: [Filter, string, number][] = [
      ["all", t().import.all, products.length],
      ...actions.map((action): [Filter, string, number] => [
        action,
        t().import.actions[action],
        products.filter((product) => product.action === action).length,
      ]),
      [
        "warnings",
        t().import.withWarnings,
        products.filter(({ warnings }) => warnings.length).length,
      ],
    ];
    const chips = options
      .filter(([, , count]) => count)
      .map(([filter, label, count]) => {
        const chip = document.createElement("button");
        chip.type = "button";
        chip.className = "chip";
        chip.append(label, element("strong", {}, String(count)));
        chip.setAttribute("aria-pressed", String(filter === this.filter));
        chip.addEventListener("click", () => {
          this.filter = filter;
          for (const other of chips) other.setAttribute("aria-pressed", String(other === chip));
          onChange();
        });
        return chip;
      });
    return element("div", { class: "chips" }, ...chips);
  }

  private productNodes(products: ProductPreview[], start: number): HTMLElement[] {
    const end = start + PRODUCTS_PER_PAGE;
    const nodes = products.slice(start, end).map(productNode);
    const rest = products.length - end;
    if (rest <= 0) return nodes;
    const more = button(t().import.more(Math.min(rest, PRODUCTS_PER_PAGE)), () =>
      more.replaceWith(...this.productNodes(products, end)),
    );
    return [...nodes, more];
  }
}
