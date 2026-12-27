import { AREAS, type OpenedImport, type Plan, withStandardHeaders, writeEntry } from "./area";
import {
  actionBar,
  banner,
  button,
  confirmDialog,
  element,
  message,
  primaryButton,
  progressView,
  toast,
} from "./dom";
import { download, timedFileName, toCsv, toExcel } from "./file";
import type { Cell } from "./format";
import { type AreaKey, type Deletions, importTexts, t } from "./i18n";
import type { Action, Change, EntryPreview, ItemPreview, Preview } from "./preview";
import { type ImportTable, readTable } from "./read-file";
import { type Outcome, resultSheet } from "./result-file";
import { remainingTime } from "./remaining";
import type { Shop } from "./shop";
import { failedMedia } from "./write";

const PRODUCTS_PER_PAGE = 50;
const MAX_TEXT = 160;
const CONTEXT = 30;

type Filter = Action | "all" | "warnings";
type Entry = EntryPreview<Plan>;

interface Loaded {
  table: ImportTable;
  opened: OpenedImport;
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

function counts({ changes, items }: Entry): string {
  const count = (...kinds: ItemPreview["kind"][]) =>
    items.filter(({ kind }) => kinds.includes(kind)).length;
  const variants = count("variant");
  const images = count("image");
  const conditions = count("condition", "exclusion");
  const selections = count("selection", "excludedProduct");
  return [
    changes.length && t().import.fields(changes.length),
    variants && t().import.variants(variants),
    images && t().import.images(images),
    conditions && t().import.conditions(conditions),
    selections && t().import.selections(selections),
  ]
    .filter(Boolean)
    .join(" · ");
}

function rowRange(rows: number[]): string {
  const [first, last] = [rows[0]!, rows.at(-1)!];
  return t().import.rows(first === last ? String(first) : `${first}–${last}`);
}

const outcomeBadge = ({ error }: Outcome, action: Action) =>
  element(
    "span",
    { class: `action action-${error ? "error" : "create"}` },
    error ? t().import.failedShort : action === "delete" ? t().import.deleted : t().import.done,
  );

function productNode(product: Entry, area: AreaKey, outcome?: Outcome): HTMLElement {
  const details = document.createElement("details");
  details.className = "product";
  details.append(
    element(
      "summary",
      {},
      outcome ? outcomeBadge(outcome, product.action) : badge(product.action),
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
          ...(changes.length || items.length
            ? []
            : [
                element(
                  "p",
                  {},
                  product.action === "delete"
                    ? importTexts(area).willDelete
                    : t().import.nothingHere,
                ),
              ]),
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
    ...messages("errors", [...product.errors, ...(outcome?.error ? [outcome.error] : [])]),
    ...messages("warnings", [...product.warnings, ...(outcome?.notes ?? [])]),
  );
}

function deletions(entries: Entry[]): Deletions {
  const result: Deletions = {
    collections: 0,
    replacedCollections: 0,
    conditions: 0,
    removedProducts: 0,
    products: 0,
    replaced: 0,
    variants: 0,
    images: 0,
  };
  for (const { plan, items } of entries) {
    if (!plan) continue;
    if ("collectionId" in plan) {
      if (plan.deleteCollection) result.collections++;
      if (plan.replaces) result.replacedCollections++;
      for (const { kind, action } of items) {
        if (action !== "delete") continue;
        if (kind === "condition" || kind === "exclusion") result.conditions++;
        if (kind === "selection") result.removedProducts++;
      }
      continue;
    }
    if (plan.deleteProduct) result.products++;
    if (plan.replaces) result.replaced++;
    result.variants += plan.deleteVariants.length;
    result.images += plan.deleteImages.length;
  }
  return result;
}

/** Ablagefeld auf der Startseite und die eigene Seite, die sich nach dem Ablegen öffnet. */
export class ImportView {
  /** Bereich auf der Startseite */
  readonly start = element("s-section");
  readonly page = element("div", { class: "page" });
  onToggle: () => void = () => {};
  /** Auf der Startseite gewählter Bereich */
  area: AreaKey = "products";
  private loaded: Loaded | null = null;
  private error: string | null = null;
  private busy: HTMLElement | null = null;
  private fileName = "";
  private filter: Filter = "all";
  private showsAll = false;
  /** Ergebnisse nach der ersten Zeile des Produkts; `null`, solange nichts importiert wurde */
  private outcomes: Map<number, Outcome> | null = null;
  /** Während des Imports gesperrt: Er liefe sonst unsichtbar weiter. */
  private back = element("s-button");
  private total = 0;
  private stopped = false;
  /** Zählt Dateien, damit eine überholte Ladung nichts mehr anzeigt. */
  private run = 0;

  constructor(private readonly shop: Shop) {
    // Neben dem Feld abgelegt würde der Browser die Datei sonst öffnen und die App verlassen.
    for (const type of ["dragover", "drop"]) {
      window.addEventListener(type, (event) => event.preventDefault());
    }
  }

  /** Solange geschrieben wird, darf die Seite nicht neu aufgebaut werden. */
  onBusy: (busy: boolean) => void = () => {};

  /** Texte zum Bereich der Datei, solange noch keine geladen ist, zum gewählten */
  private get texts() {
    return importTexts(this.loaded?.table.area ?? this.area);
  }

  get isOpen(): boolean {
    return Boolean(this.busy || this.error || this.loaded);
  }

  render(): void {
    this.start.setAttribute("heading", importTexts(this.area).title);
    this.start.replaceChildren(this.dropZone());

    this.back = button(t().import.back, () => this.close(), { icon: "arrow-left" });
    const content = this.busy
      ? [this.busy]
      : this.error
        ? [banner("critical", t().import.failed, this.error)]
        : this.loaded
          ? this.result(this.loaded)
          : [];
    this.page.replaceChildren(
      element("div", { class: "page-head" }, this.back, element("h2", {}, this.fileName)),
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
    this.outcomes = null;
    this.showsAll = false;
    this.filter = "all";
    this.fileName = file.name;
    try {
      const reading = progressView(1);
      reading.show(t().import.reading);
      this.busy = reading.node;
      this.render();
      const table = await readTable(file, this.area);
      const area = AREAS[table.area];

      const progress = progressView(
        area.importSize(withStandardHeaders(table, this.shop), this.shop),
      );
      progress.show(t().import.loadingShop, 0);
      this.busy = progress.node;
      this.render();
      const opened = await area.open(
        withStandardHeaders(table, this.shop),
        this.shop,
        (_, loaded) => progress.show(t().import.loadingShop, loaded),
      );
      if (run === this.run) this.loaded = { table, opened };
    } catch (error) {
      if (run === this.run) this.error = message(error);
    }
    if (run !== this.run) return;
    this.busy = null;
    this.render();
  }

  private result({ table, opened }: Loaded): HTMLElement[] {
    let preview: Preview<Plan>;
    try {
      preview = opened.preview();
    } catch (error) {
      return [banner("critical", t().import.failed, message(error))];
    }
    const { products, unknown, ignored } = preview;
    if (this.outcomes) {
      // Was Aufmerksamkeit braucht, steht nach dem Import oben.
      const rank = ({ rows }: Entry) => {
        const outcome = this.outcomes!.get(rows[0]!);
        if (!outcome) return 3;
        return outcome.error ? 0 : outcome.notes.length ? 1 : 2;
      };
      products.sort((a, b) => rank(a) - rank(b));
    }
    const list = element("div", { class: "products" });
    const showProducts = () =>
      list.replaceChildren(...this.productNodes(this.filtered(products), 0));
    showProducts();

    return [
      ...(unknown.length ? [banner("warning", t().import.unknownColumns, unknown.join(", "))] : []),
      ...(ignored.length ? [banner("warning", t().import.ignoredColumns, ignored.join(", "))] : []),
      element(
        "s-section",
        { heading: this.texts.fileSummary(table.rows.length, products.length) },
        element("div", { class: "import" }, this.filters(products, showProducts), list),
      ),
      this.importBar(table, products),
    ];
  }

  private importBar(table: ImportTable, products: Entry[]): HTMLElement {
    const pending = products.filter(({ plan }) => plan);
    const skipped = products.filter(
      ({ plan, action }) => !plan && action !== "unchanged" && action !== "skip",
    ).length;
    if (this.outcomes) {
      const results = [...this.outcomes.values()];
      const failed = results.filter(({ error }) => error).length;
      const left = this.total - results.length;
      return actionBar(
        element("span", {}, t().import.result(results.length - failed, failed, left)),
        button(t().import.resultFile, () => void this.saveResult(table, products)),
      );
    }
    const start = primaryButton(t().import.start);
    start.disabled = !pending.length || !this.shop.canWrite;
    const bar = actionBar(
      element(
        "span",
        {},
        pending.length ? this.texts.pending(pending.length) : t().import.nothingHere,
        ...(skipped ? [` · ${t().import.leftOut(skipped)}`] : []),
      ),
      ...(this.shop.canWrite
        ? []
        : [element("span", { class: "action-note" }, t().import.noWriteAccess)]),
      start,
    );
    start.addEventListener("click", async () => {
      const deletes = t().import.deletes(deletions(pending));
      const confirmed = await confirmDialog(
        this.texts.confirm(pending.length),
        t().import.confirmText,
        {
          cancel: t().import.cancel,
          confirm: deletes.length ? t().import.startDeleting : t().import.start,
        },
        deletes.length
          ? { title: t().import.deletesTitle, items: deletes, check: t().import.deletesCheck }
          : undefined,
      );
      if (confirmed) await this.import(pending, bar);
    });
    return bar;
  }

  /** Gleiche Dateiart wie beim Hochladen, damit sich die Datei wieder importieren lässt. */
  private async saveResult(table: ImportTable, products: Entry[]): Promise<void> {
    try {
      const sheet = resultSheet(table, products, this.outcomes!);
      const isCsv = table.decimalComma !== undefined;
      // Mit Komma als Trenner würde „8,50“ beim nächsten Import nicht mehr als Zahl erkannt.
      const blob = isCsv
        ? toCsv(sheet, table.decimalComma ? ";" : ",")
        : await toExcel(sheet, AREAS[table.area].sheet);
      download(blob, timedFileName("Import_Result", isCsv ? "csv" : "xlsx"));
    } catch (error) {
      toast(message(error));
    }
  }

  /** Schreibt genau das, was die Vorschau zeigt, Produkt für Produkt. */
  private async import(products: Entry[], bar: HTMLElement): Promise<void> {
    const outcomes = new Map<number, Outcome>();
    const newMedia = new Map<string, Outcome>();
    this.total = products.length;
    this.stopped = false;
    const progress = progressView(products.length);
    const remaining = remainingTime(products.length);
    let timeLeft = "";
    const stop = button(t().import.stop, () => {
      this.stopped = true;
      stop.disabled = true;
    });
    bar.querySelector(".action-controls")!.replaceChildren(progress.node, stop);
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    this.back.disabled = true;
    this.onBusy(true);
    try {
      for (const [index, { plan, rows }] of products.entries()) {
        if (this.stopped) break;
        progress.show(`${this.texts.importing(index + 1, products.length)}${timeLeft}`, index);
        try {
          const mediaIds = await writeEntry(plan!);
          const outcome: Outcome = { error: null, notes: [] };
          outcomes.set(rows[0]!, outcome);
          for (const id of mediaIds) newMedia.set(id, outcome);
        } catch (error) {
          outcomes.set(rows[0]!, { error: message(error), notes: [this.texts.partlySaved] });
        }
        const ms = remaining.finished(index + 1);
        // Unter einer Minute steht das auch so da, sonst wird gerundet.
        const minutes = ms !== null && ms < 60_000 ? 0 : Math.round((ms ?? 0) / 60_000);
        timeLeft = ms === null ? "" : ` · ${t().import.remaining(minutes)}`;
      }
      stop.remove();
      progress.show(t().import.checking);
      await Promise.all([this.verify(outcomes), this.checkMedia(newMedia)]);
    } finally {
      window.removeEventListener("beforeunload", warn);
      this.outcomes = outcomes;
      this.filter = "all";
      this.onBusy(false);
      this.render();
    }
  }

  /** Einen kaputten Bildlink nimmt Shopify zuerst an und meldet ihn erst später. */
  private async checkMedia(newMedia: Map<string, Outcome>): Promise<void> {
    try {
      const failed = await failedMedia([...newMedia.keys()]);
      const affected = new Set([...failed].map((id) => newMedia.get(id)!));
      for (const { notes } of affected) notes.push(t().import.imageFailed);
    } catch (error) {
      for (const { notes } of new Set(newMedia.values())) {
        notes.push(`${t().import.checkFailed}: ${message(error)}`);
      }
    }
  }

  /** Lädt den Shop neu: Was die Datei jetzt noch ändern würde, ist nicht angekommen. */
  private async verify(outcomes: Map<number, Outcome>): Promise<void> {
    try {
      const { products } = await this.loaded!.opened.verify();
      for (const { rows, action, changes, items, errors } of products) {
        const outcome = outcomes.get(rows[0]!);
        if (!outcome || outcome.error) continue;
        if (action === "delete") outcome.notes.push(this.texts.stillThere);
        // Neue Bilder verarbeitet Shopify noch eine Weile weiter.
        const open = [
          ...changes,
          ...items
            .filter((item) => item.kind !== "image" || item.action === "delete")
            .flatMap((item) => (item.changes.length ? item.changes : [{ label: item.name }])),
        ];
        const labels = [...new Set(open.map(({ label }) => label))];
        if (labels.length) outcome.notes.push(t().import.differs(labels.join(", ")));
        outcome.notes.push(...errors);
      }
    } catch (error) {
      for (const outcome of outcomes.values()) {
        if (!outcome.error) outcome.notes.push(`${t().import.checkFailed}: ${message(error)}`);
      }
    }
  }

  private close(): void {
    // Eine noch laufende Ladung gilt damit als überholt.
    this.run++;
    this.loaded = null;
    this.error = null;
    this.busy = null;
    this.outcomes = null;
    this.render();
  }

  private filtered(products: Entry[]): Entry[] {
    if (this.filter === "all") return products;
    if (this.filter === "warnings") return products.filter(({ warnings }) => warnings.length);
    return products.filter(({ action }) => action === this.filter);
  }

  private filters(products: Entry[], onChange: () => void): HTMLElement {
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

  private productNodes(products: Entry[], start: number): HTMLElement[] {
    const end = this.showsAll ? products.length : start + PRODUCTS_PER_PAGE;
    const nodes = products
      .slice(start, end)
      .map((product) =>
        productNode(product, this.loaded!.table.area, this.outcomes?.get(product.rows[0]!)),
      );
    const rest = products.length - end;
    if (rest <= 0) return nodes;
    const next = () => buttons.replaceWith(...this.productNodes(products, end));
    const buttons = element(
      "div",
      { class: "more" },
      button(t().import.more(Math.min(rest, PRODUCTS_PER_PAGE)), next),
      ...(rest > PRODUCTS_PER_PAGE
        ? [
            button(t().import.showAll(products.length), () => {
              this.showsAll = true;
              next();
            }),
          ]
        : []),
    );
    return [...nodes, buttons];
  }
}
