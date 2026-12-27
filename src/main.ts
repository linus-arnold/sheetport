import "./style.css";
import { AREAS, type Area } from "./area";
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
import { type AreaKey, type Language, currentLanguage, setLanguage, t } from "./i18n";
import { ImportView } from "./import-view";
import { ColumnPicker } from "./picker";
import { PresetBar } from "./presets";
import { type Shop, loadShop, standardHeader } from "./shop";
import {
  type ExportChoice,
  loadArea,
  loadLatest,
  saveArea,
  saveLatest,
  storageId,
} from "./storage";

const app = document.querySelector<HTMLElement>("#app")!;

/** Zuletzt benutzte Auswahl eines Bereichs, beim ersten Mal die Grunddaten */
function choiceFor(area: Area, shop: Shop): ExportChoice {
  const basic = area.groups(shop).find((group) => group.key === "basic")!;
  const headers = basic.columns.map((column) => column.header);
  return loadLatest(storageId(shop.id, area.key)) ?? { headers, filters: [], format: "xlsx" };
}

function render(shop: Shop, area: Area, choice: ExportChoice, importView: ImportView): void {
  const storage = storageId(shop.id, area.key);
  const isCollections = area.key === "collections";
  importView.area = area.key;
  document.documentElement.lang = currentLanguage();

  const selection = element("span");
  let columnCount = "";
  const showSelection = () => {
    const { length } = choice.filters;
    // Ein gemerkter Filter soll beim nächsten Export nicht übersehen werden.
    selection.textContent = length ? `${columnCount} · ${t().filters.active(length)}` : columnCount;
  };
  const groups = area.groups(shop);
  // Ältere Vorlagen kennen die Kanäle noch unter ihrem übersetzten Namen.
  choice.headers = choice.headers.map((header) => standardHeader(header, shop));
  for (const filter of choice.filters) filter.header = standardHeader(filter.header, shop);
  const picker = new ColumnPicker(groups, (selected, total) => {
    columnCount = t().columnsSelected(selected, total);
    showSelection();
  });
  picker.select(choice.headers);

  const save = () => saveLatest(storage, choice);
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
  const filterList = new FilterList(area, shop, groups, choice.filters, edited);
  const presets = new PresetBar(
    storage,
    choice,
    (next) => {
      saveLatest(storage, next);
      render(shop, area, next, importView);
    },
    save,
  );

  const areaField = segmented<AreaKey>(
    "area",
    t().areaLabel,
    [
      { value: "products", label: t().areaNames.products },
      { value: "collections", label: t().areaNames.collections },
    ],
    area.key,
    (key) => {
      saveArea(key);
      render(shop, AREAS[key], choiceFor(AREAS[key], shop), importView);
    },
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
      render(shop, area, choice, importView);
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
    const { headers } = picker;
    const { format } = choice;
    const incomplete = choice.filters.filter(
      (filter) => !isComplete(filter, area.columnFor(filter.header, shop)),
    );
    if (incomplete.length) {
      const names = incomplete.map(({ header }) => area.columnFor(header, shop)?.label ?? header);
      showStatus(banner("critical", t().filters.incomplete, names.join(", ")));
      return;
    }
    // Während des Ladens kann man die Filter noch ändern.
    const filters = choice.filters.map((filter) => ({ ...filter }));
    const progress = progressView(area.exportSize(headers, filters, shop));
    showStatus(progress.node);
    progress.show(t().loading, 0);
    const started = performance.now();
    const table = await area.export(headers, filters, shop, progress.show);
    if (!table.productCount) {
      const noMatch = isCollections ? t().collectionTexts.noMatch : t().filters.noMatch;
      const none = isCollections ? t().collectionTexts.none : t().noProducts;
      showStatus(banner("warning", filters.length ? noMatch : none));
      return;
    }
    progress.show(t().creatingFile);
    download(
      format === "xlsx" ? await toExcel(table, area.sheet) : toCsv(table),
      timedFileName(isCollections ? "Collections" : "Export", format),
    );
    const seconds = Math.max(1, Math.round((performance.now() - started) / 1000));
    status.hidden = true;
    const summary = isCollections ? t().collectionTexts.exportSummary : t().exportSummary;
    toast(`${t().exportDone}: ${summary(table.productCount, table.rows.length, seconds)}`);
  };
  exportButton.addEventListener("click", async () => {
    // Ein Sprachwechsel würde die laufende Anzeige ersetzen.
    const controls = [exportButton, areaField, languageField, formatField];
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
        { heading: isCollections ? t().collectionTexts.exportTitle : t().exportProducts },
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
    areaField.hidden = importView.isOpen;
    importView.page.hidden = !importView.isOpen;
  };
  importView.onBusy = (busy) => (languageField.disabled = busy);
  importView.render();

  app.replaceChildren(
    element(
      "div",
      { class: "topline" },
      areaField,
      element("span", {}, t().shopSize(shop.productCount, shop.variantCount, shop.collectionCount)),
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
    const area = AREAS[loadArea()];
    render(shop, area, choiceFor(area, shop), new ImportView(shop));
  } catch (error) {
    app.replaceChildren(banner("critical", t().noConnection, message(error)));
  }
}

void init();
