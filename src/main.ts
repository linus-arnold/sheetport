import "./style.css";
import { columnGroups } from "./columns";
import { element, segmented } from "./dom";
import { type FileFormat, download, exportFileName, toCsv, toExcel } from "./file";
import { type Language, currentLanguage, setLanguage, t } from "./i18n";
import { ColumnPicker } from "./picker";
import { type Shop, loadShop } from "./shop";
import { exportTable } from "./table";

const app = document.querySelector<HTMLElement>("#app")!;

/** Bleibt beim Wechsel der Sprache erhalten. */
interface Choice {
  headers: Iterable<string>;
  format: FileFormat;
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

const banner = (tone: string, heading: string, text = "") =>
  element("s-banner", { tone, heading }, text);

function progressView(total: number) {
  const text = element("span");
  const bar = document.createElement("progress");
  bar.max = Math.max(1, total);
  const node = element("div", { class: "progress", role: "status" }, text, bar);
  const show = (label: string, loaded?: number) => {
    text.textContent = label;
    if (loaded === undefined) bar.removeAttribute("value");
    else bar.value = loaded;
  };
  return { node, show };
}

function render(shop: Shop, choice: Choice): void {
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
      render(shop, {
        headers: picker.columns.map((column) => column.header),
        format: choice.format,
      });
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

  const exportButton = document.createElement("button");
  exportButton.type = "button";
  exportButton.className = "export-button";
  exportButton.textContent = t().export;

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
    showStatus(
      banner(
        "success",
        t().exportDone,
        t().exportSummary(table.productCount, table.rows.length, seconds),
      ),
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

  const hint = t().fileHeadersHint;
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
    element(
      "s-section",
      { heading: t().exportProducts },
      ...(hint ? [element("p", { class: "hint" }, hint)] : []),
      picker.node,
    ),
    element(
      "div",
      { class: "export-bar" },
      element("div", { class: "export-controls" }, selection, formatField, exportButton),
      status,
    ),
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
    render(shop, {
      headers: basic.columns.map((column) => column.header),
      format: "xlsx",
    });
  } catch (error) {
    app.replaceChildren(banner("critical", t().noConnection, message(error)));
  }
}

void init();
