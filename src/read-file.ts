import readExcelFile from "read-excel-file/universal-single-thread";
import type { Cell } from "./format";
import { t } from "./i18n";

export interface ImportTable {
  headers: string[];
  rows: ImportRow[];
  /** Deutsches Excel schreibt in CSV-Dateien `8,50` statt `8.50`. */
  decimalComma?: boolean;
}

export interface ImportRow {
  /** Zeilennummer, wie Excel sie anzeigt */
  number: number;
  cells: Cell[];
}

const isBlank = (cell: Cell) => cell === null || cell === "";

/** Excel speichert Daten ohne Zeitzone, darum gilt hier die angezeigte Uhrzeit. */
const toCell = (value: unknown): Cell => {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.toISOString().slice(0, 19).replace("T", " ");
  return typeof value === "number" || typeof value === "boolean" ? value : String(value);
};

function toTable(lines: Cell[][]): ImportTable {
  const [first = [], ...rest] = lines;
  const headers = first.map((cell) => String(cell ?? "").trim());
  const rows = rest
    .map((cells, index) => ({ number: index + 2, cells }))
    .filter(({ cells }) => !cells.every(isBlank));
  const width = rows.reduce((most, { cells }) => Math.max(most, cells.length), headers.length);
  for (let index = 0; index < width; index++) {
    if (!headers[index] && rows.some(({ cells }) => !isBlank(cells[index] ?? null))) {
      throw new Error(t().import.columnWithoutName(index + 1));
    }
  }
  const named = headers.filter(Boolean);
  const duplicate = named.find((header, index) => named.indexOf(header) !== index);
  if (duplicate) throw new Error(t().import.duplicateColumn(duplicate));
  if (!rows.length) throw new Error(t().import.emptyFile);
  return { headers, rows };
}

async function readExcel(bytes: ArrayBuffer): Promise<ImportTable> {
  let sheets;
  try {
    sheets = await readExcelFile(new Blob([bytes]), { trim: false });
  } catch {
    throw new Error(t().import.unreadable);
  }
  // Mehrere Blätter gibt es z. B. bei Matrixify, dann liegt daneben eine Zusammenfassung.
  const sheet =
    sheets.find(({ sheet: name }) => /^products?$/i.test(name.trim())) ??
    (sheets.length === 1 ? sheets[0] : undefined);
  if (!sheet) throw new Error(t().import.noProductSheet);
  return toTable(sheet.data.map((row) => row.map(toCell)));
}

function decode(bytes: ArrayBuffer): string {
  const [first, second] = new Uint8Array(bytes);
  if (first === 0xff && second === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    // So speichert ein deutsches Excel „CSV“ ohne den Zusatz UTF-8.
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

function separatorOf(text: string): string {
  // Deutsches Excel trennt mit Semikolon.
  const firstLine = text.slice(0, text.search(/[\r\n]|$/));
  const count = (separator: string) => firstLine.split(separator).length;
  return [";", "\t"].reduce(
    (best, candidate) => (count(candidate) > count(best) ? candidate : best),
    ",",
  );
}

export function parseCsv(text: string, separator = separatorOf(text)): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let index = 0; index < text.length; index++) {
    const char = text[index]!;
    if (quoted) {
      if (char !== '"') cell += char;
      else if (text[index + 1] === '"') cell += text[++index];
      else quoted = false;
    } else if (char === '"' && cell === "") quoted = true;
    else if (char === separator) {
      row.push(cell);
      cell = "";
    } else if (char === "\n") {
      rows.push([...row, cell]);
      row = [];
      cell = "";
    } else if (char !== "\r" || text[index + 1] !== "\n") cell += char;
  }
  if (quoted) throw new Error(t().import.unreadable);
  if (cell || row.length) rows.push([...row, cell]);
  return rows;
}

export async function readTable(file: Blob): Promise<ImportTable> {
  const bytes = await file.arrayBuffer();
  const [first, second] = new Uint8Array(bytes);
  // Excel-Dateien sind ZIP-Archive und beginnen mit „PK“, alte .xls mit D0 CF.
  if (first === 0x50 && second === 0x4b) return readExcel(bytes);
  if (first === 0xd0 && second === 0xcf) throw new Error(t().import.unreadable);
  const text = decode(bytes);
  const separator = separatorOf(text);
  return { ...toTable(parseCsv(text, separator)), decimalComma: separator !== "," };
}
