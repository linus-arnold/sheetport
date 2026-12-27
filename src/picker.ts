import { type Column, type ColumnGroup, REQUIRED_HEADERS } from "./columns";
import { type Field, button, element } from "./dom";
import { t } from "./i18n";

interface GroupView {
  node: HTMLElement;
  checkbox: Field;
  badge: Field;
  title: string;
  setOpen: (open: boolean) => void;
  columns: { column: Column; checkbox: Field; node: HTMLElement }[];
}

/** Spaltenauswahl mit aufklappbaren Gruppen und Suche. */
export class ColumnPicker {
  readonly node = element("s-stack", { gap: "base" });
  /** Nur wenn jemand etwas ankreuzt, nicht bei `select` */
  onEdit: () => void = () => {};
  private readonly selected = new Set<string>(REQUIRED_HEADERS);
  private readonly views: GroupView[];

  constructor(
    private readonly groups: ColumnGroup[],
    private readonly onChange: (selected: number, total: number) => void,
  ) {
    this.views = groups.filter((group) => group.columns.length).map((group) => this.group(group));
    const search = element("s-search-field", {
      label: t().searchColumns,
      labelaccessibilityvisibility: "exclusive",
      placeholder: t().searchColumns,
    });
    search.addEventListener("input", () => this.search(search.value));
    this.node.append(
      element(
        "div",
        { class: "picker-tools" },
        element("div", { class: "picker-search" }, search),
        button(t().selectAll, () => this.toggle(this.allColumns(), true)),
        button(t().clearSelection, () => this.toggle(this.allColumns(), false)),
      ),
      ...this.views.map((view) => view.node),
    );
  }

  get columns(): Column[] {
    return this.allColumns().filter((column) => this.selected.has(column.header));
  }

  /** Auch Spalten, die der Shop gerade nicht hat */
  get headers(): string[] {
    return [...this.selected];
  }

  select(headers: Iterable<string>): void {
    this.selected.clear();
    for (const header of [...REQUIRED_HEADERS, ...headers]) this.selected.add(header);
    this.update();
  }

  private allColumns(): Column[] {
    return this.groups.flatMap((group) => group.columns);
  }

  private toggle(columns: Column[], on: boolean): void {
    for (const { header } of columns) {
      if (on || REQUIRED_HEADERS.has(header)) this.selected.add(header);
      else this.selected.delete(header);
    }
    this.update();
    this.onEdit();
  }

  private group({ key, columns }: ColumnGroup): GroupView {
    const title = t().groups[key];
    const checkbox = element("s-checkbox", { label: title });
    checkbox.addEventListener("change", () => this.toggle(columns, checkbox.checked));
    const badge = element("s-badge");
    const list = element("div", { class: "columns" });
    const expand = button("", () => setOpen(Boolean(list.hidden)), { variant: "tertiary" });
    const setOpen = (open: boolean) => {
      list.hidden = !open;
      expand.setAttribute("icon", open ? "chevron-up" : "chevron-down");
      expand.setAttribute("accessibilitylabel", open ? t().collapse(title) : t().expand(title));
    };
    setOpen(false);

    const views = columns.map((column) => {
      const box = element("s-checkbox", {
        label: column.label,
        disabled: REQUIRED_HEADERS.has(column.header),
      });
      box.addEventListener("change", () => this.toggle([column], box.checked));
      return { column, checkbox: box, node: box as HTMLElement };
    });
    list.append(...views.map((view) => view.node));

    const node = element(
      "div",
      { class: "group" },
      element("div", { class: "group-head" }, checkbox, badge, expand),
      list,
    );
    return { node, checkbox, badge, title, setOpen, columns: views };
  }

  private search(text: string): void {
    const needle = text.trim().toLowerCase();
    for (const view of this.views) {
      const groupMatches = view.title.toLowerCase().includes(needle);
      let visible = 0;
      for (const { column, node } of view.columns) {
        const matches =
          groupMatches || `${column.header} ${column.label}`.toLowerCase().includes(needle);
        node.hidden = !matches;
        if (matches) visible++;
      }
      view.node.hidden = visible === 0;
      view.setOpen(needle !== "" && visible > 0);
    }
  }

  private update(): void {
    let total = 0;
    for (const view of this.views) {
      let count = 0;
      for (const { column, checkbox } of view.columns) {
        checkbox.checked = this.selected.has(column.header);
        if (checkbox.checked) count++;
      }
      total += count;
      view.checkbox.checked = count === view.columns.length;
      view.checkbox.indeterminate = count > 0 && count < view.columns.length;
      view.badge.textContent = t().count(count, view.columns.length);
    }
    this.onChange(total, this.allColumns().length);
  }
}
