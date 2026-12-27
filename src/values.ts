import type { Cell } from "./format";

type Kind = "number" | "boolean" | "date" | "enum" | "json" | "text";

const NUMBER =
  /^(Variant (Position|Price|Compare At Price|Cost|Weight|Packed (Length|Width|Height)|Inventory (Qty|Adjust)|Unit Price: .* Value)|Image Position|Inventory .+: .+|(Compare At )?Price \/ .+)$/;
const BOOLEAN =
  /^(Gift Card|Variant Taxable|Variant Requires Shipping|(Variant )?Published: .+|Included \/ .+)$/;
const DATE = /^(Variant )?Published At: /;

/** Felder mit fester Auswahl; `null` heißt: nur Groß- und Kleinschreibung ist egal. */
const ENUMS: Record<string, string[] | null> = {
  "Sort Order": [
    "alphabet",
    "alphabet descending",
    "best selling",
    "created",
    "created descending",
    "manual",
    "most relevant",
    "price",
    "price descending",
  ],
  Status: ["active", "archived", "draft", "unlisted"],
  "Variant Inventory Policy": ["deny", "continue"],
  "Variant Weight Unit": ["g", "kg", "oz", "lb"],
  "Variant Packed Dimension Unit": ["cm", "in", "mm", "m", "ft", "yd"],
  "Variant Country of Origin": null,
  "Variant Province of Origin": null,
  "Variant Unit Price: Total Measure Unit": null,
  "Variant Unit Price: Base Measure Unit": null,
  "Variant Fulfillment Service": null,
  "Variant Inventory Tracker": null,
};

export const METAFIELD_HEADER = /^(Variant )?Metafield: (.+?)(?: \[([\w.]+)\])?$/;

/** Zerlegt eine Überschrift wie `Metafield: custom.farbe [color]`; `\.` gehört zum Namen. */
export function metafieldOf(header: string) {
  const [, ofVariant, name, type = ""] = METAFIELD_HEADER.exec(header) ?? [];
  if (!name) return undefined;
  const parts = name.split(/(?<!\\)\./).map((part) => part.replaceAll("\\.", "."));
  const key = parts.pop()!;
  return { ofVariant: Boolean(ofVariant), namespace: parts.join(".") || "global", key, type };
}

export function kindOf(header: string): Kind {
  const metafield = METAFIELD_HEADER.exec(header);
  if (metafield) {
    const type = metafield[3] ?? "";
    if (type.startsWith("number_")) return "number";
    if (type === "boolean") return "boolean";
    if (/_reference$|text_field$|^string$|^(url|color|id|date|date_time)$|^$/.test(type)) {
      return type.startsWith("list.") && !type.endsWith("_reference") ? "json" : "text";
    }
    return "json";
  }
  if (header in ENUMS) return "enum";
  if (NUMBER.test(header)) return "number";
  if (BOOLEAN.test(header)) return "boolean";
  return DATE.test(header) ? "date" : "text";
}

/** Vergleichbare Form eines Werts, `undefined` bei einem ungültigen Wert */
function canonical(kind: Kind, header: string, cell: Exclude<Cell, null>): string | undefined {
  const text = String(cell).trim();
  switch (kind) {
    case "number":
      return /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(text)
        ? // Excel speichert manche Zahlen mit Rundungsrest, z. B. 8.499999999999999.
          String(Number(Number(text).toPrecision(14)))
        : undefined;
    case "boolean": {
      const lower = text.toLowerCase();
      if (["true", "1", "wahr"].includes(lower)) return "true";
      return ["false", "0", "falsch"].includes(lower) ? "false" : undefined;
    }
    case "enum": {
      const lower = text.toLowerCase();
      const allowed = ENUMS[header];
      return !allowed || allowed.includes(lower) ? lower : undefined;
    }
    case "json":
      try {
        return JSON.stringify(JSON.parse(text));
      } catch {
        return text;
      }
    case "date":
      return /^\d{4}-\d\d-\d\d/.test(text) ? text : undefined;
    case "text":
      // Leerzeichen am Rand schneidet Shopify ab.
      return text.replace(/\r\n?/g, "\n");
  }
}

export const instant = (text: string) =>
  Date.parse(text.replace(/^(\S+) (\S+) ([-+]\d\d):?(\d\d)$/, "$1T$2$3:$4"));

export const isNumeric = (header: string): boolean => kindOf(header) === "number";

export const isEmpty = (cell: Cell | undefined): cell is null | undefined | "" =>
  cell === null || cell === undefined || cell === "";

/** Steht beim Bestand statt einer Zahl: Die Variante gibt es am Standort, gezählt wird nicht. */
export const STOCKED = "Stocked";

export type Comparison = "same" | "different" | "invalid";

/** Vergleicht eine Zelle aus der Datei mit dem Wert, den der Export dafür ausgeben würde. */
export function compareCells(header: string, before: Cell, after: Cell): Comparison {
  if (isEmpty(after)) return isEmpty(before) ? "same" : "different";
  const kind = kindOf(header);
  const next = canonical(kind, header, after);
  if (next === undefined) return "invalid";
  if (isEmpty(before)) return "different";
  const current = canonical(kind, header, before) ?? String(before);
  if (kind === "date") {
    // Ohne Zeitzone in der Datei zählt die Uhrzeit des Shops.
    const same = /[-+]\d\d:?\d\d$|Z$/.test(next)
      ? instant(next) === instant(current)
      : current.startsWith(next);
    return same ? "same" : "different";
  }
  return next === current ? "same" : "different";
}
