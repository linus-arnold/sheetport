import { type Column, type ColumnGroup, REQUIRED_HEADERS } from "./columns";
import { type Field, button, element } from "./dom";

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
  private readonly selected = new Set<string>(REQUIRED_HEADERS);
  private readonly views: GroupView[];
  private readonly summary = element("s-text", { color: "subdued" });

  constructor(private readonly groups: ColumnGroup[]) {
    this.views = groups.filter((group) => group.columns.length).map((group) => this.group(group));
    const search = element("s-search-field", {
      label: "Spalten durchsuchen",
      labelaccessibilityvisibility: "exclusive",
      placeholder: "Spalten durchsuchen",
    });
    search.addEventListener("input", () => this.search(search.value));
    this.node.append(
      element(
        "s-stack",
        { direction: "inline", gap: "small", alignitems: "center" },
        button("Alle auswählen", () => this.toggle(this.allColumns(), true)),
        button("Auswahl aufheben", () => this.toggle(this.allColumns(), false)),
        this.summary,
      ),
      search,
      ...this.views.map((view) => view.node),
    );
    this.update();
  }

  get columns(): Column[] {
    return this.allColumns().filter((column) => this.selected.has(column.header));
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
  }

  private group({ title, columns }: ColumnGroup): GroupView {
    const checkbox = element("s-checkbox", { label: title });
    checkbox.addEventListener("change", () => this.toggle(columns, checkbox.checked));
    const badge = element("s-badge");
    const list = element("div", { class: "columns" });
    const expand = button("", () => setOpen(Boolean(list.hidden)), { variant: "tertiary" });
    const setOpen = (open: boolean) => {
      list.hidden = !open;
      expand.setAttribute("icon", open ? "chevron-up" : "chevron-down");
      expand.setAttribute("accessibilitylabel", `${title} ${open ? "zuklappen" : "aufklappen"}`);
    };
    setOpen(false);

    const views = columns.map((column) => {
      const box = element("s-checkbox", {
        label: column.label ?? column.header,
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
          groupMatches || `${column.header} ${column.label ?? ""}`.toLowerCase().includes(needle);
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
      view.badge.textContent = `${count} von ${view.columns.length}`;
    }
    this.summary.textContent = `${total} von ${this.allColumns().length} Spalten ausgewählt`;
  }
}
