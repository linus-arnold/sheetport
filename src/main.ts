import "./style.css";
import { columnGroups } from "./columns";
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
import { type FileFormat, download, exportFileName, toCsv, toExcel } from "./file";
import { type Language, currentLanguage, setLanguage, t } from "./i18n";
import { ImportView } from "./import-view";
import { ColumnPicker } from "./picker";
import { type Shop, loadShop } from "./shop";
import { exportTable } from "./table";

const app = document.querySelector<HTMLElement>("#app")!;

/** Bleibt beim Wechsel der Sprache erhalten. */
interface Choice {
  headers: Iterable<string>;
  format: FileFormat;
}

function render(shop: Shop, choice: Choice, importView: ImportView): void {
  document.documentElement.lang = currentLanguage();

  const selection = element("span");
  const picker = new ColumnPicker(columnGroups(shop), (selected, total) => {
    selection.textContent = t().columnsSelected(selected, total);
  });
  picker.select(choice.headers);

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
      const headers = picker.columns.map((column) => column.header);
      render(shop, { headers, format: choice.format }, importView);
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
    (format) => (choice.format = format),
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
    const withVariants = columns.some((column) => column.parts.includes("variants"));
    const progress = progressView(shop.productCount + (withVariants ? shop.variantCount : 0));
    showStatus(progress.node);
    progress.show(t().loading, 0);
    const started = performance.now();
    const table = await exportTable(columns, shop, progress.show);
    if (!table.productCount) {
      showStatus(banner("warning", t().noProducts));
      return;
    }
    progress.show(t().creatingFile);
    download(format === "xlsx" ? await toExcel(table) : toCsv(table), exportFileName(format));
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
    try {
      await run();
    } catch (error) {
      showStatus(banner("critical", t().exportFailed, message(error)));
    } finally {
      for (const control of controls) control.disabled = false;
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
      element("s-section", { heading: t().exportProducts }, picker.node),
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
    render(shop, { headers, format: "xlsx" }, new ImportView(shop));
  } catch (error) {
    app.replaceChildren(banner("critical", t().noConnection, message(error)));
  }
}

// Nur im Admin schwebt Sidekick über der Seite.
document.documentElement.classList.toggle("embedded", window.self !== window.top);
void init();
