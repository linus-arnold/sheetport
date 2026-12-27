import "./style.css";
import { columnFor, columnGroups } from "./columns";
import {
  actionBar,
  banner,
  element,
  message,
  primaryButton,
  progressView,
  segmented,
  toast,
} from "./dom";
import { type FileFormat, download, timedFileName, toCsv, toExcel } from "./file";
import { isComplete } from "./filter";
import { FilterList } from "./filter-view";
import { type Language, currentLanguage, setLanguage, t } from "./i18n";
import { ImportView } from "./import-view";
import { ColumnPicker } from "./picker";
import { PresetBar } from "./presets";
import { type Shop, loadShop } from "./shop";
import { type ExportChoice, loadLatest, saveLatest } from "./storage";
import { exportTable, partsFor } from "./table";

const app = document.querySelector<HTMLElement>("#app")!;

function render(shop: Shop, choice: ExportChoice, importView: ImportView): void {
  document.documentElement.lang = currentLanguage();

  const selection = element("span");
  let columnCount = "";
  const showSelection = () => {
    const { length } = choice.filters;
    // Ein gemerkter Filter soll beim nächsten Export nicht übersehen werden.
    selection.textContent = length ? `${columnCount} · ${t().filters.active(length)}` : columnCount;
  };
  const groups = columnGroups(shop);
  const picker = new ColumnPicker(groups, (selected, total) => {
    columnCount = t().columnsSelected(selected, total);
    showSelection();
  });
  picker.select(choice.headers);

  const save = () => saveLatest(shop.id, choice);
  const edited = () => {
    choice.headers = picker.headers;
    if (choice.preset !== undefined) {
      delete choice.preset;
      presets.render();
    }
    showSelection();
    save();
  };
  picker.onEdit = edited;
  const filterList = new FilterList(shop, groups, choice.filters, edited);
  const presets = new PresetBar(
    shop.id,
    choice,
    (next) => {
      saveLatest(shop.id, next);
      render(shop, next, importView);
    },
    save,
  );

  const languageField = segmented<Language>(
    "language",
    t().language,
    [
      { value: "en", label: "English" },
      { value: "de", label: "Deutsch" },
    ],
    currentLanguage(),
    (language) => {
      setLanguage(language);
      render(shop, choice, importView);
    },
  );
  const formatField = segmented<FileFormat>(
    "format",
    t().format,
    [
      { value: "xlsx", label: "Excel" },
      { value: "csv", label: "CSV" },
    ],
    choice.format,
    (format) => {
      choice.format = format;
      edited();
    },
  );

  const status = element("div", { hidden: true });
  const showStatus = (node: HTMLElement) => {
    status.hidden = false;
    status.replaceChildren(node);
  };

  const exportButton = primaryButton(t().export);

  const run = async () => {
    const { columns } = picker;
    const { format } = choice;
    const incomplete = choice.filters.filter((filter) => !isComplete(filter, shop));
    if (incomplete.length) {
      const names = incomplete.map(({ header }) => columnFor(header, shop)?.label ?? header);
      showStatus(banner("critical", t().filters.incomplete, names.join(", ")));
      return;
    }
    // Während des Ladens kann man die Filter noch ändern.
    const filters = choice.filters.map((filter) => ({ ...filter }));
    const withVariants = partsFor(columns, filters, shop).has("variants");
    const progress = progressView(shop.productCount + (withVariants ? shop.variantCount : 0));
    showStatus(progress.node);
    progress.show(t().loading, 0);
    const started = performance.now();
    const table = await exportTable(columns, filters, shop, progress.show);
    if (!table.productCount) {
      showStatus(banner("warning", filters.length ? t().filters.noMatch : t().noProducts));
      return;
    }
    progress.show(t().creatingFile);
    download(
      format === "xlsx" ? await toExcel(table) : toCsv(table),
      timedFileName("Export", format),
    );
    const seconds = Math.max(1, Math.round((performance.now() - started) / 1000));
    status.hidden = true;
    toast(
      `${t().exportDone}: ${t().exportSummary(table.productCount, table.rows.length, seconds)}`,
    );
  };
  exportButton.addEventListener("click", async () => {
    // Ein Sprachwechsel würde die laufende Anzeige ersetzen.
    const controls = [exportButton, languageField, formatField];
    for (const control of controls) control.disabled = true;
    presets.node.inert = true;
    try {
      await run();
    } catch (error) {
      showStatus(banner("critical", t().exportFailed, message(error)));
    } finally {
      for (const control of controls) control.disabled = false;
      presets.node.inert = false;
    }
  });

  const exportBar = actionBar(selection, formatField, exportButton);
  exportBar.firstElementChild!.append(status);

  const home = element(
    "div",
    { class: "page" },
    importView.start,
    element(
      "div",
      { class: "page" },
      element(
        "s-section",
        { heading: t().exportProducts },
        element(
          "div",
          { class: "export" },
          presets.node,
          element("h3", {}, t().filters.title),
          filterList.node,
          element("h3", {}, t().filters.columnsTitle),
          picker.node,
        ),
      ),
      exportBar,
    ),
  );
  // Die Startseite bleibt nur verborgen, so überstehen Auswahl und laufender Export den Import.
  importView.onToggle = () => {
    if (home.hidden !== importView.isOpen) window.scrollTo(0, 0);
    home.hidden = importView.isOpen;
    importView.page.hidden = !importView.isOpen;
  };
  importView.onBusy = (busy) => (languageField.disabled = busy);
  importView.render();

  app.replaceChildren(
    element(
      "div",
      { class: "topline" },
      element("span", {}, t().shopSize(shop.productCount, shop.variantCount)),
      languageField,
    ),
    ...(shop.problems.length
      ? [banner("warning", t().missingAreas, shop.problems.join(" · "))]
      : []),
    home,
    importView.page,
  );
}

async function init(): Promise<void> {
  if (window.self === window.top && import.meta.env.MODE !== "development") {
    app.replaceChildren(banner("info", t().openInShopifyTitle, t().openInShopify));
    return;
  }
  app.replaceChildren(element("s-spinner", { accessibilitylabel: t().loadingShop }));
  try {
    const shop = await loadShop();
    const basic = columnGroups(shop).find((group) => group.key === "basic")!;
    const headers = basic.columns.map((column) => column.header);
    const choice = loadLatest(shop.id) ?? { headers, filters: [], format: "xlsx" };
    render(shop, choice, new ImportView(shop));
  } catch (error) {
    app.replaceChildren(banner("critical", t().noConnection, message(error)));
  }
}

void init();
