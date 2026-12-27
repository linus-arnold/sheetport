import writeExcelFile from "write-excel-file/universal";
import type { Cell } from "./format";
import type { Table } from "./table";

export type FileFormat = "xlsx" | "csv";

const EXCEL_MAX_TEXT = 32_767;
const EXCEL_MAX_ROWS = 1_048_576;

/** Steuerzeichen, die in XML verboten sind und die Excel-Datei unlesbar machen würden. */
const FORBIDDEN_IN_XML = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g;

function excelCell(cell: Cell, header: string) {
  if (cell === null || cell === "") return null;
  if (typeof cell === "number") return { value: cell, type: Number };
  if (typeof cell === "boolean") return { value: cell, type: Boolean };
  const value = cell.replace(FORBIDDEN_IN_XML, "");
  // Kürzen würde beim späteren Import Text im Shop löschen.
  if (value.length > EXCEL_MAX_TEXT) {
    throw new Error(
      `Ein Text in der Spalte „${header}“ ist länger, als eine Excel-Zelle erlaubt. ` +
        "Bitte exportiere als CSV oder ohne diese Spalte.",
    );
  }
  return { value, type: String };
}

export function toExcel({ headers, rows }: Table): Promise<Blob> {
  if (rows.length >= EXCEL_MAX_ROWS) {
    throw new Error("Das sind mehr Zeilen, als Excel erlaubt. Bitte filtere oder nimm CSV.");
  }
  return writeExcelFile(
    [
      headers.map((value) => ({ value, type: String, fontWeight: "bold" as const })),
      ...rows.map((row) => row.map((cell, index) => excelCell(cell, headers[index]!))),
    ],
    { sheet: "Products", stickyRowsCount: 1 },
  ).toBlob();
}

function csvCell(cell: Cell): string {
  if (cell === null) return "";
  if (typeof cell === "boolean") return cell ? "TRUE" : "FALSE";
  const text = String(cell);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function toCsv({ headers, rows }: Table): Blob {
  const lines = [headers, ...rows].map((row) => row.map(csvCell).join(","));
  // Am BOM erkennt Excel UTF-8, sonst wären Umlaute kaputt.
  return new Blob([`\uFEFF${lines.join("\r\n")}\r\n`], { type: "text/csv;charset=utf-8" });
}

export function exportFileName(format: FileFormat, now = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  const date = [now.getFullYear(), pad(now.getMonth() + 1), pad(now.getDate())].join("-");
  const time = [now.getHours(), now.getMinutes(), now.getSeconds()].map(pad).join("");
  return `Export_${date}_${time}.${format}`;
}

export function download(blob: Blob, name: string): void {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  // Der Download liest die URL erst nach dem Klick.
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}
