import type { Area } from "./area";
import type { ColumnGroup, ColumnInfo } from "./columns";
import { button, element, selectField } from "./dom";
import {
  type Condition,
  type Filter,
  conditionsFor,
  filterKind,
  isFilterable,
  needsValue,
} from "./filter";
import { t } from "./i18n";
import { type Collection, type Shop, loadCollections } from "./shop";

/** Filterzeilen über der Spaltenauswahl */
export class FilterList {
  readonly node = element("div", { class: "filters" });
  private collections: Promise<Collection[]> | null = null;

  constructor(
    private readonly area: Area,
    private readonly shop: Shop,
    private readonly groups: ColumnGroup<ColumnInfo>[],
    private readonly filters: Filter[],
    private readonly onChange: () => void,
  ) {
    this.render();
  }

  private changed(): void {
    // Beim Neuzeichnen ginge sonst für die Tastatur die Stelle verloren.
    const controls = () => [...this.node.querySelectorAll<HTMLElement>(".control")];
    const index = controls().findIndex((control) => control === document.activeElement);
    this.render();
    controls()[index]?.focus();
    this.onChange();
  }

  private render(): void {
    const ofVariant = this.filters.some(({ header }) =>
      this.area.columnFor(header, this.shop)?.parts.includes("variants"),
    );
    this.node.replaceChildren(
      ...this.filters.map((filter) => this.row(filter)),
      ...(ofVariant ? [element("p", { class: "hint" }, t().filters.variantHint)] : []),
      element(
        "div",
        {},
        button(
          t().filters.add,
          () => {
            this.filters.push({ header: "Title", condition: "contains", value: "" });
            this.changed();
          },
          { icon: "filter" },
        ),
      ),
    );
  }

  private row(filter: Filter): HTMLElement {
    const groups = this.groups
      .map(({ key, columns }) => ({
        label: t().groups[key],
        options: columns
          .filter(isFilterable)
          .map(({ header, label }) => ({ value: header, label })),
      }))
      .filter(({ options }) => options.length);
    // Ein Feld aus einer Vorlage kann es im Shop nicht mehr geben. Es bleibt sichtbar stehen.
    const known = groups.some(({ options }) =>
      options.some(({ value }) => value === filter.header),
    );
    const field = selectField(
      t().filters.field,
      [...(known ? [] : [{ value: filter.header, label: filter.header }]), ...groups],
      filter.header,
      (header) => {
        filter.header = header;
        filter.condition = conditionsFor(header)[0]!;
        filter.value = filterKind(header) === "status" ? "active" : "";
        this.changed();
      },
    );
    const condition = selectField<Condition>(
      t().filters.condition,
      conditionsFor(filter.header).map((value) => ({
        value,
        label: t().filters.conditions[value],
      })),
      filter.condition,
      (next) => {
        // „ab 1.1.“ und „in den letzten 7 Tagen“ brauchen verschiedene Werte.
        const isOther = (next === "lastDays") !== (filter.condition === "lastDays");
        filter.condition = next;
        if (isOther) filter.value = "";
        this.changed();
      },
    );
    return element(
      "div",
      { class: "filter" },
      field,
      condition,
      needsValue(filter.condition) ? this.valueField(filter) : element("span"),
      // Der Knopf selbst hat keinen eigenen Kasten, den das Raster platzieren könnte.
      element(
        "div",
        {},
        button(
          "",
          () => {
            this.filters.splice(this.filters.indexOf(filter), 1);
            this.changed();
          },
          { icon: "x", variant: "tertiary", accessibilitylabel: t().filters.remove },
        ),
      ),
    );
  }

  private valueField(filter: Filter): HTMLElement {
    const kind = filterKind(filter.header);
    if (kind === "status") {
      const names = Object.entries(t().filters.statuses);
      return selectField(
        t().filters.value,
        names.map(([value, label]) => ({ value, label })),
        filter.value,
        (value) => {
          filter.value = value;
          this.onChange();
        },
      );
    }
    if (kind === "collection") return this.collectionField(filter);
    return this.input(filter);
  }

  private input(filter: Filter): HTMLElement {
    const { condition } = filter;
    const isDays = condition === "lastDays";
    const isDate = !isDays && filterKind(filter.header) === "date";
    const takesOne = isDate || condition === "atLeast" || condition === "atMost";
    const input = element("input", {
      class: "control",
      type: isDays ? "number" : isDate ? "date" : "text",
      min: isDays && "1",
      placeholder: isDays ? t().filters.days : !takesOne && t().filters.several,
      "aria-label": t().filters.value,
    });
    input.value = filter.value;
    input.addEventListener("input", () => {
      filter.value = input.value;
      this.onChange();
    });
    return input;
  }

  /** In der Datei stehen Handles, ausgewählt wird nach Titel. */
  private collectionField(filter: Filter): HTMLElement {
    const holder = element("div", {}, element("s-spinner", { accessibilitylabel: t().loading }));
    this.collections ??= loadCollections();
    this.collections.then(
      (collections) => {
        const wantsSmart = filter.header.startsWith("Smart");
        const options = collections
          .filter(({ isSmart }) => filter.header === "Collections" || isSmart === wantsSmart)
          .map(({ handle, title }) => ({ value: handle, label: title }))
          .sort((a, b) => a.label.localeCompare(b.label));
        const isKnown = options.some(({ value }) => value === filter.value);
        holder.replaceChildren(
          selectField(
            t().filters.value,
            [
              ...(isKnown
                ? []
                : [{ value: filter.value, label: filter.value || t().filters.choose }]),
              ...options,
            ],
            filter.value,
            (value) => {
              filter.value = value;
              this.onChange();
            },
          ),
        );
      },
      () => {
        // Ohne Liste lässt sich der Handle noch eintippen.
        this.collections = null;
        holder.replaceChildren(this.input(filter));
      },
    );
    return holder;
  }
}
