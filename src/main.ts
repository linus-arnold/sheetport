import "./style.css";
import { adminQuery } from "./admin";
import { columnGroups } from "./columns";
import { type Option, button, element, select } from "./dom";
import { type FileFormat, download, exportFileName, toCsv, toExcel } from "./file";
import { type Filter, NO_FILTER, toSearchQuery } from "./filter";
import { ColumnPicker } from "./picker";
import { loadPresets, savePresets } from "./presets";
import { type Shop, loadShop } from "./shop";
import { exportTable } from "./table";

const app = document.querySelector<HTMLElement>("#app")!;

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

const banner = (tone: string, heading: string, text: string) =>
  element("s-banner", { tone, heading }, text);

const allOr = (names: string[]): Option[] => [
  { value: "", label: "Alle" },
  ...names.map((name) => ({ value: name, label: name })),
];

function filterSection(shop: Shop, filter: Filter) {
  const count = element("s-text", { color: "subdued" });
  let request = 0;
  const showCount = async () => {
    const current = ++request;
    count.textContent = "Produkte werden gezählt …";
    let text: string;
    try {
      const { productsCount } = await adminQuery<{ productsCount: { count: number } | null }>(
        "query Count($query: String) { productsCount(query: $query, limit: null) { count } }",
        { query: toSearchQuery(filter) },
      );
      text = `${productsCount?.count ?? 0} Produkte passen zum Filter`;
    } catch (error) {
      text = `Zählen fehlgeschlagen: ${message(error)}`;
    }
    // Nur die Antwort auf die letzte Änderung anzeigen.
    if (current === request) count.textContent = text;
  };
  const field = (label: string, key: keyof Filter, options: Option[]) => {
    const node = select(label, options, (value) => {
      filter[key] = value;
      void showCount();
    });
    return { key, node };
  };
  const fields = [
    field("Status", "status", [
      { value: "", label: "Alle" },
      { value: "active", label: "Aktiv" },
      { value: "draft", label: "Entwurf" },
      { value: "archived", label: "Archiviert" },
      { value: "unlisted", label: "Nicht gelistet" },
    ]),
    field("Hersteller", "vendor", allOr(shop.vendors)),
    field("Produkttyp", "type", allOr(shop.types)),
    field("Tag", "tag", allOr(shop.tags)),
    field("Kollektion", "collectionId", [
      { value: "", label: "Alle" },
      ...shop.collections.map(({ id, name }) => ({ value: id, label: name })),
    ]),
  ];
  const refresh = () => {
    for (const { key, node } of fields) node.value = filter[key];
    void showCount();
  };
  refresh();
  const node = element(
    "s-section",
    { heading: "Produkte" },
    element("div", { class: "fields" }, ...fields.map((entry) => entry.node)),
    count,
  );
  return { node, refresh };
}

function start(shop: Shop): void {
  const groups = columnGroups(shop);
  const picker = new ColumnPicker(groups);
  picker.select(groups[0]!.columns.map((column) => column.header));

  const filter: Filter = { ...NO_FILTER };
  const filters = filterSection(shop, filter);

  let format: FileFormat = "xlsx";
  const formatField = select(
    "Format",
    [
      { value: "xlsx", label: "Excel (.xlsx)" },
      { value: "csv", label: "CSV (.csv)" },
    ],
    (value) => (format = value as FileFormat),
  );
  formatField.value = format;

  const status = element("div");

  const presets = loadPresets();
  const presetField = element("s-select", { label: "Gespeicherte Vorlage" });
  const showPresets = (current: string) => {
    presetField.replaceChildren(
      element("s-option", { value: "" }, "Keine"),
      ...Object.keys(presets).map((name) => element("s-option", { value: name }, name)),
    );
    presetField.value = current;
  };
  showPresets("");
  presetField.addEventListener("change", () => {
    const preset = presets[presetField.value];
    if (!preset) return;
    picker.select(preset.headers);
    Object.assign(filter, preset.filter);
    filters.refresh();
    format = formatField.value = preset.format;
    nameField.value = presetField.value;
  });
  const nameField = element("s-text-field", { label: "Name der Vorlage" });
  const storePresets = (current: string) => {
    try {
      savePresets(presets);
      showPresets(current);
    } catch (error) {
      status.replaceChildren(
        banner("critical", "Vorlage konnte nicht gespeichert werden", message(error)),
      );
    }
  };
  const presetSection = element(
    "s-section",
    { heading: "Vorlage" },
    element(
      "div",
      { class: "fields" },
      presetField,
      nameField,
      element(
        "s-stack",
        { direction: "inline", gap: "small" },
        button("Speichern", () => {
          const name = nameField.value.trim();
          if (!name) return nameField.setAttribute("error", "Bitte gib einen Namen ein");
          nameField.removeAttribute("error");
          presets[name] = {
            headers: picker.columns.map((column) => column.header),
            filter: { ...filter },
            format,
          };
          storePresets(name);
        }),
        button("Löschen", () => {
          delete presets[presetField.value];
          storePresets("");
        }),
      ),
    ),
  );

  const exportButton = button("Exportieren", () => void run(), { variant: "primary" });
  const run = async () => {
    exportButton.loading = true;
    const progress = element("s-text", {}, "Export wird vorbereitet …");
    status.replaceChildren(progress);
    try {
      const started = performance.now();
      const table = await exportTable(picker.columns, toSearchQuery(filter), shop, (text) => {
        progress.textContent = `${text} …`;
      });
      if (!table.productCount) {
        status.replaceChildren(banner("warning", "Kein Produkt passt zum Filter", ""));
        return;
      }
      progress.textContent = "Datei wird erstellt …";
      const name = exportFileName(format);
      download(format === "xlsx" ? await toExcel(table) : toCsv(table), name);
      const seconds = Math.max(1, Math.round((performance.now() - started) / 1000));
      status.replaceChildren(
        banner(
          "success",
          "Export fertig",
          `${table.productCount} Produkte in ${table.rows.length} Zeilen, ${seconds} s: ${name}`,
        ),
      );
    } catch (error) {
      status.replaceChildren(banner("critical", "Export fehlgeschlagen", message(error)));
    } finally {
      exportButton.loading = false;
    }
  };

  app.replaceChildren(
    ...(shop.problems.length
      ? [
          banner(
            "warning",
            "Einige Bereiche konnten nicht geladen werden, ihre Spalten fehlen",
            shop.problems.join(" · "),
          ),
        ]
      : []),
    presetSection,
    filters.node,
    element("s-section", { heading: "Spalten" }, picker.node),
    element(
      "s-section",
      { heading: "Datei" },
      element("div", { class: "fields" }, formatField),
      exportButton,
      status,
    ),
  );
}

async function init(): Promise<void> {
  if (window.self === window.top && import.meta.env.MODE !== "development") {
    app.replaceChildren(
      banner(
        "info",
        "Bitte in Shopify öffnen",
        "Sheetport läuft im Shopify-Admin. Dort findest du es unter „Apps“.",
      ),
    );
    return;
  }
  app.replaceChildren(element("s-spinner", { accessibilitylabel: "Shopdaten werden geladen" }));
  try {
    start(await loadShop());
  } catch (error) {
    app.replaceChildren(banner("critical", "Keine Verbindung zum Shop", message(error)));
  }
}

void init();
