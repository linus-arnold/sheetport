import type { Column, ColumnInfo, Row } from "./columns";
import type { Cell } from "./format";
import { METAFIELD_HEADER, instant, isEmpty, kindOf } from "./values";

export type Condition =
  | "is"
  | "isNot"
  | "contains"
  | "containsNot"
  | "startsWith"
  | "atLeast"
  | "atMost"
  | "since"
  | "until"
  | "lastDays"
  | "yes"
  | "no"
  | "empty"
  | "filled";

/** Ein Produkt wird exportiert, wenn es zu allen Filtern passt. */
export interface Filter {
  /** Spalte, wie sie in der Datei heißt */
  header: string;
  condition: Condition;
  /** Mehrere Werte sind mit Semikolon getrennt, denn Kommas kommen in Titeln und Zahlen vor. */
  value: string;
}

type FilterKind = "text" | "number" | "date" | "boolean" | "status" | "collection";

const CONDITIONS: Record<FilterKind, Condition[]> = {
  text: ["contains", "containsNot", "is", "isNot", "startsWith", "empty", "filled"],
  number: ["is", "isNot", "atLeast", "atMost", "empty", "filled"],
  date: ["since", "until", "lastDays", "empty", "filled"],
  boolean: ["yes", "no"],
  status: ["is", "isNot"],
  collection: ["is", "isNot", "empty", "filled"],
};

const WITHOUT_VALUE: ReadonlySet<Condition> = new Set(["yes", "no", "empty", "filled"]);
const DAY = 86_400_000;

/** Spalten, die nur für die Datei da sind und nichts über das Produkt sagen */
const NOT_FILTERABLE = /(^| )Command$| Adjust(: |$)|^Row #$|^Top Row$|: \*$/;
const LISTS = /^(Tags|(Custom |Smart )?Collections)$/;

export const isFilterable = ({ header }: ColumnInfo): boolean => !NOT_FILTERABLE.test(header);

export function filterKind(header: string): FilterKind {
  if (header === "Status") return "status";
  if (/Collections$/.test(header)) return "collection";
  if (
    /^(Total Inventory Qty|Products Count|Sort: Position|Image Width|Image Height|Variant Unit Price)$/.test(
      header,
    )
  ) {
    return "number";
  }
  const type = METAFIELD_HEADER.exec(header)?.[3];
  if (/^(Created|Updated) At$/.test(header) || type === "date" || type === "date_time") {
    return "date";
  }
  const kind = kindOf(header);
  return kind === "number" || kind === "boolean" || kind === "date" ? kind : "text";
}

export const conditionsFor = (header: string): Condition[] => CONDITIONS[filterKind(header)];

export const needsValue = (condition: Condition): boolean => !WITHOUT_VALUE.has(condition);

const toNumber = (text: string) => Number(text.trim().replace(",", ".") || NaN);

const valuesOf = ({ value }: Filter) =>
  value
    .split(";")
    .map((part) => part.trim())
    .filter(Boolean);

/**
 * Ein unfertiger Filter darf nicht stillschweigend alles exportieren. `column` fehlt, wenn es
 * die Spalte im Shop nicht mehr gibt.
 */
export function isComplete(filter: Filter, column: ColumnInfo | undefined): boolean {
  const { header, condition, value } = filter;
  if (!column || !conditionsFor(header).includes(condition)) return false;
  if (!needsValue(condition)) return true;
  if (condition === "lastDays") return /^[1-9]\d*$/.test(value.trim());
  const kind = filterKind(header);
  if (kind === "date") return /^\d{4}-\d\d-\d\d$/.test(value);
  const values = valuesOf(filter);
  if (kind !== "number") return values.length > 0;
  const hasOneLimit = condition === "is" || condition === "isNot" || values.length === 1;
  return values.length > 0 && hasOneLimit && values.map(toNumber).every(Number.isFinite);
}

function cellsOf(column: Column, rows: Row[]): Cell[] {
  // Bilder und Varianten teilen sich Zeilen; die jeweils leeren zählen nicht als leerer Wert.
  const own = column.parts.includes("variants")
    ? rows.filter((row) => row.variant)
    : column.parts.includes("media")
      ? rows.filter((row) => row.media)
      : rows.slice(0, 1);
  const cells = own.map((row) => column.value(row));
  if (!cells.length) return [null];
  return LISTS.test(column.header)
    ? cells.flatMap((cell) => (isEmpty(cell) ? [null] : String(cell).split(", ")))
    : cells;
}

/** Prüft ein Produkt; bei Varianten und Bildern reicht es, wenn eines davon passt. */
export const matches = (filter: Filter, column: Column, rows: Row[], now?: number): boolean =>
  matchesCells(filter, cellsOf(column, rows), now);

/** Prüft die Zellen eines Eintrags; mehrere hat er, wenn er mehrere Zeilen füllt. */
export function matchesCells(filter: Filter, cells: Cell[], now = Date.now()): boolean {
  const { condition, value } = filter;
  const filled = cells.filter((cell) => !isEmpty(cell));
  const isNumber = filterKind(filter.header) === "number";
  const wanted = valuesOf(filter).map((text) => text.toLowerCase());
  const anyText = (test: (text: string, part: string) => boolean) =>
    filled.some((cell) => {
      const text = String(cell).trim().toLowerCase();
      return wanted.some((part) => test(text, part));
    });
  const equals = () =>
    isNumber
      ? filled.some((cell) => wanted.some((part) => toNumber(part) === Number(cell)))
      : anyText((text, part) => text === part);
  const isTrue = () => filled.some((cell) => String(cell).toLowerCase() === "true");
  const day = (cell: Cell) => String(cell).slice(0, 10);

  switch (condition) {
    case "is":
      return equals();
    case "isNot":
      return !equals();
    case "contains":
      return anyText((text, part) => text.includes(part));
    case "containsNot":
      return !anyText((text, part) => text.includes(part));
    case "startsWith":
      return anyText((text, part) => text.startsWith(part));
    case "atLeast":
      return filled.some((cell) => Number(cell) >= toNumber(value));
    case "atMost":
      return filled.some((cell) => Number(cell) <= toNumber(value));
    case "since":
      return filled.some((cell) => day(cell) >= value);
    case "until":
      return filled.some((cell) => day(cell) <= value);
    case "lastDays":
      return filled.some((cell) => {
        const time = instant(String(cell));
        return time <= now && time >= now - Number(value) * DAY;
      });
    case "yes":
      return isTrue();
    case "no":
      return !isTrue();
    case "empty":
      return filled.length < cells.length;
    case "filled":
      return filled.length > 0;
  }
}
