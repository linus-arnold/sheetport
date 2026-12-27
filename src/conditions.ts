import { type Cell, numericId } from "./format";
import { t } from "./i18n";
import type { Shop } from "./shop";

export type Match = "ALL" | "ANY";
export type Side = "include" | "exclude";

/** Eine Regel, nach der Shopify Produkte in eine Kollektion aufnimmt oder ausschließt */
export interface Condition {
  /** Fehlt bei Bedingungen aus der Datei */
  id?: string;
  /** Name wie in der Datei, z. B. „Price“ */
  field: string;
  /** Leer, wenn Sheetport diese Art von Bedingung nicht kennt; dann bleibt sie unangetastet. */
  relation: string;
  /** Werte so, wie sie in der Datei stehen */
  values: string[];
  /** Ob bei mehreren Werten einer reicht oder alle zutreffen müssen */
  match: Match | null;
}

type Kind =
  | "texts"
  | "status"
  | "categories"
  | "collections"
  | "money"
  | "whole"
  | "decimal"
  | "weight"
  | "boolean";

interface Field {
  name: string;
  /** Ende des Typnamens in der Admin-API */
  type: string;
  kind: Kind;
  relations: string[];
}

const EQUAL = ["EQUALS", "NOT_EQUALS"];
const TEXT = [...EQUAL, "CONTAINS", "DOES_NOT_CONTAIN", "STARTS_WITH", "ENDS_WITH"];
const SIZE = ["GREATER_THAN", "LESS_THAN"];

const FIELDS: Record<Side, Field[]> = {
  include: [
    {
      name: "Tag",
      type: "ProductTag",
      kind: "texts",
      relations: ["TAGGED_WITH", "NOT_TAGGED_WITH"],
    },
    { name: "Title", type: "ProductTitle", kind: "texts", relations: TEXT },
    { name: "Type", type: "ProductType", kind: "texts", relations: TEXT },
    { name: "Vendor", type: "ProductVendor", kind: "texts", relations: TEXT },
    { name: "Status", type: "ProductStatus", kind: "status", relations: EQUAL },
    { name: "Category", type: "ProductCategory", kind: "categories", relations: EQUAL },
    { name: "Variant title", type: "VariantTitle", kind: "texts", relations: TEXT },
    { name: "Price", type: "VariantPrice", kind: "money", relations: [...EQUAL, ...SIZE] },
    {
      name: "Compare at price",
      type: "VariantCompareAtPrice",
      kind: "money",
      relations: [...EQUAL, ...SIZE, "IS_SET", "IS_NOT_SET"],
    },
    {
      name: "Inventory stock",
      type: "VariantInventory",
      kind: "whole",
      relations: ["EQUALS", ...SIZE],
    },
    { name: "Weight", type: "VariantWeight", kind: "weight", relations: [...EQUAL, ...SIZE] },
  ],
  exclude: [
    { name: "Tag", type: "ProductTag", kind: "texts", relations: ["TAGGED_WITH"] },
    { name: "Type", type: "ProductType", kind: "texts", relations: ["EQUALS", "CONTAINS"] },
    { name: "Vendor", type: "ProductVendor", kind: "texts", relations: ["EQUALS", "CONTAINS"] },
    { name: "Category", type: "ProductCategory", kind: "categories", relations: ["EQUALS"] },
    { name: "Collection", type: "Collection", kind: "collections", relations: ["EQUALS"] },
  ],
};

/** Bedingungen auf Metafelder; welche es ist, hängt vom Typ des Metafelds ab. */
const METAFIELDS: (Omit<Field, "name"> & { metafieldType: string })[] = [
  { metafieldType: "boolean", type: "MetafieldBoolean", kind: "boolean", relations: ["EQUALS"] },
  {
    metafieldType: "number_integer",
    type: "MetafieldInt",
    kind: "whole",
    relations: ["EQUALS", ...SIZE],
  },
  {
    metafieldType: "number_decimal",
    type: "MetafieldDecimal",
    kind: "decimal",
    relations: ["EQUALS", ...SIZE],
  },
  {
    metafieldType: "single_line_text_field",
    type: "MetafieldString",
    kind: "texts",
    relations: ["EQUALS"],
  },
  {
    metafieldType: "list.single_line_text_field",
    type: "MetafieldStringList",
    kind: "texts",
    relations: ["INCLUDES"],
  },
];

/** Shopify kennt die Unterkategorien als Schalter, in der Datei ist es ein eigenes Feld. */
const WITH_SUBCATEGORIES = "Category with Subcategories";
const METAFIELD = /^(Variant )?Metafield: (.+)$/i;

export const RELATIONS: Record<string, string> = {
  EQUALS: "Equals",
  NOT_EQUALS: "Does not equal",
  CONTAINS: "Contains",
  DOES_NOT_CONTAIN: "Does not contain",
  STARTS_WITH: "Starts with",
  ENDS_WITH: "Ends with",
  GREATER_THAN: "Greater than",
  LESS_THAN: "Less than",
  IS_SET: "Is not empty",
  IS_NOT_SET: "Is empty",
  TAGGED_WITH: "Includes",
  NOT_TAGGED_WITH: "Does not include",
  INCLUDES: "Includes",
};

/** Bei diesen Vergleichen lässt Shopify nur eine Verknüpfung zu, auch bei einem einzigen Wert. */
const FIXED_MATCH: Record<string, Match> = {
  EQUALS: "ANY",
  STARTS_WITH: "ANY",
  ENDS_WITH: "ANY",
  NOT_EQUALS: "ALL",
  DOES_NOT_CONTAIN: "ALL",
};
const fixedMatch = (field: string, relation: string): Match | undefined =>
  METAFIELD.test(field) ? undefined : FIXED_MATCH[relation];
const MIN_CONTAINS = 3;

const STATUSES = ["Active", "Archived", "Draft", "Unlisted"];
const WEIGHTS: Record<string, string> = {
  g: "GRAMS",
  kg: "KILOGRAMS",
  oz: "OUNCES",
  lb: "POUNDS",
};
/** Bei diesen Arten sind mehrere Werte in einer Bedingung möglich. */
const LISTS: ReadonlySet<Kind> = new Set(["texts", "status", "categories", "collections"]);
const WITHOUT_VALUE = ["IS_SET", "IS_NOT_SET"];

const VALUE_QUERY: Record<Kind, string> = {
  texts: "values",
  status: "values",
  categories: "values { includeDescendants category { id } }",
  collections: "values { handle }",
  money: "value { amount }",
  whole: "value",
  decimal: "value",
  boolean: "value",
  weight: "value { value unit }",
};

const typeName = (side: Side, type: string) =>
  `CollectionSource${side === "include" ? "Inclusion" : "Exclusion"}Condition${type}`;

/**
 * Abfrage aller Bedingungen einer Seite. Gleichnamige Felder haben je Bedingung einen anderen
 * Typ, darum braucht jede ihre eigenen Namen in der Antwort.
 */
export function conditionQuery(side: Side): string {
  const known = [...FIELDS[side], ...(side === "include" ? METAFIELDS : [])];
  return `__typename id
    ${known
      .map(({ type, kind }, index) => {
        const parts = [
          `v${index}: ${VALUE_QUERY[kind]}`,
          type !== "Collection" && `r${index}: relation`,
          LISTS.has(kind) && "matchType",
          type.startsWith("Metafield") && "definition { namespace key ownerType }",
        ];
        return `... on ${typeName(side, type)} { ${parts.filter(Boolean).join(" ")} }`;
      })
      .join("\n")}
    ${
      side === "include"
        ? ["MetafieldMetaobject", "MetafieldMetaobjectList"]
            .map(
              (type) => `... on ${typeName(side, type)} { definition { namespace key ownerType } }`,
            )
            .join("\n")
        : ""
    }
    ... on ${typeName(side, "Unknown")} { name }`;
}

export interface ConditionNode {
  __typename: string;
  id: string;
  matchType?: Match;
  definition?: { namespace: string; key: string; ownerType: string };
  name?: string;
  [alias: `${"r" | "v"}${number}`]: unknown;
}

const metafieldName = ({ namespace, key, ownerType }: NonNullable<ConditionNode["definition"]>) =>
  `${ownerType === "PRODUCTVARIANT" ? "Variant " : ""}Metafield: ${namespace}.${key}`;

function readValues(kind: Kind, value: unknown): string[] {
  switch (kind) {
    case "texts":
      return value as string[];
    case "status":
      return (value as string[]).map(
        (status) => STATUSES.find((name) => name.toUpperCase() === status) ?? status,
      );
    case "categories":
      return (value as { category: { id: string } }[]).map(({ category }) =>
        numericId(category.id),
      );
    case "collections":
      return (value as { handle: string }[]).map(({ handle }) => handle);
    case "money":
      return value ? [Number((value as { amount: string }).amount).toFixed(2)] : [];
    case "weight": {
      const { value: amount, unit } = value as { value: number; unit: string };
      return [`${amount} ${Object.keys(WEIGHTS).find((name) => WEIGHTS[name] === unit) ?? unit}`];
    }
    case "boolean":
      return [value ? "TRUE" : "FALSE"];
    case "whole":
    case "decimal":
      return [String(Number(value))];
  }
}

export function readCondition(side: Side, node: ConditionNode): Condition {
  const known = [...FIELDS[side], ...(side === "include" ? METAFIELDS : [])];
  const index = known.findIndex(({ type }) => node.__typename === typeName(side, type));
  const name = node.definition ? metafieldName(node.definition) : node.name;
  const unknown = {
    id: node.id,
    field: name ?? node.__typename,
    relation: "",
    values: [],
    match: null,
  };
  const field = known[index];
  if (!field) return unknown;
  const value = node[`v${index}`];
  let fieldName = name ?? (field as Field).name;
  if (field.kind === "categories") {
    const flags = (value as { includeDescendants: boolean }[]).map(
      (entry) => entry.includeDescendants,
    );
    // Gemischt lässt es sich in der Datei nicht ausdrücken.
    if (new Set(flags).size > 1) return { ...unknown, field: "Category" };
    if (flags[0]) fieldName = WITH_SUBCATEGORIES;
  }
  const values = readValues(field.kind, value);
  return {
    id: node.id,
    field: fieldName,
    relation: (node[`r${index}`] as string | undefined) ?? "EQUALS",
    values,
    match: values.length > 1 ? (node.matchType ?? null) : null,
  };
}

const lower = (text: string) => text.trim().toLowerCase();

/** Gleicher Schlüssel heißt gleiche Bedingung; Groß- und Kleinschreibung ist Shopify hier egal. */
export const conditionKey = ({ field, relation, values, match }: Condition): string =>
  [field, relation, values.length > 1 ? match : "", ...values.map((value) => value.trim()).sort()]
    .join("\n")
    .toLowerCase();

function findField(name: string, side: Side, shop: Shop): Field | undefined {
  const metafield = METAFIELD.exec(name);
  if (metafield && side === "include") {
    const [, ofVariant, path = ""] = metafield;
    const definition = metafieldDefinition(name, shop);
    const field = METAFIELDS.find(({ metafieldType }) => metafieldType === definition?.type);
    return field && { ...field, name: `${ofVariant ? "Variant " : ""}Metafield: ${path.trim()}` };
  }
  if (lower(name) === lower(WITH_SUBCATEGORIES)) {
    const category = FIELDS[side].find(({ kind }) => kind === "categories")!;
    return { ...category, name: WITH_SUBCATEGORIES };
  }
  return FIELDS[side].find((field) => lower(field.name) === lower(name));
}

function metafieldDefinition(name: string, shop: Shop) {
  const [, ofVariant, path = ""] = METAFIELD.exec(name) ?? [];
  return (ofVariant ? shop.variantMetafields : shop.productMetafields).find(
    ({ namespace, key }) => `${namespace}.${key}` === path.trim(),
  );
}

function findRelation(text: string, { relations, name }: Field): string | undefined {
  const found = relations.find((relation) => lower(RELATIONS[relation]!) === lower(text));
  if (found) return found;
  // Matrixify nennt es bei Metafeldern immer „Includes“, bei Tags in alten Dateien „Equals“.
  const isOther = lower(text) === "includes" || (name === "Tag" && lower(text) === "equals");
  return isOther
    ? relations.find((relation) => /^(EQUALS|INCLUDES|TAGGED_WITH)$/.test(relation))
    : undefined;
}

export interface ConditionCells {
  field: string;
  relation: string;
  value: Cell;
  match: string;
  /** Deutsches Excel schreibt in CSV-Dateien `8,50` statt `8.50`. */
  decimalComma: boolean;
}

/** Trennt an Kommas; `\,` gehört zum Wert. */
export const splitList = (text: string): string[] =>
  text
    .split(/(?<!\\),/)
    .map((part) => part.replaceAll("\\,", ",").trim())
    .filter(Boolean);

export const joinList = (values: string[]): string =>
  values.map((value) => value.replaceAll(",", "\\,")).join(", ");

function parseValue(kind: Kind, text: string, decimalComma: boolean): string | undefined {
  const number = (value: string) => {
    const plain = decimalComma ? value.replace(/^([-+]?\d+),(\d+)$/, "$1.$2") : value;
    return /^[-+]?(\d+\.?\d*|\.\d+)$/.test(plain) ? Number(plain) : undefined;
  };
  switch (kind) {
    case "texts":
    case "collections":
      return text;
    case "status":
      return STATUSES.find((status) => lower(status) === lower(text));
    case "categories":
      // Auch „aa-1 | Pfad“ und die vollständige Shopify-ID
      return /^(?:gid:\/\/shopify\/TaxonomyCategory\/)?([a-z]{2}(?:-\d+)*)(?:\s*\|.*)?$/i
        .exec(text)?.[1]
        ?.toLowerCase();
    case "money":
      return number(text)?.toFixed(2);
    case "whole": {
      const whole = number(text);
      return Number.isInteger(whole) ? String(whole) : undefined;
    }
    case "decimal": {
      const decimal = number(text);
      return decimal === undefined ? undefined : String(decimal);
    }
    case "weight": {
      const [, amount = "", unit = ""] = /^(\S+?)\s*(g|kg|oz|lb)$/i.exec(text) ?? [];
      const weight = number(amount);
      return weight === undefined ? undefined : `${weight} ${unit.toLowerCase()}`;
    }
    case "boolean":
      if (["true", "1", "wahr"].includes(lower(text))) return "TRUE";
      return ["false", "0", "falsch"].includes(lower(text)) ? "FALSE" : undefined;
  }
}

/** Liest eine Bedingung aus der Datei; wirft, wenn Shopify sie so nicht annehmen würde. */
export function parseCondition(cells: ConditionCells, side: Side, shop: Shop): Condition {
  const texts = t().conditions;
  const field = findField(cells.field, side, shop);
  if (!cells.relation && !String(cells.value ?? "").trim()) {
    // So exportiert Sheetport Bedingungen, die es selbst nicht kennt.
    return { field: cells.field, relation: "", values: [], match: null };
  }
  if (!field) {
    throw new Error((side === "include" ? texts.unknownField : texts.notExcludable)(cells.field));
  }
  const relation = findRelation(cells.relation, field);
  if (!relation) {
    const allowed = field.relations.map((entry) => RELATIONS[entry]!).join(", ");
    throw new Error(texts.unknownRelation(field.name, cells.relation, allowed));
  }
  const base = { field: field.name, relation };
  if (WITHOUT_VALUE.includes(relation)) return { ...base, values: [], match: null };

  const text = typeof cells.value === "boolean" ? String(cells.value) : String(cells.value ?? "");
  const parts = LISTS.has(field.kind) ? splitList(text) : [text.trim()].filter(Boolean);
  if (!parts.length) throw new Error(texts.valueMissing(field.name));
  const values = parts.map((part) => {
    const value = parseValue(field.kind, part, cells.decimalComma);
    if (value !== undefined) return value;
    if (field.kind === "categories") throw new Error(texts.categoryById(part));
    throw new Error(texts.badValue(field.name, part));
  });
  const isContains = relation === "CONTAINS" || relation === "DOES_NOT_CONTAIN";
  const short = isContains && values.find((value) => value.length < MIN_CONTAINS);
  if (short) throw new Error(texts.tooShort(short, RELATIONS[relation]!, MIN_CONTAINS));
  if (values.length === 1) return { ...base, values, match: null };
  const word = cells.match.trim().toUpperCase();
  const fixed = fixedMatch(field.name, relation);
  if (fixed) {
    const allowed = fixed === "ALL" ? "AND" : "OR";
    if (word && word !== allowed) throw new Error(texts.matchFixed(RELATIONS[relation]!, allowed));
    return { ...base, values, match: fixed };
  }
  if (word !== "AND" && word !== "OR") throw new Error(texts.matchMissing(field.name));
  return { ...base, values, match: word === "AND" ? "ALL" : "ANY" };
}

const firstLower = (text: string) => text[0]!.toLowerCase() + text.slice(1);

/** Bedingung in der Form, in der Shopify sie entgegennimmt */
export function conditionInput(
  { field: name, relation, values, match }: Condition,
  side: Side,
  shop: Shop,
  collectionId: (name: string) => string,
): Record<string, unknown> {
  const field = findField(name, side, shop);
  if (!field || !relation) throw new Error(t().conditions.notCreatable(name));
  const definition = metafieldDefinition(name, shop);
  const [value = ""] = values;
  const money = () => ({ value: { amount: value, currencyCode: shop.currency } });
  const listed: Record<Kind, () => Record<string, unknown>> = {
    texts: () => ({ values }),
    status: () => ({ values: values.map((status) => status.toUpperCase()) }),
    categories: () => ({
      values: values.map((id) => ({
        categoryId: `gid://shopify/TaxonomyCategory/${id}`,
        includeDescendants: name === WITH_SUBCATEGORIES,
      })),
    }),
    collections: () => ({ values: values.map(collectionId) }),
    money: () => (value ? money() : {}),
    // Ganze Zahlen aus Metafeldern erwartet Shopify als Text.
    whole: () => ({ value: definition ? value : Number(value) }),
    decimal: () => ({ value }),
    boolean: () => ({ value: value === "TRUE" }),
    weight: () => {
      const [amount, unit = ""] = value.split(" ");
      return { value: { value: Number(amount), unit: WEIGHTS[unit] } };
    },
  };
  return {
    [firstLower(field.type)]: {
      ...(definition && { definitionId: definition.id }),
      ...(field.kind !== "collections" && {
        relation,
        ...(LISTS.has(field.kind) && { matchType: match ?? fixedMatch(name, relation) ?? "ANY" }),
      }),
      ...listed[field.kind](),
    },
  };
}

/** Bedingung als Satz in der gewählten Sprache, z. B. „Preis größer als 200.00“ */
export function describeCondition({ field, relation, values, match }: Condition): string {
  const { fields, relations, and, or } = t().conditions;
  const name = (fields as Record<string, string>)[field] ?? field;
  const verb = (relations as Record<string, string>)[relation] ?? "";
  return [name, verb, values.join(match === "ALL" ? ` ${and} ` : ` ${or} `)]
    .filter(Boolean)
    .join(" ");
}
